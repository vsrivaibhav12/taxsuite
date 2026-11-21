import { describe, expect, it } from 'vitest';
import {
  JobTransitionError,
  cancelJob,
  completeJob,
  failJob,
  isTerminal,
  reportProgress,
  retryJob,
  startJob,
  type JobRecord,
} from './job-lifecycle';

const QUEUED_AT = '2026-11-15T10:00:00Z';
const STARTED_AT = '2026-11-15T10:00:05Z';
const FAILED_AT = '2026-11-15T10:01:00Z';

function queuedJob(overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    firmId: '22222222-2222-4222-8222-222222222222',
    jobType: 'document.extract',
    queueName: 'document-ingestion',
    idempotencyKey: 'case-1:doc-1:v1',
    status: 'QUEUED',
    progressPercent: 0,
    attemptsMade: 0,
    maxAttempts: 3,
    correlationId: '33333333-3333-4333-8333-333333333333',
    queuedAt: QUEUED_AT,
    ...overrides,
  };
}

describe('job lifecycle', () => {
  it('runs to success with forward-only progress', () => {
    const started = startJob(queuedJob(), STARTED_AT);
    expect(started.status).toBe('RUNNING');
    expect(started.startedAt).toBe(STARTED_AT);

    const halfway = reportProgress(started, 50);
    expect(halfway.progressPercent).toBe(50);

    const done = completeJob(halfway, { pages: 12 }, '2026-11-15T10:02:00Z');
    expect(done.status).toBe('SUCCEEDED');
    expect(done.progressPercent).toBe(100);
    expect(done.result).toEqual({ pages: 12 });
    expect(done.completedAt).toBe('2026-11-15T10:02:00Z');
    expect(isTerminal(done.status)).toBe(true);
    expect(Object.isFrozen(done)).toBe(true);
  });

  it('refuses to start a job twice or change finished jobs', () => {
    const started = startJob(queuedJob(), STARTED_AT);
    expect(() => startJob(started, STARTED_AT)).toThrow(/while it is RUNNING/);

    const done = completeJob(started, null, FAILED_AT);
    expect(() => reportProgress(done, 90)).toThrow(JobTransitionError);
  });

  it('rejects backwards or out-of-range progress', () => {
    const running = startJob(queuedJob(), STARTED_AT);
    expect(() => reportProgress(running, 101)).toThrow(/between 0 and 100/);
    expect(() => reportProgress(running, 2.5)).toThrow(/integer/);
    expect(() => reportProgress(reportProgress(running, 40), 30)).toThrow(/backwards/);
  });

  it('retries a retryable failure and clears the error on requeue', () => {
    const running = startJob(queuedJob(), STARTED_AT);
    const failed = failJob(
      running,
      { code: 'STORAGE_TIMEOUT', message: 'Object storage timed out', retryable: true },
      FAILED_AT,
    );

    expect(failed.status).toBe('FAILED');
    expect(failed.attemptsMade).toBe(1);
    expect(failed.errorCode).toBe('STORAGE_TIMEOUT');
    expect(failed.completedAt).toBeUndefined();

    const requeued = retryJob(failed, '2026-11-15T10:03:00Z');
    expect(requeued.status).toBe('QUEUED');
    expect(requeued.progressPercent).toBe(0);
    expect(requeued.errorCode).toBeUndefined();
    expect(requeued.startedAt).toBeUndefined();
    expect(requeued.attemptsMade).toBe(1);
  });

  it('dead-letters a retryable failure once attempts are exhausted', () => {
    let job = startJob(queuedJob(), STARTED_AT);
    job = failJob(job, { code: 'E', message: 'first', retryable: true }, FAILED_AT);
    job = startJob(retryJob(job, '2026-11-15T10:03:00Z'), '2026-11-15T10:03:01Z');
    job = failJob(job, { code: 'E', message: 'second', retryable: true }, FAILED_AT);
    job = startJob(retryJob(job, '2026-11-15T10:04:00Z'), '2026-11-15T10:04:01Z');
    job = failJob(job, { code: 'E', message: 'third', retryable: true }, '2026-11-15T10:05:00Z');

    expect(job.status).toBe('DEAD_LETTER');
    expect(job.attemptsMade).toBe(3);
    expect(job.completedAt).toBe('2026-11-15T10:05:00Z');
    expect(() => retryJob(job, '2026-11-15T10:06:00Z')).toThrow(/while it is DEAD_LETTER/);
  });

  it('dead-letters a non-retryable failure immediately', () => {
    const running = startJob(queuedJob(), STARTED_AT);
    const failed = failJob(
      running,
      { code: 'UNSUPPORTED_FORMAT', message: 'Cannot parse this file', retryable: false },
      FAILED_AT,
    );

    expect(failed.status).toBe('DEAD_LETTER');
    expect(failed.attemptsMade).toBe(1);
    expect(failed.completedAt).toBe(FAILED_AT);
  });

  it('requires a code and message for a failure', () => {
    const running = startJob(queuedJob(), STARTED_AT);
    expect(() => failJob(running, { code: '', message: 'x', retryable: true }, FAILED_AT)).toThrow(
      /code and message/,
    );
  });

  it('cancels only queued or running jobs', () => {
    const cancelled = cancelJob(queuedJob(), FAILED_AT);
    expect(cancelled.status).toBe('CANCELLED');
    expect(isTerminal(cancelled.status)).toBe(true);

    const done = completeJob(startJob(queuedJob(), STARTED_AT), null, FAILED_AT);
    expect(() => cancelJob(done, FAILED_AT)).toThrow(/while it is SUCCEEDED/);
  });

  it('rejects malformed timestamps', () => {
    expect(() => startJob(queuedJob(), '15/11/2026')).toThrow(/ISO-8601/);
  });
});

import type { JobStatus, UUID } from '@taxsuite/domain';

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export interface JobRecord {
  id: UUID;
  firmId: UUID;
  jobType: string;
  queueName: string;
  idempotencyKey: string;
  status: JobStatus;
  progressPercent: number;
  attemptsMade: number;
  maxAttempts: number;
  correlationId: UUID;
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  result?: unknown;
}

export interface JobFailure {
  code: string;
  message: string;
  retryable: boolean;
}

export class JobTransitionError extends Error {
  constructor(
    readonly code:
      'INVALID_TRANSITION' | 'INVALID_PROGRESS' | 'INVALID_TIMESTAMP' | 'RETRY_EXHAUSTED',
    message: string,
  ) {
    super(message);
    this.name = 'JobTransitionError';
  }
}

const TERMINAL: readonly JobStatus[] = ['SUCCEEDED', 'CANCELLED', 'DEAD_LETTER'];

export function isTerminal(status: JobStatus): boolean {
  return TERMINAL.includes(status);
}

function requireInstant(value: string, field: string): string {
  if (!ISO_UTC.test(value) || Number.isNaN(Date.parse(value))) {
    throw new JobTransitionError(
      'INVALID_TIMESTAMP',
      `${field} must be an ISO-8601 UTC timestamp (YYYY-MM-DDTHH:mm:ssZ)`,
    );
  }
  return value;
}

function requireStatus(job: JobRecord, allowed: readonly JobStatus[], action: string): void {
  if (!allowed.includes(job.status)) {
    throw new JobTransitionError(
      'INVALID_TRANSITION',
      `Cannot ${action} job ${job.id} while it is ${job.status}`,
    );
  }
}

export function startJob(job: JobRecord, at: string): JobRecord {
  requireStatus(job, ['QUEUED'], 'start');
  requireInstant(at, 'at');
  if (!Number.isSafeInteger(job.maxAttempts) || job.maxAttempts < 1) {
    throw new JobTransitionError('INVALID_TRANSITION', 'maxAttempts must be at least 1');
  }
  return Object.freeze({
    ...job,
    status: 'RUNNING',
    startedAt: at,
    completedAt: undefined,
    errorCode: undefined,
    errorMessage: undefined,
  });
}

export function reportProgress(job: JobRecord, percent: number): JobRecord {
  requireStatus(job, ['RUNNING'], 'update progress of');
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new JobTransitionError(
      'INVALID_PROGRESS',
      'progress must be an integer between 0 and 100',
    );
  }
  if (percent < job.progressPercent) {
    throw new JobTransitionError(
      'INVALID_PROGRESS',
      `progress cannot move backwards (${job.progressPercent} -> ${percent})`,
    );
  }
  return Object.freeze({ ...job, progressPercent: percent });
}

export function completeJob(job: JobRecord, result: unknown, at: string): JobRecord {
  requireStatus(job, ['RUNNING'], 'complete');
  requireInstant(at, 'at');
  return Object.freeze({
    ...job,
    status: 'SUCCEEDED',
    progressPercent: 100,
    result,
    errorCode: undefined,
    errorMessage: undefined,
    completedAt: at,
  });
}

/**
 * Records a failed attempt. Attempts are counted here rather than at start so a
 * crashed worker that never reports back does not inflate the count.
 */
export function failJob(job: JobRecord, failure: JobFailure, at: string): JobRecord {
  requireStatus(job, ['RUNNING'], 'fail');
  requireInstant(at, 'at');
  if (!failure.code.trim() || !failure.message.trim()) {
    throw new JobTransitionError('INVALID_TRANSITION', 'A failure needs a code and message');
  }

  const attemptsMade = job.attemptsMade + 1;
  const retryable = failure.retryable && attemptsMade < job.maxAttempts;

  return Object.freeze({
    ...job,
    status: retryable ? 'FAILED' : 'DEAD_LETTER',
    attemptsMade,
    errorCode: failure.code,
    errorMessage: failure.message,
    completedAt: retryable ? undefined : at,
  });
}

export function retryJob(job: JobRecord, at: string): JobRecord {
  requireStatus(job, ['FAILED'], 'retry');
  requireInstant(at, 'at');
  if (job.attemptsMade >= job.maxAttempts) {
    throw new JobTransitionError(
      'RETRY_EXHAUSTED',
      `Job ${job.id} used ${job.attemptsMade} of ${job.maxAttempts} attempts`,
    );
  }
  return Object.freeze({
    ...job,
    status: 'QUEUED',
    progressPercent: 0,
    queuedAt: at,
    startedAt: undefined,
    completedAt: undefined,
    errorCode: undefined,
    errorMessage: undefined,
  });
}

export function cancelJob(job: JobRecord, at: string): JobRecord {
  requireStatus(job, ['QUEUED', 'RUNNING'], 'cancel');
  requireInstant(at, 'at');
  return Object.freeze({ ...job, status: 'CANCELLED', completedAt: at });
}

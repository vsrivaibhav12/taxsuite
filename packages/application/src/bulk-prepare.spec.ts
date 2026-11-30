import { describe, expect, it } from 'vitest';
import {
  BULK_MAX_CASES,
  outcomeFromReadiness,
  readinessToBulkResult,
  runBulk,
} from './bulk-prepare';

describe('runBulk', () => {
  it('isolates a throwing case and keeps going', async () => {
    const report = await runBulk(['a', 'b', 'c'], async (id) => {
      if (id === 'b') throw new Error('portal rules file missing');
      return { outcome: 'COMPLETED', reasons: [], evidence: { snapshotSha256: `s-${id}` } };
    });
    expect(report.results.map((r) => [r.caseId, r.outcome, r.failed])).toEqual([
      ['a', 'COMPLETED', false],
      ['b', 'BLOCKED', true],
      ['c', 'COMPLETED', false],
    ]);
    expect(report.blocked[0]?.reasons[0]).toContain('portal rules file missing');
    expect(report.completed.map((r) => r.evidence?.['snapshotSha256'])).toEqual(['s-a', 's-c']);
  });

  it('reports completed, blocked and review-required separately and never approves', async () => {
    const report = await runBulk(['ok', 'stuck', 'wait'], async (id) =>
      id === 'ok'
        ? { outcome: 'COMPLETED', reasons: [] }
        : id === 'stuck'
          ? { outcome: 'BLOCKED', reasons: ['AIS mismatch open'] }
          : { outcome: 'REVIEW_REQUIRED', reasons: ['awaiting reviewer'] },
    );
    expect([report.completed.length, report.blocked.length, report.reviewRequired.length]).toEqual([
      1, 1, 1,
    ]);
    expect(report.total).toBe(3);
  });

  it('returns results in input order whatever finishes first, and de-duplicates', async () => {
    const delays: Record<string, number> = { a: 30, b: 1, c: 10 };
    const report = await runBulk(
      ['a', 'b', 'c', 'a'],
      async (id) => {
        await new Promise((resolve) => setTimeout(resolve, delays[id]));
        return { outcome: 'COMPLETED', reasons: [] };
      },
      { concurrency: 3 },
    );
    expect(report.results.map((r) => r.caseId)).toEqual(['a', 'b', 'c']);
  });

  it('refuses an oversized batch', async () => {
    const ids = Array.from({ length: BULK_MAX_CASES + 1 }, (_, i) => `c${i}`);
    await expect(runBulk(ids, async () => ({ outcome: 'COMPLETED', reasons: [] }))).rejects.toThrow(
      /at most/,
    );
  });
});

describe('outcomeFromReadiness', () => {
  it('blocks before it asks for review, and completes only when both are clear', () => {
    expect(outcomeFromReadiness({ blockingItems: ['x'], awaitingReviewItems: ['y'] }).outcome).toBe(
      'BLOCKED',
    );
    expect(outcomeFromReadiness({ blockingItems: [], awaitingReviewItems: ['y'] }).outcome).toBe(
      'REVIEW_REQUIRED',
    );
    expect(outcomeFromReadiness({ blockingItems: [], awaitingReviewItems: [] }).outcome).toBe(
      'COMPLETED',
    );
  });
});

describe('readinessToBulkResult', () => {
  const base = {
    items: [] as Array<{ classification: string; title: string; detail: string }>,
    snapshot: { state: 'CURRENT', snapshotSha256: 'abc' },
    dimensions: { approval: { runId: 'run-1' } },
  };
  it('completes a clean case and carries its own hashes', () => {
    expect(readinessToBulkResult(base)).toEqual({
      outcome: 'COMPLETED',
      reasons: [],
      evidence: { snapshotSha256: 'abc', runId: 'run-1' },
    });
  });
  it('blocks on a blocking item, a missing snapshot or a stale one', () => {
    const blocking = {
      ...base,
      items: [{ classification: 'BLOCKING', title: 'AIS', detail: 'open' }],
    };
    expect(readinessToBulkResult(blocking).reasons).toEqual(['AIS: open']);
    expect(
      readinessToBulkResult({ ...base, snapshot: { state: 'NONE', snapshotSha256: null } }).outcome,
    ).toBe('BLOCKED');
    expect(
      readinessToBulkResult({ ...base, snapshot: { state: 'STALE', snapshotSha256: 'x' } }).outcome,
    ).toBe('BLOCKED');
  });
  it('asks for review, never approves', () => {
    const waiting = {
      ...base,
      items: [{ classification: 'REVIEW_REQUIRED', title: 'Run', detail: 'awaiting reviewer' }],
    };
    expect(readinessToBulkResult(waiting).outcome).toBe('REVIEW_REQUIRED');
  });
});

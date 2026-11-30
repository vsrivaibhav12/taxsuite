import type { components } from '@taxsuite/api-client';
import { describe, expect, it } from 'vitest';
import { diffAgainstLastReview, lastReviewedRun } from './review-diff';

type Run = components['schemas']['CalculationRun'];

function run(sequence: number, overrides: Record<string, unknown> = {}, approved = false): Run {
  return {
    id: `run-${sequence}`,
    runSequence: sequence,
    outputSha256: `hash-${sequence}`,
    approvals: approved ? [{ decision: 'APPROVED' }] : [],
    output: {
      grossTotalIncome: '1000000.00',
      totalIncome: '900000.00',
      cess: '100.00',
      incomeByHead: { SALARY: '1000000.00' },
      interest: { status: 'COMPUTED', total: '0.00', components: [] },
      warnings: [],
      ...overrides,
    },
  } as unknown as Run;
}

describe('changes since last review', () => {
  it('uses the newest earlier approved run, not the previous autosave', () => {
    const runs = [run(4), run(3), run(2, {}, true), run(1, {}, true)];
    expect(lastReviewedRun(runs, runs[0] as Run)?.runSequence).toBe(2);
  });

  it('returns null when nothing was ever approved', () => {
    const runs = [run(2), run(1)];
    expect(diffAgainstLastReview(runs, runs[0] as Run)).toBeNull();
  });

  it('lists changed amounts, heads and added or removed issues', () => {
    const base = run(
      1,
      { warnings: [{ code: 'OLD', message: 'gone', severity: 'WARNING' }] },
      true,
    );
    const now = run(2, {
      grossTotalIncome: '1100000.00',
      incomeByHead: { SALARY: '1000000.00', OTHER_SOURCES: '100000.00' },
      warnings: [{ code: 'NEW', message: 'fresh', severity: 'WARNING' }],
    });
    const diff = diffAgainstLastReview([now, base], now);
    expect(diff?.baselineRunSequence).toBe(1);
    expect(diff?.amounts.map((a) => [a.key, a.before, a.after])).toEqual([
      ['grossTotalIncome', '1000000.00', '1100000.00'],
    ]);
    expect(diff?.heads.map((h) => [h.key, h.before, h.after])).toEqual([
      ['OTHER_SOURCES', null, '100000.00'],
    ]);
    expect(diff?.issues.map((i) => [i.code, i.change])).toEqual([
      ['NEW', 'ADDED'],
      ['OLD', 'REMOVED'],
    ]);
    expect(diff?.unchanged).toBe(false);
  });

  it('reports unchanged only when the stored output hash also matches', () => {
    const base = run(1, {}, true);
    const same = { ...run(2), outputSha256: 'hash-1' } as Run;
    expect(diffAgainstLastReview([same, base], same)?.unchanged).toBe(true);
    const differentHash = run(2);
    expect(diffAgainstLastReview([differentHash, base], differentHash)?.unchanged).toBe(false);
  });

  it('shows interest becoming unresolved instead of treating it as zero', () => {
    const base = run(1, {}, true);
    const now = run(2, { interest: { status: 'MISSING_FACTS', components: [] } });
    const diff = diffAgainstLastReview([now, base], now);
    expect(diff?.amounts.find((a) => a.key === 'interest')).toMatchObject({
      before: '0.00',
      after: '(MISSING_FACTS)',
    });
  });
});

import { describe, expect, it } from 'vitest';
import { assessCaseReadiness, type CaseReadiness, type ReadinessInput } from './case-readiness';
import type { CalculationRunView } from './computations';

const NOW = '2026-11-23T10:00:00.000Z';
const CASE: ReadinessInput['taxCase'] = {
  id: 'case-1',
  clientId: 'client-1',
  status: 'COLLECTING',
  caseSetup: { schemaVersion: 1 },
  assignedPreparerId: 'preparer-1',
  assignedReviewerId: 'reviewer-1',
};
const CURRENT = {
  latestSnapshot: { id: 'snap-1', snapshotVersion: 1, sha256: 'a'.repeat(64), createdAt: NOW },
  current: true,
  currentStateSha256: 'b'.repeat(64),
  snapshotStateSha256: 'b'.repeat(64),
};
const STALE = { ...CURRENT, current: false, snapshotStateSha256: 'c'.repeat(64) };
const NONE = {
  latestSnapshot: null,
  current: null,
  currentStateSha256: 'b'.repeat(64),
  snapshotStateSha256: null,
};

function run(over: Partial<CalculationRunView> = {}): CalculationRunView {
  return {
    id: 'run-1',
    runSequence: 1,
    snapshotId: 'snap-1',
    status: 'SUCCEEDED',
    resultStatus: 'NOT_A_TAX_RESULT',
    blockers: [],
    error: null,
    approvals: [],
    activeApproval: null,
    supersededByRunId: null,
    ...over,
  } as unknown as CalculationRunView;
}

function input(over: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    taxCase: CASE,
    profileRecorded: true,
    documents: [{ id: 'doc-1', status: 'ACCEPTED', scanStatus: 'CLEAN' }],
    facts: [{ status: 'CONFIRMED' }],
    incomeItemCount: 2,
    completeness: { requirements: [] },
    reconciliations: [],
    runs: [],
    currency: CURRENT,
    ...over,
  };
}

const ids = (readiness: CaseReadiness) => readiness.items.map((item) => item.id);
const find = (readiness: CaseReadiness, id: string) =>
  readiness.items.find((item) => item.id === id);
const bundle = (resolutionCode: string | null, status: 'COMPLETED' | 'FAILED' = 'COMPLETED') =>
  ({
    summary: { reconciliationType: 'IMPORTS_VS_ENTERED', status },
    items: [{ matchStatus: 'MISMATCHED', resolutionCode }],
  }) as unknown as NonNullable<ReadinessInput['reconciliations']>[number];

describe('assessCaseReadiness', () => {
  it('lets a complete case with a current snapshot be submitted', () => {
    const readiness = assessCaseReadiness(input(), NOW);
    expect(readiness.submission).toEqual({ allowed: true, reasons: [] });
    expect(readiness.snapshot.state).toBe('CURRENT');
    expect(readiness.counts.BLOCKING).toBe(0);
    expect(find(readiness, 'SNAPSHOT_CURRENT')?.classification).toBe('RESOLVED');
    expect(readiness.dimensions.taxData.state).toBe('COMPLETE');
  });

  it('classifies missing mandatory inputs as blocking, marking unstarted work', () => {
    const readiness = assessCaseReadiness(
      input({
        facts: [],
        incomeItemCount: 0,
        currency: NONE,
        completeness: {
          requirements: [
            { code: 'SALARY_INCOME_PRESENT', severity: 'BLOCKER', message: 'No salary item' },
            { code: 'DEDUCTION_EVIDENCE', severity: 'BLOCKER', message: 'Evidence missing' },
            { code: 'SOMETHING_SOFT', severity: 'WARNING', message: 'Soft' },
          ],
        },
      }),
      NOW,
    );
    expect(find(readiness, 'REQUIREMENT_SALARY_INCOME_PRESENT')).toMatchObject({
      classification: 'BLOCKING',
      workState: 'NOT_STARTED',
      section: 'income',
    });
    expect(find(readiness, 'REQUIREMENT_DEDUCTION_EVIDENCE')).toMatchObject({
      classification: 'BLOCKING',
      workState: null,
      section: 'deductions',
    });
    expect(find(readiness, 'REQUIREMENT_SOMETHING_SOFT')?.classification).toBe('WARNING');
    expect(readiness.submission.allowed).toBe(false);
    expect(readiness.submission.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['NO_SNAPSHOT', 'REQUIREMENT_SALARY_INCOME_PRESENT']),
    );
  });

  it('treats an escalation as a reviewer decision that blocks submission', () => {
    const readiness = assessCaseReadiness(input({ reconciliations: [bundle('ESCALATED')] }), NOW);
    expect(find(readiness, 'RECONCILIATION_ESCALATED_IMPORTS_VS_ENTERED')).toMatchObject({
      classification: 'REVIEW_REQUIRED',
      section: 'reconciliations',
    });
    expect(readiness.counts.REVIEW_REQUIRED).toBe(1);
    expect(readiness.submission.allowed).toBe(false);
    expect(ids(readiness).some((id) => id.startsWith('RECONCILIATION_UNRESOLVED_'))).toBe(false);
  });

  it('reports an undecided difference as a warning that does not block', () => {
    const readiness = assessCaseReadiness(input({ reconciliations: [bundle(null)] }), NOW);
    expect(find(readiness, 'RECONCILIATION_UNRESOLVED_IMPORTS_VS_ENTERED')?.classification).toBe(
      'WARNING',
    );
    expect(readiness.submission.allowed).toBe(true);
  });

  it('resolves nothing once a decision is recorded', () => {
    const readiness = assessCaseReadiness(input({ reconciliations: [bundle('ACCEPTED')] }), NOW);
    expect(readiness.counts.REVIEW_REQUIRED).toBe(0);
    expect(readiness.submission.allowed).toBe(true);
  });

  it('blocks on a failed reconciliation run', () => {
    const readiness = assessCaseReadiness(
      input({ reconciliations: [bundle(null, 'FAILED')] }),
      NOW,
    );
    expect(find(readiness, 'RECONCILIATION_RUN_FAILED_IMPORTS_VS_ENTERED')?.classification).toBe(
      'BLOCKING',
    );
    expect(readiness.submission.allowed).toBe(false);
  });

  it('refuses submission for a stale snapshot and for one that cannot be compared', () => {
    const stale = assessCaseReadiness(input({ currency: STALE }), NOW);
    expect(stale.snapshot.state).toBe('STALE');
    expect(find(stale, 'INPUTS_CHANGED_AFTER_SNAPSHOT')?.classification).toBe('WARNING');
    expect(stale.submission.reasons[0]?.code).toBe('SNAPSHOT_STALE');

    const unverifiable = assessCaseReadiness(
      input({ currency: { ...CURRENT, current: false, snapshotStateSha256: null } }),
      NOW,
    );
    expect(unverifiable.snapshot.state).toBe('UNVERIFIABLE');
    expect(unverifiable.submission.allowed).toBe(false);
  });

  it('flags a run that used an earlier snapshot and demotes an approval', () => {
    const readiness = assessCaseReadiness(
      input({
        currency: { ...CURRENT, latestSnapshot: { ...CURRENT.latestSnapshot, id: 'snap-2' } },
        runs: [
          run({
            snapshotId: 'snap-1',
            resultStatus: 'STATUTORY',
            activeApproval: { decision: 'APPROVED' } as never,
          }),
        ],
      }),
      NOW,
    );
    expect(find(readiness, 'COMPUTATION_STALE')?.classification).toBe('WARNING');
    expect(readiness.dimensions.approval.state).toBe('ACTION_REQUIRED');
  });

  it('blocks on a failed run and on a reviewer rejection', () => {
    const failed = assessCaseReadiness(
      input({
        runs: [run({ status: 'FAILED', blockers: [{ message: 'Second employer' } as never] })],
      }),
      NOW,
    );
    expect(find(failed, 'COMPUTATION_BLOCKED')?.classification).toBe('BLOCKING');
    expect(failed.dimensions.approval.state).toBe('BLOCKED');
    expect(failed.submission.allowed).toBe(false);

    const rejected = assessCaseReadiness(
      input({
        runs: [
          run({
            approvals: [
              {
                decision: 'REJECTED',
                decisionNote: 'Salary differs',
                decidedAt: NOW,
                invalidatedAt: null,
              } as never,
            ],
          }),
        ],
      }),
      NOW,
    );
    expect(find(rejected, 'APPROVAL_REJECTED')).toMatchObject({
      classification: 'BLOCKING',
      detail: 'Salary differs',
    });
  });

  it('ignores superseded runs when choosing the live one', () => {
    const readiness = assessCaseReadiness(
      input({
        runs: [
          run({ id: 'old', runSequence: 1, status: 'FAILED', supersededByRunId: 'run-2' }),
          run({ id: 'run-2', runSequence: 2 }),
        ],
      }),
      NOW,
    );
    expect(readiness.dimensions.approval.runSequence).toBe(2);
    expect(ids(readiness)).not.toContain('COMPUTATION_BLOCKED');
  });

  it('degrades to a warning when a section cannot be read, never to empty', () => {
    const readiness = assessCaseReadiness(
      input({ completeness: null, runs: null, documents: null, facts: null }),
      NOW,
    );
    expect(ids(readiness)).toEqual(
      expect.arrayContaining(['REQUIREMENTS_UNAVAILABLE', 'RUNS_UNAVAILABLE']),
    );
    expect(readiness.dimensions.taxData.requirementsAvailable).toBe(false);
  });

  it('orders items from most to least urgent and gives every item a section', () => {
    const readiness = assessCaseReadiness(
      input({
        currency: STALE,
        reconciliations: [bundle('ESCALATED')],
        completeness: {
          requirements: [{ code: 'DEDUCTION_EVIDENCE', severity: 'BLOCKER', message: 'x' }],
        },
      }),
      NOW,
    );
    const rank = { BLOCKING: 0, REVIEW_REQUIRED: 1, WARNING: 2, INFORMATION: 3, RESOLVED: 4 };
    const order = readiness.items.map((item) => item.classification);
    expect(order).toEqual([...order].sort((a, b) => rank[a] - rank[b]));
    expect(readiness.items.every((item) => item.section.length > 0)).toBe(true);
  });
});

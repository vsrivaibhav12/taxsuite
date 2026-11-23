import { describe, expect, it } from 'vitest';
import type { components } from '@taxsuite/api-client';
import { assessReadiness, type ReadinessInput, type ReconciliationBundle } from './readiness';

type CalculationRun = components['schemas']['CalculationRun'];
type SourceDocument = components['schemas']['SourceDocument'];
type TaxFact = components['schemas']['TaxFact'];
type SnapshotRequirement = components['schemas']['SnapshotRequirement'];

const PROFILE: components['schemas']['TaxpayerProfile'] = {
  clientId: 'client-1',
  recorded: true,
  taxpayerCategory: 'INDIVIDUAL',
  profileJson: {},
  representativeAssessee: false,
};

const CASE: ReadinessInput['taxCase'] = {
  id: 'case-1',
  clientId: 'client-1',
  status: 'COLLECTING',
  caseSetup: {
    schemaVersion: 1,
    incomeSourceCategories: ['SALARY'],
    recordedAt: '2026-11-22T09:00:00.000Z',
    recordedBy: 'preparer-1',
  },
  assignedPreparerId: 'preparer-1',
  assignedReviewerId: 'reviewer-1',
};

function document(over: Partial<SourceDocument>): SourceDocument {
  return {
    id: 'doc-1',
    caseId: 'case-1',
    documentType: 'FORM16',
    filename: 'form16.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    status: 'ACCEPTED',
    uploadedAt: '2026-11-22T09:05:00.000Z',
    scanStatus: 'CLEAN',
    ...over,
  } as unknown as SourceDocument;
}

function fact(over: Partial<TaxFact>): TaxFact {
  return {
    id: 'fact-1',
    caseId: 'case-1',
    factCode: 'SALARY_TAXABLE',
    value: '1000.00',
    valueType: 'MONEY',
    status: 'CONFIRMED',
    sourceDocumentId: 'doc-1',
    sourceReference: null,
    confirmedBy: 'preparer-1',
    confirmedAt: '2026-11-22T09:10:00.000Z',
    version: 1,
    ...over,
  } as TaxFact;
}

function incomeItem(headCode: 'SALARY' | 'OTHER_SOURCES' = 'SALARY') {
  return {
    id: 'income-1',
    caseId: 'case-1',
    headCode,
    grossAmount: '1000.00',
    exemptAmount: '0.00',
    version: 1,
    createdAt: '2026-11-22T09:06:00.000Z',
    updatedAt: '2026-11-22T09:06:00.000Z',
    sourceDocumentId: 'doc-1',
  } as unknown as components['schemas']['IncomeItem'];
}

function requirement(
  code: string,
  severity: 'BLOCKER' | 'WARNING',
  message = `${code} not satisfied`,
): SnapshotRequirement {
  return { code, severity, message };
}

function completeness(requirements: SnapshotRequirement[]) {
  return {
    status: requirements.some((item) => item.severity === 'BLOCKER')
      ? ('INCOMPLETE' as const)
      : ('COMPLETE' as const),
    requirements,
    blockers: requirements.filter((item) => item.severity === 'BLOCKER'),
    warnings: requirements.filter((item) => item.severity === 'WARNING'),
    override: { used: false, reason: null, token: null },
  };
}

function run(over: Partial<CalculationRun>): CalculationRun {
  return {
    id: 'run-1',
    caseId: 'case-1',
    runSequence: 1,
    ruleReleaseCode: 'ENG-2026.1',
    releaseSha256: 'a'.repeat(64),
    releaseKind: 'STATUTORY',
    resultStatus: 'STATUTORY',
    engineVersion: '0.1.0',
    computationMode: 'FINAL',
    snapshotId: 'snap-1',
    snapshotSha256: 'b'.repeat(64),
    status: 'SUCCEEDED',
    output: null,
    blockers: [],
    error: null,
    warnings: [],
    inputSha256: 'c'.repeat(64),
    outputSha256: 'd'.repeat(64),
    computedAt: '2026-11-22T10:00:00.000Z',
    createdAt: '2026-11-22T10:00:00.000Z',
    supersededByRunId: null,
    approvals: [],
    activeApproval: null,
    ...over,
  } as unknown as CalculationRun;
}

const approval = (decision: 'APPROVED' | 'REJECTED') =>
  ({
    id: 'approval-1',
    calculationRunId: 'run-1',
    caseId: 'case-1',
    approvalKind: 'STATUTORY_APPROVAL',
    decision,
    approverId: 'reviewer-1',
    snapshotSha256: 'b'.repeat(64),
    releaseSha256: 'a'.repeat(64),
    outputSha256: 'd'.repeat(64),
    decisionNote: decision === 'APPROVED' ? 'Reviewed' : 'Salary does not match Form 16',
    decidedAt: '2026-11-22T11:00:00.000Z',
    invalidatedAt: null,
    invalidationReason: null,
  }) as components['schemas']['CalculationApproval'];

function input(over: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    taxCase: CASE,
    profile: PROFILE,
    documents: [],
    facts: [],
    incomeItems: [],
    credits: [],
    deductions: [],
    elections: [],
    completeness: completeness([]),
    reconciliations: [],
    runs: [],
    ...over,
  };
}

const readyInput = (): ReadinessInput =>
  input({
    documents: [document({})],
    facts: [fact({})],
    incomeItems: [incomeItem()],
    completeness: completeness([]),
    runs: [run({ activeApproval: approval('APPROVED') })],
  });

describe('assessReadiness', () => {
  it('reports a fresh case as not started without inventing blockers', () => {
    const readiness = assessReadiness(
      input({
        profile: { ...PROFILE, recorded: false },
        taxCase: {
          ...CASE,
          caseSetup: null,
          assignedPreparerId: null,
          assignedReviewerId: null,
        },
        completeness: completeness([
          requirement('CONFIRMED_FACTS_PRESENT', 'BLOCKER'),
          requirement('INCOME_ITEMS_PRESENT', 'BLOCKER'),
          requirement('SALARY_INCOME_PRESENT', 'BLOCKER'),
          requirement('REGIME_ELECTION_RECORDED', 'BLOCKER'),
        ]),
      }),
    );

    expect(readiness.preparation.state).toBe('NOT_STARTED');
    expect(readiness.preparation.steps.filter((step) => step.done)).toHaveLength(0);
    expect(readiness.taxData.state).toBe('NOT_STARTED');
    expect(readiness.approval.state).toBe('NOT_STARTED');
    expect(readiness.issues.some((issue) => issue.code === 'PROFILE_NOT_RECORDED')).toBe(true);
    expect(readiness.issues.some((issue) => issue.code === 'INCOME_SOURCES_NOT_RECORDED')).toBe(
      true,
    );
    expect(readiness.issues.some((issue) => issue.code === 'NO_SOURCE_DOCUMENTS')).toBe(true);
    expect(readiness.issues.some((issue) => issue.severity === 'BLOCKER')).toBe(false);
    expect(
      readiness.issues.some((issue) => issue.code === 'STATUS_APPROVED_WITHOUT_APPROVAL'),
    ).toBe(false);
  });

  it('distinguishes a genuine data contradiction from missing work', () => {
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        completeness: completeness([requirement('TDS_CREDIT_PRESENT', 'BLOCKER')]),
        runs: [run({ activeApproval: approval('APPROVED') })],
      }),
    );

    expect(readiness.taxData.state).toBe('BLOCKED');
    expect(readiness.taxData.blockerCount).toBe(1);
    expect(
      readiness.issues.find((issue) => issue.code === 'REQUIREMENT_TDS_CREDIT_PRESENT'),
    ).toMatchObject({ severity: 'BLOCKER', href: '/cases/case-1#credits-heading' });
    expect(readiness.approval.state).toBe('COMPLETE');
  });

  it('surfaces warnings without blocking', () => {
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        completeness: completeness([requirement('INCOME_ITEM_SOURCE', 'WARNING')]),
        runs: [run({ activeApproval: approval('APPROVED') })],
      }),
    );

    expect(readiness.taxData.state).toBe('ACTION_REQUIRED');
    expect(readiness.taxData.warningCount).toBe(1);
    expect(
      readiness.issues.find((issue) => issue.code === 'REQUIREMENT_INCOME_ITEM_SOURCE'),
    ).toMatchObject({ severity: 'WARNING', href: '/cases/case-1#income-heading' });
  });

  it('reports all three dimensions complete when the evidence supports it', () => {
    const readiness = assessReadiness(readyInput());

    expect(readiness.preparation.state).toBe('COMPLETE');
    expect(readiness.preparation.summary).toBe('7 of 7 preparation steps complete');
    expect(readiness.taxData.state).toBe('COMPLETE');
    expect(readiness.taxData.requirementsMet).toBe(0);
    expect(readiness.approval.state).toBe('COMPLETE');
    expect(readiness.approval.hasActiveApproval).toBe(true);
    expect(readiness.issues).toEqual([]);
  });

  it('keeps approval independent from case status and upload', () => {
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        completeness: completeness([]),
        runs: [run({})],
      }),
    );
    expect(readiness.approval.state).toBe('ACTION_REQUIRED');
    expect(readiness.issues.some((issue) => issue.code === 'APPROVAL_PENDING')).toBe(true);
  });

  it('flags quarantined documents and links extracted documents to review', () => {
    const readiness = assessReadiness(
      input({
        documents: [
          document({ id: 'doc-bad', status: 'QUARANTINED', scanStatus: 'INFECTED' }),
          document({ id: 'doc-review', status: 'REVIEW_REQUIRED', scanStatus: 'CLEAN' }),
        ],
      }),
    );

    expect(readiness.taxData.state).toBe('BLOCKED');
    expect(readiness.issues.find((issue) => issue.code === 'DOCUMENTS_BLOCKING')).toMatchObject({
      severity: 'BLOCKER',
    });
    expect(
      readiness.issues.find((issue) => issue.code === 'DOCUMENTS_AWAITING_REVIEW'),
    ).toMatchObject({ href: '/review/doc-review' });
  });

  it('raises reconciliation differences as warnings and failed runs as blockers', () => {
    const unresolved: ReconciliationBundle = {
      summary: {
        id: 'recon-1',
        reconciliationType: 'FORM16_TDS_VS_TAX_CREDITS',
        sourceA: 'FORM_16',
        sourceB: 'TAX_CREDITS',
        status: 'COMPLETED',
        summary: {},
        createdAt: '2026-11-22T09:30:00.000Z',
        completedAt: '2026-11-22T09:30:00.000Z',
      },
      items: [
        {
          id: 'item-1',
          matchStatus: 'MISMATCHED',
          sourceAReference: 'FORM_16.TDS_DEDUCTED',
          sourceBReference: 'TAX_CREDITS.TDS',
          amountA: '5000.00',
          amountB: '4500.00',
          differenceAmount: '500.00',
          explanation: null,
          resolutionCode: null,
          resolutionNote: null,
          reviewedBy: null,
          reviewedAt: null,
          version: 1,
        },
        {
          id: 'item-2',
          matchStatus: 'MISMATCHED',
          sourceAReference: 'FORM_16.SALARY_TAXABLE',
          sourceBReference: 'INCOME_ITEMS.SALARY_TAXABLE',
          amountA: '1.00',
          amountB: '2.00',
          differenceAmount: '-1.00',
          explanation: null,
          resolutionCode: 'ACCEPTED',
          resolutionNote: 'Reviewed',
          reviewedBy: 'reviewer-1',
          reviewedAt: '2026-11-22T09:45:00.000Z',
          version: 2,
        },
      ],
    };

    const withWarning = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        reconciliations: [unresolved],
        runs: [run({ activeApproval: approval('APPROVED') })],
      }),
    );
    expect(withWarning.taxData.state).toBe('ACTION_REQUIRED');
    const issue = withWarning.issues.find((entry) =>
      entry.code.startsWith('RECONCILIATION_UNRESOLVED_'),
    );
    expect(issue).toMatchObject({ severity: 'WARNING' });
    expect(issue?.detail).toContain('1 difference');

    const failed = assessReadiness(
      input({
        reconciliations: [{ summary: { ...unresolved.summary, status: 'FAILED' }, items: null }],
      }),
    );
    expect(failed.taxData.state).toBe('BLOCKED');
    expect(failed.issues.some((entry) => entry.code === 'RECONCILIATION_RUN_FAILED')).toBe(true);
  });

  it('treats engineering output as not a tax result and a failed run as blocked', () => {
    const engineering = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        runs: [run({ resultStatus: 'NOT_A_TAX_RESULT', releaseKind: 'ENGINEERING_TEST' })],
      }),
    );
    expect(engineering.approval.state).toBe('NOT_STARTED');
    expect(engineering.issues.find((issue) => issue.code === 'ENGINEERING_ONLY')).toMatchObject({
      severity: 'WARNING',
    });

    const failed = assessReadiness(
      input({
        runs: [
          run({
            status: 'FAILED',
            error: { code: 'RELEASE_UNRESOLVED', message: 'Rule release is unresolved' },
            blockers: [
              {
                code: 'RELEASE_UNRESOLVED',
                message: 'Rule release is unresolved',
                severity: 'BLOCKER',
              },
            ],
          }),
        ],
      }),
    );
    expect(failed.approval.state).toBe('BLOCKED');
    expect(failed.issues.find((issue) => issue.code === 'COMPUTATION_BLOCKED')).toMatchObject({
      severity: 'BLOCKER',
      detail: 'Rule release is unresolved',
    });
  });

  it('blocks approval when a reviewer rejects an engineering acknowledgement', () => {
    const rejection = approval('REJECTED');
    const readiness = assessReadiness(
      input({
        runs: [
          run({
            resultStatus: 'NOT_A_TAX_RESULT',
            releaseKind: 'ENGINEERING_TEST',
            approvals: [rejection],
            activeApproval: null,
          }),
        ],
      }),
    );
    expect(readiness.approval.state).toBe('BLOCKED');
    expect(readiness.issues.find((issue) => issue.code === 'APPROVAL_REJECTED')).toMatchObject({
      severity: 'BLOCKER',
      detail: 'Salary does not match Form 16',
    });
  });

  it('uses the latest live run and ignores superseded ones', () => {
    const rejection = approval('REJECTED');
    const readiness = assessReadiness(
      input({
        runs: [
          run({ id: 'old', runSequence: 1, supersededByRunId: 'run-2', status: 'FAILED' }),
          run({ id: 'run-2', runSequence: 2, approvals: [rejection], activeApproval: null }),
        ],
      }),
    );
    expect(readiness.approval.state).toBe('BLOCKED');
    expect(readiness.approval.runSequence).toBe(2);
    expect(readiness.issues.find((issue) => issue.code === 'APPROVAL_REJECTED')).toMatchObject({
      detail: 'Salary does not match Form 16',
    });

    const allSuperseded = assessReadiness(
      input({ runs: [run({ status: 'FAILED', supersededByRunId: 'run-2' })] }),
    );
    expect(allSuperseded.approval.state).toBe('NOT_STARTED');
  });

  it('does not treat an earlier rejection as blocking once the run is approved', () => {
    const approved = approval('APPROVED');
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        runs: [run({ approvals: [approval('REJECTED'), approved], activeApproval: approved })],
      }),
    );
    expect(readiness.approval.state).toBe('COMPLETE');
    expect(readiness.issues.some((issue) => issue.code === 'APPROVAL_REJECTED')).toBe(false);
  });

  it('warns when inputs changed after the computation', () => {
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({ confirmedAt: '2026-11-22T12:00:00.000Z' })],
        incomeItems: [incomeItem()],
        runs: [run({ activeApproval: approval('APPROVED') })],
      }),
    );
    expect(readiness.issues.some((issue) => issue.code === 'COMPUTATION_STALE')).toBe(true);
    expect(readiness.approval.state).toBe('ACTION_REQUIRED');
  });

  it('does not infer approval from an approved case status', () => {
    const readiness = assessReadiness(
      input({
        taxCase: { ...CASE, status: 'APPROVED' },
        documents: [document({})],
        facts: [fact({})],
        incomeItems: [incomeItem()],
        runs: [run({})],
      }),
    );
    expect(readiness.approval.state).not.toBe('COMPLETE');
    expect(
      readiness.issues.some((issue) => issue.code === 'STATUS_APPROVED_WITHOUT_APPROVAL'),
    ).toBe(true);
  });

  it('degrades to action required when a section is unavailable', () => {
    const readiness = assessReadiness(
      input({ completeness: null, runs: null, facts: null, documents: null }),
    );
    expect(readiness.taxData.state).toBe('ACTION_REQUIRED');
    expect(readiness.taxData.requirementsAvailable).toBe(false);
    expect(readiness.approval.state).toBe('ACTION_REQUIRED');
    expect(readiness.issues.some((issue) => issue.code === 'REQUIREMENTS_UNAVAILABLE')).toBe(true);
    expect(readiness.issues.some((issue) => issue.code === 'RUNS_UNAVAILABLE')).toBe(true);
  });

  it('marks proposed facts and missing income as work not started', () => {
    const readiness = assessReadiness(
      input({
        documents: [document({})],
        facts: [fact({ status: 'PROPOSED', confirmedAt: null }), fact({ id: 'fact-2' })],
        incomeItems: [],
        completeness: completeness([]),
      }),
    );
    expect(readiness.issues.find((issue) => issue.code === 'PROPOSED_FACTS_PENDING')).toMatchObject(
      {
        severity: 'NOT_STARTED',
      },
    );
    expect(readiness.issues.find((issue) => issue.code === 'INCOME_NOT_RECORDED')).toMatchObject({
      severity: 'NOT_STARTED',
    });
  });

  describe('reviewer decisions and snapshot currency', () => {
    const snapshot = (createdAt: string, snapshotVersion = 1) => ({
      id: `snap-${snapshotVersion}`,
      caseId: 'case-1',
      snapshotVersion,
      sha256: 'e'.repeat(64),
      createdBy: 'preparer-1',
      createdAt,
    });
    const bundleWith = (resolutionCode: string | null): ReconciliationBundle =>
      ({
        summary: {
          id: 'rec-1',
          caseId: 'case-1',
          reconciliationType: 'IMPORTS_VS_ENTERED',
          status: 'COMPLETED',
        },
        items: [{ id: 'item-1', matchStatus: 'MISMATCHED', resolutionCode }],
      }) as unknown as ReconciliationBundle;
    const recorded = () => ({
      documents: [document({})],
      facts: [fact({})],
      incomeItems: [incomeItem()],
    });

    it('treats an escalated difference as an open reviewer decision, not a resolved one', () => {
      const readiness = assessReadiness(
        input({ ...recorded(), reconciliations: [bundleWith('ESCALATED')] }),
      );
      expect(readiness.taxData.state).toBe('ACTION_REQUIRED');
      const issue = readiness.issues.find((entry) =>
        entry.code.startsWith('RECONCILIATION_ESCALATED_'),
      );
      expect(issue).toMatchObject({ severity: 'REVIEWER_DECISION', dimension: 'taxData' });
      expect(issue?.href).toContain('#reconciliations-heading');
      expect(
        readiness.issues.some((entry) => entry.code.startsWith('RECONCILIATION_UNRESOLVED_')),
      ).toBe(false);
    });

    it('does not raise a reviewer decision once the item is decided', () => {
      const readiness = assessReadiness(
        input({ ...recorded(), reconciliations: [bundleWith('ACCEPTED')] }),
      );
      expect(readiness.issues.some((entry) => entry.severity === 'REVIEWER_DECISION')).toBe(false);
    });

    it('warns when an input changed after the latest snapshot', () => {
      const readiness = assessReadiness(
        input({
          ...recorded(),
          incomeItems: [{ ...incomeItem(), updatedAt: '2026-11-22T12:00:00.000Z' }],
          snapshots: [snapshot('2026-11-22T10:30:00.000Z')],
        }),
      );
      expect(
        readiness.issues.find((entry) => entry.code === 'INPUTS_CHANGED_AFTER_SNAPSHOT'),
      ).toMatchObject({ severity: 'WARNING' });
      expect(readiness.issues.some((entry) => entry.code === 'SNAPSHOT_CURRENT')).toBe(false);
    });

    it('reports an unchanged snapshot as information that needs no action', () => {
      const readiness = assessReadiness(
        input({
          ...recorded(),
          snapshots: [
            snapshot('2026-11-22T10:30:00.000Z', 1),
            snapshot('2026-11-22T10:40:00.000Z', 2),
          ],
        }),
      );
      const info = readiness.issues.find((entry) => entry.code === 'SNAPSHOT_CURRENT');
      expect(info).toMatchObject({ severity: 'INFO' });
      expect(info?.title).toContain('v2');
      expect(readiness.taxData.state).toBe('COMPLETE');
    });

    it('says nothing about snapshots when none exist or they could not be read', () => {
      for (const snapshots of [[], null, undefined]) {
        const readiness = assessReadiness(
          input({ ...recorded(), ...(snapshots === undefined ? {} : { snapshots }) }),
        );
        expect(
          readiness.issues.some(
            (entry) =>
              entry.code.startsWith('SNAPSHOT_') || entry.code === 'INPUTS_CHANGED_AFTER_SNAPSHOT',
          ),
        ).toBe(false);
      }
    });
  });
});

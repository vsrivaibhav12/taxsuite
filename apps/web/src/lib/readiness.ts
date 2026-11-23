import type { components } from '@taxsuite/api-client';

type TaxCase = components['schemas']['TaxCase'];
type TaxpayerProfile = components['schemas']['TaxpayerProfile'];
type SourceDocument = components['schemas']['SourceDocument'];
type TaxFact = components['schemas']['TaxFact'];
type IncomeItem = components['schemas']['IncomeItem'];
type TaxCredit = components['schemas']['TaxCredit'];
type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxElection = components['schemas']['TaxElection'];
type SnapshotCompleteness = components['schemas']['SnapshotCompleteness'];
type ReconciliationSummary = components['schemas']['ReconciliationSummary'];
type ReconciliationItem = components['schemas']['ReconciliationItem'];
type CalculationRun = components['schemas']['CalculationRun'];
type InputSnapshotSummary = components['schemas']['InputSnapshotSummary'];

export type ReadinessState = 'COMPLETE' | 'ACTION_REQUIRED' | 'BLOCKED' | 'NOT_STARTED';
/**
 * BLOCKER stops progression; REVIEWER_DECISION is an escalation waiting on a
 * reviewer; WARNING needs attention; NOT_STARTED is work not yet done; INFO is
 * a status note that needs no action.
 */
export type IssueSeverity = 'BLOCKER' | 'REVIEWER_DECISION' | 'WARNING' | 'NOT_STARTED' | 'INFO';
export type ReadinessDimensionKey = 'preparation' | 'taxData' | 'approval';

export const READINESS_STATE_LABELS: Readonly<Record<ReadinessState, string>> = Object.freeze({
  COMPLETE: 'Ready',
  ACTION_REQUIRED: 'Action required',
  BLOCKED: 'Blocked',
  NOT_STARTED: 'Not started',
});

export interface ReadinessIssue {
  code: string;
  dimension: ReadinessDimensionKey;
  severity: IssueSeverity;
  title: string;
  detail: string;
  href: string;
}

export interface PreparationStep {
  code: string;
  label: string;
  done: boolean;
  href: string;
}

export interface ReadinessDimension {
  state: ReadinessState;
  summary: string;
}

export interface PreparationReadiness extends ReadinessDimension {
  steps: PreparationStep[];
}

export interface TaxDataReadiness extends ReadinessDimension {
  /** Blocking requirements plus genuine data contradictions, never plain missing work. */
  blockerCount: number;
  warningCount: number;
  notStartedCount: number;
  requirementsMet: number;
  requirementCount: number;
  /** Null when the requirements endpoint could not be read. */
  requirementsAvailable: boolean;
}

export interface ApprovalReadiness extends ReadinessDimension {
  runId: string | null;
  runSequence: number | null;
  hasActiveApproval: boolean;
}

export interface WorkspaceReadiness {
  preparation: PreparationReadiness;
  taxData: TaxDataReadiness;
  approval: ApprovalReadiness;
  issues: ReadinessIssue[];
}

export interface ReconciliationBundle {
  summary: ReconciliationSummary;
  /** Null when the item list could not be read. */
  items: ReconciliationItem[] | null;
}

/** Null collections mean the section could not be read; they never mean "empty". */
export interface ReadinessInput {
  taxCase: Pick<
    TaxCase,
    'id' | 'clientId' | 'status' | 'caseSetup' | 'assignedPreparerId' | 'assignedReviewerId'
  >;
  profile: TaxpayerProfile | null;
  documents: SourceDocument[] | null;
  facts: TaxFact[] | null;
  incomeItems: IncomeItem[] | null;
  credits: TaxCredit[] | null;
  deductions: DeductionClaim[] | null;
  elections: TaxElection[] | null;
  completeness: SnapshotCompleteness | null;
  reconciliations: ReconciliationBundle[] | null;
  runs: CalculationRun[] | null;
  /** Optional so callers that do not load snapshots keep working; null means unreadable. */
  snapshots?: InputSnapshotSummary[] | null;
}

/**
 * Snapshot requirements that describe work the preparer has not done yet. The
 * API reports them as blockers because a snapshot may not be frozen without
 * them, but the workspace distinguishes them from genuine contradictions.
 */
const WORK_NOT_DONE_REQUIREMENTS: ReadonlySet<string> = new Set([
  'CONFIRMED_FACTS_PRESENT',
  'INCOME_ITEMS_PRESENT',
  'SALARY_INCOME_PRESENT',
  'SALARY_TAXABLE_CONFIRMED',
  'REGIME_ELECTION_RECORDED',
]);

const REQUIREMENT_TITLES: Readonly<Record<string, string>> = Object.freeze({
  CONFIRMED_FACTS_PRESENT: 'Confirm the case facts',
  INCOME_ITEMS_PRESENT: 'Record structured income',
  SALARY_INCOME_PRESENT: 'Record the salary income item',
  SALARY_TAXABLE_CONFIRMED: 'Confirm the taxable salary fact',
  REGIME_ELECTION_RECORDED: 'Record the regime preference',
  TDS_CREDIT_PRESENT: 'Match the confirmed TDS with a tax credit',
  DEDUCTION_EVIDENCE: 'Review deduction evidence',
  INCOME_ITEM_SOURCE: 'Attach a source document to each income item',
});

const REQUIREMENT_PANELS: Readonly<Record<string, string>> = Object.freeze({
  CONFIRMED_FACTS_PRESENT: 'facts',
  SALARY_TAXABLE_CONFIRMED: 'facts',
  INCOME_ITEMS_PRESENT: 'income',
  SALARY_INCOME_PRESENT: 'income',
  INCOME_ITEM_SOURCE: 'income',
  REGIME_ELECTION_RECORDED: 'elections',
  TDS_CREDIT_PRESENT: 'credits',
  DEDUCTION_EVIDENCE: 'deductions',
});

const BLOCKING_DOCUMENT_STATUSES: ReadonlySet<string> = new Set([
  'QUARANTINED',
  'SCAN_FAILED',
  'FAILED',
]);
const BLOCKING_SCAN_STATUSES: ReadonlySet<string> = new Set(['INFECTED', 'FAILED']);

const SEVERITY_ORDER: Record<IssueSeverity, number> = {
  BLOCKER: 0,
  REVIEWER_DECISION: 1,
  WARNING: 2,
  NOT_STARTED: 3,
  INFO: 4,
};

/** Latest time any recorded input changed, from server-held timestamps only. */
function latestInputChange(input: ReadinessInput): string | null {
  const stamps: string[] = [];
  for (const list of [input.incomeItems, input.credits, input.deductions, input.elections]) {
    for (const item of list ?? []) stamps.push(item.updatedAt);
  }
  for (const fact of input.facts ?? []) {
    if (fact.confirmedAt) stamps.push(fact.confirmedAt);
  }
  return stamps.length === 0 ? null : stamps.reduce((a, b) => (a > b ? a : b));
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function currentRun(runs: CalculationRun[]): CalculationRun | null {
  const live = runs.filter((run) => run.supersededByRunId === null);
  if (live.length === 0) return null;
  return [...live].sort((a, b) => b.runSequence - a.runSequence)[0] ?? null;
}

/**
 * The API records rejections without making them the "active approval" (only an
 * approved decision is active), so the workspace reads the latest live decision
 * from the approval history instead of looking at activeApproval alone.
 */
function latestLiveDecision(run: CalculationRun): CalculationRun['approvals'][number] | null {
  const live = run.approvals.filter((approval) => approval.invalidatedAt === null);
  if (live.length === 0) return null;
  return [...live].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0] ?? null;
}

/**
 * Three independent readiness views. None of them is derived from the case
 * status or from document upload alone: preparation counts completed workflow
 * steps, tax-data readiness reflects the snapshot requirements and recorded
 * evidence, and approval readiness reflects the latest computation run and its
 * maker-checker decision.
 */
export function assessReadiness(input: ReadinessInput): WorkspaceReadiness {
  const { taxCase } = input;
  const panel = (name: string) => `/cases/${taxCase.id}#${name}-heading`;
  const profileHref = `/clients/${taxCase.clientId}/taxpayer-profile`;

  const documents = input.documents;
  const facts = input.facts;
  const incomeItems = input.incomeItems;
  const completeness = input.completeness;
  const runs = input.runs;

  const confirmedFacts = facts?.filter((fact) => fact.status === 'CONFIRMED') ?? [];
  const proposedFacts = facts?.filter((fact) => fact.status === 'PROPOSED') ?? [];
  const disputedFacts = facts?.filter((fact) => fact.status === 'DISPUTED') ?? [];

  /* ---------------------------------------------------------------- preparation */

  const steps: PreparationStep[] = [
    {
      code: 'PROFILE',
      label: 'Taxpayer profile recorded',
      done: input.profile?.recorded === true,
      href: profileHref,
    },
    {
      code: 'INCOME_SOURCES',
      label: 'Income source categories selected',
      done: taxCase.caseSetup !== null,
      href: panel('case-setup'),
    },
    {
      code: 'PREPARER',
      label: 'Preparer assigned',
      done: taxCase.assignedPreparerId !== null,
      href: panel('case-details'),
    },
    {
      code: 'REVIEWER',
      label: 'Reviewer assigned',
      done: taxCase.assignedReviewerId !== null,
      href: panel('case-details'),
    },
    {
      code: 'DOCUMENTS',
      label: 'Source documents registered',
      done:
        documents !== null && documents.some((document) => document.status !== 'UPLOAD_PENDING'),
      href: panel('documents'),
    },
    {
      code: 'FACTS',
      label: 'At least one fact confirmed',
      done: confirmedFacts.length > 0,
      href: panel('facts'),
    },
    {
      code: 'INCOME',
      label: 'Income recorded',
      done: incomeItems !== null && incomeItems.length > 0,
      href: panel('income'),
    },
  ];
  const stepsDone = steps.filter((step) => step.done).length;
  const preparationState: ReadinessState =
    stepsDone === steps.length ? 'COMPLETE' : stepsDone === 0 ? 'NOT_STARTED' : 'ACTION_REQUIRED';

  const preparationIssues: ReadinessIssue[] = [];
  if (!steps[0]?.done) {
    preparationIssues.push({
      code: 'PROFILE_NOT_RECORDED',
      dimension: 'preparation',
      severity: 'NOT_STARTED',
      title: 'Taxpayer profile not recorded',
      detail:
        'Record the taxpayer category and residential status for this client before the return can be prepared.',
      href: profileHref,
    });
  }
  if (!steps[1]?.done) {
    preparationIssues.push({
      code: 'INCOME_SOURCES_NOT_RECORDED',
      dimension: 'preparation',
      severity: 'NOT_STARTED',
      title: 'Income source categories not selected',
      detail:
        'Select the income heads this case will collect. This records intent only; no amounts or facts are created.',
      href: panel('case-setup'),
    });
  }

  /* -------------------------------------------------------------------- tax data */

  const taxDataIssues: ReadinessIssue[] = [];
  const unmetRequirements = new Set<string>();

  if (!completeness) {
    taxDataIssues.push({
      code: 'REQUIREMENTS_UNAVAILABLE',
      dimension: 'taxData',
      severity: 'WARNING',
      title: 'Snapshot requirements unavailable',
      detail:
        'The completeness check could not be read, so tax-data readiness cannot be confirmed. Retry the page.',
      href: panel('readiness'),
    });
  } else {
    for (const requirement of completeness.requirements) {
      unmetRequirements.add(requirement.code);
      const severity: IssueSeverity =
        requirement.severity === 'WARNING'
          ? 'WARNING'
          : WORK_NOT_DONE_REQUIREMENTS.has(requirement.code)
            ? 'NOT_STARTED'
            : 'BLOCKER';
      taxDataIssues.push({
        code: `REQUIREMENT_${requirement.code}`,
        dimension: 'taxData',
        severity,
        title: REQUIREMENT_TITLES[requirement.code] ?? requirement.message,
        detail: requirement.message,
        href: panel(REQUIREMENT_PANELS[requirement.code] ?? 'income'),
      });
    }
  }

  if (documents !== null) {
    const blocking = documents.filter(
      (document) =>
        BLOCKING_DOCUMENT_STATUSES.has(document.status) ||
        BLOCKING_SCAN_STATUSES.has(document.scanStatus),
    );
    if (blocking.length > 0) {
      taxDataIssues.push({
        code: 'DOCUMENTS_BLOCKING',
        dimension: 'taxData',
        severity: 'BLOCKER',
        title: 'Documents failed processing',
        detail: `${plural(blocking.length, 'document')} failed scanning or processing and cannot support any recorded figure.`,
        href: panel('documents'),
      });
    }
    const awaitingReview = documents.filter((document) => document.status === 'REVIEW_REQUIRED');
    if (awaitingReview.length > 0) {
      taxDataIssues.push({
        code: 'DOCUMENTS_AWAITING_REVIEW',
        dimension: 'taxData',
        severity: 'NOT_STARTED',
        title: 'Extracted documents await review',
        detail: `${plural(awaitingReview.length, 'document')} finished extraction and need a preparer review.`,
        href: `/review/${awaitingReview[0]?.id ?? ''}`,
      });
    }
    if (!documents.some((document) => document.status !== 'UPLOAD_PENDING')) {
      taxDataIssues.push({
        code: 'NO_SOURCE_DOCUMENTS',
        dimension: 'taxData',
        severity: 'NOT_STARTED',
        title: 'No source documents yet',
        detail:
          'Register the documents this case will rely on; uploads and extraction run through the document review screen.',
        href: panel('documents'),
      });
    }
  }

  if (facts !== null && !unmetRequirements.has('CONFIRMED_FACTS_PRESENT')) {
    if (proposedFacts.length > 0) {
      taxDataIssues.push({
        code: 'PROPOSED_FACTS_PENDING',
        dimension: 'taxData',
        severity: 'NOT_STARTED',
        title: 'Proposed facts await confirmation',
        detail: `${plural(proposedFacts.length, 'proposed fact')} came from extraction or entry and still needs preparer confirmation.`,
        href: panel('facts'),
      });
    }
  }
  if (disputedFacts.length > 0) {
    taxDataIssues.push({
      code: 'DISPUTED_FACTS',
      dimension: 'taxData',
      severity: 'WARNING',
      title: 'Facts are disputed',
      detail: `${plural(disputedFacts.length, 'fact')} is disputed and may conflict with the evidence.`,
      href: panel('facts'),
    });
  }

  if (
    incomeItems !== null &&
    incomeItems.length === 0 &&
    !unmetRequirements.has('INCOME_ITEMS_PRESENT')
  ) {
    taxDataIssues.push({
      code: 'INCOME_NOT_RECORDED',
      dimension: 'taxData',
      severity: 'NOT_STARTED',
      title: 'No income recorded yet',
      detail:
        'The selected income categories have no structured income item. Add the amounts as they are confirmed.',
      href: panel('income'),
    });
  }

  if (input.reconciliations !== null) {
    for (const bundle of input.reconciliations) {
      if (bundle.summary.status === 'FAILED') {
        taxDataIssues.push({
          code: 'RECONCILIATION_RUN_FAILED',
          dimension: 'taxData',
          severity: 'BLOCKER',
          title: 'Reconciliation run failed',
          detail: `The ${bundle.summary.reconciliationType} run did not complete, so its sources were never compared.`,
          href: panel('reconciliations'),
        });
        continue;
      }
      if (bundle.items === null) continue;
      const escalated = bundle.items.filter(
        (item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === 'ESCALATED',
      );
      if (escalated.length > 0) {
        taxDataIssues.push({
          code: `RECONCILIATION_ESCALATED_${bundle.summary.reconciliationType}`,
          dimension: 'taxData',
          severity: 'REVIEWER_DECISION',
          title: 'Escalated differences await a reviewer decision',
          detail: `${plural(escalated.length, 'difference')} in the ${bundle.summary.reconciliationType} run ${escalated.length === 1 ? 'was' : 'were'} escalated and still need a reviewer to accept, correct or reject.`,
          href: panel('reconciliations'),
        });
      }
      const unresolved = bundle.items.filter(
        (item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === null,
      );
      if (unresolved.length > 0) {
        taxDataIssues.push({
          code: `RECONCILIATION_UNRESOLVED_${bundle.summary.reconciliationType}`,
          dimension: 'taxData',
          severity: 'WARNING',
          title: 'Reconciliation differences are unresolved',
          detail: `${plural(unresolved.length, 'difference')} in the ${bundle.summary.reconciliationType} run has no resolution decision.`,
          href: panel('reconciliations'),
        });
      }
    }
  }

  if (input.snapshots) {
    const latest = [...input.snapshots].sort((a, b) => b.snapshotVersion - a.snapshotVersion)[0];
    const changedAt = latestInputChange(input);
    if (latest && changedAt && changedAt > latest.createdAt) {
      taxDataIssues.push({
        code: 'INPUTS_CHANGED_AFTER_SNAPSHOT',
        dimension: 'taxData',
        severity: 'WARNING',
        title: 'Inputs changed after the latest snapshot',
        detail: `Snapshot v${latest.snapshotVersion} no longer matches the recorded inputs. Create a new snapshot before computing again; the earlier snapshot and its runs stay unchanged.`,
        href: panel('runs'),
      });
    } else if (latest) {
      taxDataIssues.push({
        code: 'SNAPSHOT_CURRENT',
        dimension: 'taxData',
        severity: 'INFO',
        title: `Snapshot v${latest.snapshotVersion} matches the recorded inputs`,
        detail: 'No schedule or fact has changed since this snapshot was frozen.',
        href: panel('runs'),
      });
    }
  }

  const taxDataBlockers = taxDataIssues.filter((issue) => issue.severity === 'BLOCKER').length;
  const taxDataReviewerDecisions = taxDataIssues.filter(
    (issue) => issue.severity === 'REVIEWER_DECISION',
  ).length;
  const taxDataWarnings =
    taxDataIssues.filter((issue) => issue.severity === 'WARNING').length + taxDataReviewerDecisions;
  const taxDataNotStarted = taxDataIssues.filter(
    (issue) => issue.severity === 'NOT_STARTED',
  ).length;
  const nothingRecorded =
    incomeItems !== null &&
    incomeItems.length === 0 &&
    facts !== null &&
    confirmedFacts.length === 0;

  let taxDataState: ReadinessState;
  if (taxDataBlockers > 0) taxDataState = 'BLOCKED';
  else if (!completeness) taxDataState = 'ACTION_REQUIRED';
  else if (nothingRecorded) taxDataState = 'NOT_STARTED';
  else if (taxDataWarnings + taxDataNotStarted > 0) taxDataState = 'ACTION_REQUIRED';
  else taxDataState = 'COMPLETE';

  const requirementCount = completeness?.requirements.length ?? 0;
  const taxDataSummary =
    taxDataState === 'BLOCKED'
      ? `${plural(taxDataBlockers, 'genuine blocker')} must be resolved before computation`
      : taxDataState === 'NOT_STARTED'
        ? 'No confirmed tax data recorded yet'
        : taxDataState === 'ACTION_REQUIRED'
          ? `${plural(taxDataWarnings + taxDataNotStarted, 'item')} need attention`
          : completeness
            ? 'All snapshot requirements are satisfied'
            : 'Requirements could not be checked';

  /* -------------------------------------------------------------------- approval */

  const approvalIssues: ReadinessIssue[] = [];
  const run = runs ? currentRun(runs) : null;
  const latestDecision = run ? latestLiveDecision(run) : null;
  let approvalState: ReadinessState;
  let approvalSummary: string;

  if (runs === null) {
    approvalState = 'ACTION_REQUIRED';
    approvalSummary = 'Computation history unavailable';
    approvalIssues.push({
      code: 'RUNS_UNAVAILABLE',
      dimension: 'approval',
      severity: 'WARNING',
      title: 'Computation history unavailable',
      detail: 'The calculation runs could not be read, so approval readiness cannot be confirmed.',
      href: panel('runs'),
    });
  } else if (!run) {
    approvalState = 'NOT_STARTED';
    approvalSummary = 'No current computation run';
    approvalIssues.push({
      code: 'NO_COMPUTATION_RUN',
      dimension: 'approval',
      severity: 'NOT_STARTED',
      title: 'No computation run yet',
      detail: 'Compute the return from a frozen input snapshot before a reviewer can decide.',
      href: panel('runs'),
    });
  } else if (run.status === 'FAILED' || run.blockers.length > 0) {
    approvalState = 'BLOCKED';
    approvalSummary = 'The latest computation cannot be approved';
    const messages = run.blockers.map((blocker) => blocker.message).join('; ');
    approvalIssues.push({
      code: 'COMPUTATION_BLOCKED',
      dimension: 'approval',
      severity: 'BLOCKER',
      title: 'Computation run is blocked',
      detail:
        messages.length > 0
          ? messages
          : (run.error?.message ?? 'The latest computation run failed and produced no result.'),
      href: panel('runs'),
    });
  } else if (run.activeApproval === null && latestDecision?.decision === 'REJECTED') {
    approvalState = 'BLOCKED';
    approvalSummary = 'The reviewer rejected the latest run';
    approvalIssues.push({
      code: 'APPROVAL_REJECTED',
      dimension: 'approval',
      severity: 'BLOCKER',
      title: 'Reviewer rejected the computation',
      detail:
        latestDecision.decisionNote.length > 0
          ? latestDecision.decisionNote
          : 'The reviewer rejected the latest run; correct the inputs and compute again.',
      href: panel('approval'),
    });
  } else if (run.resultStatus === 'NOT_A_TAX_RESULT') {
    approvalState = 'NOT_STARTED';
    approvalSummary = 'Only engineering output exists';
    approvalIssues.push({
      code: 'ENGINEERING_ONLY',
      dimension: 'approval',
      severity: 'WARNING',
      title: 'Latest output is not a tax result',
      detail:
        'The latest run used an engineering rules release. It can be acknowledged, but it cannot be approved or filed as a statutory result.',
      href: panel('runs'),
    });
  } else if (run.activeApproval?.decision === 'APPROVED') {
    approvalState = 'COMPLETE';
    approvalSummary = 'Latest computation run is approved';
  } else {
    approvalState = 'ACTION_REQUIRED';
    approvalSummary = 'Awaiting reviewer decision';
    approvalIssues.push({
      code: 'APPROVAL_PENDING',
      dimension: 'approval',
      severity: 'NOT_STARTED',
      title: 'Computation awaits review',
      detail: 'A reviewer has not yet recorded a decision for the latest computation run.',
      href: panel('approval'),
    });
  }

  if (run && confirmedFacts.some((fact) => fact.confirmedAt && fact.confirmedAt > run.computedAt)) {
    approvalIssues.push({
      code: 'COMPUTATION_STALE',
      dimension: 'approval',
      severity: 'WARNING',
      title: 'Inputs changed after the latest computation',
      detail: 'A fact was confirmed after this run was computed; compute again before approval.',
      href: panel('runs'),
    });
    if (approvalState === 'COMPLETE') {
      approvalState = 'ACTION_REQUIRED';
      approvalSummary = 'Inputs changed after approval';
    }
  }

  if (taxCase.status === 'APPROVED' && run?.activeApproval?.decision !== 'APPROVED') {
    approvalIssues.push({
      code: 'STATUS_APPROVED_WITHOUT_APPROVAL',
      dimension: 'approval',
      severity: 'WARNING',
      title: 'Case status does not match its computation',
      detail:
        'The case is marked Approved, but no active computation approval exists. Approval must reference a run.',
      href: panel('approval'),
    });
  }

  const issues = [...preparationIssues, ...taxDataIssues, ...approvalIssues].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  return {
    preparation: {
      state: preparationState,
      summary: `${stepsDone} of ${steps.length} preparation steps complete`,
      steps,
    },
    taxData: {
      state: taxDataState,
      summary: taxDataSummary,
      blockerCount: taxDataBlockers,
      warningCount: taxDataWarnings,
      notStartedCount: taxDataNotStarted,
      requirementsMet: Math.max(requirementCount - unmetRequirements.size, 0),
      requirementCount,
      requirementsAvailable: completeness !== null,
    },
    approval: {
      state: approvalState,
      summary: approvalSummary,
      runId: run?.id ?? null,
      runSequence: run?.runSequence ?? null,
      hasActiveApproval: run?.activeApproval !== null && run?.activeApproval !== undefined,
    },
    issues,
  };
}

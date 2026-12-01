import type { UUID } from '@taxsuite/domain';
import type { ActorContext } from './errors';
import { ServiceError } from './errors';
import type { CalculationRunView, ComputationService } from './computations';
import type { DocumentService } from './documents';
import type { TaxpayerProfileService } from './taxpayer-profiles';
import type {
  ReconciliationItemRecord,
  ReconciliationSummaryRecord,
  SnapshotCurrency,
  TaxInputService,
} from './tax-inputs';
import type { TaxCaseRepository } from './tax-cases';

/**
 * Engineering workflow readiness for one case. It reports what is missing,
 * contradictory, escalated or stale in the recorded evidence so a preparer knows
 * what to do next and so the server can refuse to submit an unready case. It
 * encodes no statutory eligibility rule and never computes tax.
 */
export type ReadinessClassification =
  'BLOCKING' | 'REVIEW_REQUIRED' | 'WARNING' | 'INFORMATION' | 'RESOLVED';

export type ReadinessState = 'COMPLETE' | 'ACTION_REQUIRED' | 'BLOCKED' | 'NOT_STARTED';
export type ReadinessDimensionKey = 'preparation' | 'taxData' | 'approval';

/** Workspace sections an item points at; the web maps them to a page and anchor. */
export type ReadinessSection =
  | 'profile'
  | 'case-setup'
  | 'case-details'
  | 'documents'
  | 'facts'
  | 'income'
  | 'deductions'
  | 'credits'
  | 'elections'
  | 'reconciliations'
  | 'runs'
  | 'approval'
  | 'readiness';

export interface ReadinessItem {
  /** Stable across requests for the same underlying condition. */
  id: string;
  classification: ReadinessClassification;
  /** NOT_STARTED marks work nobody has begun, as opposed to a contradiction or failure. */
  workState: 'NOT_STARTED' | null;
  dimension: ReadinessDimensionKey;
  title: string;
  detail: string;
  section: ReadinessSection;
  /** Optional record the item concerns, for example a document id to open. */
  targetId?: UUID;
}

export interface PreparationStep {
  code: string;
  label: string;
  done: boolean;
  section: ReadinessSection;
}

export interface SnapshotReadiness {
  /** NONE: no snapshot. CURRENT: matches the inputs. STALE: inputs differ. UNVERIFIABLE: cannot be compared. */
  state: 'NONE' | 'CURRENT' | 'STALE' | 'UNVERIFIABLE';
  latestSnapshotId: UUID | null;
  snapshotVersion: number | null;
  snapshotSha256: string | null;
  currentStateSha256: string | null;
  snapshotStateSha256: string | null;
}

export interface SubmissionReadiness {
  allowed: boolean;
  reasons: Array<{ code: string; message: string; section: ReadinessSection }>;
}

export interface CaseReadiness {
  caseId: UUID;
  generatedAt: string;
  overall: ReadinessState;
  dimensions: {
    preparation: { state: ReadinessState; summary: string; steps: PreparationStep[] };
    taxData: {
      state: ReadinessState;
      summary: string;
      blockerCount: number;
      warningCount: number;
      notStartedCount: number;
      requirementsMet: number;
      requirementCount: number;
      requirementsAvailable: boolean;
    };
    approval: {
      state: ReadinessState;
      summary: string;
      runId: UUID | null;
      runSequence: number | null;
      hasActiveApproval: boolean;
    };
  };
  counts: Record<ReadinessClassification, number>;
  items: ReadinessItem[];
  snapshot: SnapshotReadiness;
  submission: SubmissionReadiness;
}

interface RequirementLike {
  code: string;
  severity: 'BLOCKER' | 'WARNING';
  message: string;
}

/** Null collections mean the section could not be read; they never mean "empty". */
export interface ReadinessInput {
  taxCase: {
    id: UUID;
    clientId: UUID;
    status: string;
    caseSetup: unknown | null;
    assignedPreparerId: UUID | null;
    assignedReviewerId: UUID | null;
  };
  profileRecorded: boolean | null;
  documents: Array<{ id: UUID; status: string; scanStatus: string }> | null;
  facts: Array<{ status: string; confirmedAt?: string | null }> | null;
  incomeItemCount: number | null;
  completeness: { requirements: RequirementLike[] } | null;
  reconciliations: Array<{
    summary: Pick<ReconciliationSummaryRecord, 'reconciliationType' | 'status'>;
    items: Array<Pick<ReconciliationItemRecord, 'matchStatus' | 'resolutionCode'>> | null;
  }> | null;
  runs: CalculationRunView[] | null;
  currency: SnapshotCurrency;
}

/**
 * Snapshot requirements that describe work the preparer has not done yet. The
 * snapshot service reports them as blockers because a snapshot may not be frozen
 * without them, but readiness distinguishes them from genuine contradictions.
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

const REQUIREMENT_SECTIONS: Readonly<Record<string, ReadinessSection>> = Object.freeze({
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

const CLASSIFICATION_ORDER: Record<ReadinessClassification, number> = {
  BLOCKING: 0,
  REVIEW_REQUIRED: 1,
  WARNING: 2,
  INFORMATION: 3,
  RESOLVED: 4,
};

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function currentRun(runs: CalculationRunView[]): CalculationRunView | null {
  const live = runs.filter((run) => run.supersededByRunId === null);
  return [...live].sort((a, b) => b.runSequence - a.runSequence)[0] ?? null;
}

function latestLiveDecision(
  run: CalculationRunView,
): CalculationRunView['approvals'][number] | null {
  const live = run.approvals.filter((approval) => approval.invalidatedAt === null);
  return [...live].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0] ?? null;
}

export function assessCaseReadiness(input: ReadinessInput, generatedAt: string): CaseReadiness {
  const { taxCase } = input;
  const items: ReadinessItem[] = [];
  const add = (
    item: Omit<ReadinessItem, 'workState'> & { workState?: 'NOT_STARTED' | null },
  ): void => {
    items.push({ ...item, workState: item.workState ?? null });
  };

  const documents = input.documents;
  const facts = input.facts;
  const runs = input.runs;
  const completeness = input.completeness;
  const confirmedFacts = facts?.filter((fact) => fact.status === 'CONFIRMED') ?? [];
  const proposedFacts = facts?.filter((fact) => fact.status === 'PROPOSED') ?? [];
  const disputedFacts = facts?.filter((fact) => fact.status === 'DISPUTED') ?? [];

  /* ---------------------------------------------------------------- preparation */

  const steps: PreparationStep[] = [
    {
      code: 'PROFILE',
      label: 'Taxpayer profile recorded',
      done: input.profileRecorded === true,
      section: 'profile',
    },
    {
      code: 'INCOME_SOURCES',
      label: 'Income source categories selected',
      done: taxCase.caseSetup !== null,
      section: 'case-setup',
    },
    {
      code: 'PREPARER',
      label: 'Preparer assigned',
      done: taxCase.assignedPreparerId !== null,
      section: 'case-details',
    },
    {
      code: 'REVIEWER',
      label: 'Reviewer assigned',
      done: taxCase.assignedReviewerId !== null,
      section: 'case-details',
    },
    {
      code: 'DOCUMENTS',
      label: 'Source documents registered',
      done:
        documents !== null && documents.some((document) => document.status !== 'UPLOAD_PENDING'),
      section: 'documents',
    },
    {
      code: 'FACTS',
      label: 'At least one fact confirmed',
      done: confirmedFacts.length > 0,
      section: 'facts',
    },
    {
      code: 'INCOME',
      label: 'Income recorded',
      done: input.incomeItemCount !== null && input.incomeItemCount > 0,
      section: 'income',
    },
  ];
  const stepsDone = steps.filter((step) => step.done).length;
  const preparationState: ReadinessState =
    stepsDone === steps.length ? 'COMPLETE' : stepsDone === 0 ? 'NOT_STARTED' : 'ACTION_REQUIRED';

  for (const step of steps) {
    if (step.done) {
      add({
        id: `STEP_${step.code}`,
        classification: 'RESOLVED',
        dimension: 'preparation',
        title: step.label,
        detail: 'Recorded.',
        section: step.section,
      });
    }
  }
  if (!steps[0]?.done) {
    add({
      id: 'PROFILE_NOT_RECORDED',
      classification: 'WARNING',
      workState: 'NOT_STARTED',
      dimension: 'preparation',
      title: 'Taxpayer profile not recorded',
      detail:
        'Record the taxpayer category and residential status for this client before the return can be prepared.',
      section: 'profile',
    });
  }
  if (!steps[1]?.done) {
    add({
      id: 'INCOME_SOURCES_NOT_RECORDED',
      classification: 'WARNING',
      workState: 'NOT_STARTED',
      dimension: 'preparation',
      title: 'Income source categories not selected',
      detail:
        'Select the income heads this case will collect. This records intent only; no amounts or facts are created.',
      section: 'case-setup',
    });
  }

  /* -------------------------------------------------------------------- tax data */

  const unmetRequirements = new Set<string>();
  if (!completeness) {
    add({
      id: 'REQUIREMENTS_UNAVAILABLE',
      classification: 'WARNING',
      dimension: 'taxData',
      title: 'Snapshot requirements unavailable',
      detail:
        'The completeness check could not be read, so tax-data readiness cannot be confirmed. Retry the page.',
      section: 'readiness',
    });
  } else {
    for (const requirement of completeness.requirements) {
      unmetRequirements.add(requirement.code);
      const workNotDone = WORK_NOT_DONE_REQUIREMENTS.has(requirement.code);
      add({
        id: `REQUIREMENT_${requirement.code}`,
        classification: requirement.severity === 'WARNING' ? 'WARNING' : 'BLOCKING',
        workState: requirement.severity === 'BLOCKER' && workNotDone ? 'NOT_STARTED' : null,
        dimension: 'taxData',
        title: REQUIREMENT_TITLES[requirement.code] ?? requirement.message,
        detail: requirement.message,
        section: REQUIREMENT_SECTIONS[requirement.code] ?? 'income',
      });
    }
    if (completeness.requirements.length === 0) {
      add({
        id: 'REQUIREMENTS_MET',
        classification: 'RESOLVED',
        dimension: 'taxData',
        title: 'All snapshot requirements are satisfied',
        detail: 'The mandatory confirmed inputs are present.',
        section: 'readiness',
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
      add({
        id: 'DOCUMENTS_BLOCKING',
        classification: 'BLOCKING',
        dimension: 'taxData',
        title: 'Documents failed processing',
        detail: `${plural(blocking.length, 'document')} failed scanning or processing and cannot support any recorded figure.`,
        section: 'documents',
      });
    }
    const awaitingReview = documents.filter((document) => document.status === 'REVIEW_REQUIRED');
    if (awaitingReview.length > 0) {
      add({
        id: 'DOCUMENTS_AWAITING_REVIEW',
        classification: 'INFORMATION',
        workState: 'NOT_STARTED',
        dimension: 'taxData',
        title: 'Extracted documents await review',
        detail: `${plural(awaitingReview.length, 'document')} finished extraction and need a preparer review.`,
        section: 'documents',
        ...(awaitingReview[0] ? { targetId: awaitingReview[0].id } : {}),
      });
    }
    if (!documents.some((document) => document.status !== 'UPLOAD_PENDING')) {
      add({
        id: 'NO_SOURCE_DOCUMENTS',
        classification: 'INFORMATION',
        workState: 'NOT_STARTED',
        dimension: 'taxData',
        title: 'No source documents yet',
        detail:
          'Register the documents this case will rely on; uploads and extraction run through the document review screen.',
        section: 'documents',
      });
    }
  }

  if (facts !== null && !unmetRequirements.has('CONFIRMED_FACTS_PRESENT')) {
    if (proposedFacts.length > 0) {
      add({
        id: 'PROPOSED_FACTS_PENDING',
        classification: 'WARNING',
        workState: 'NOT_STARTED',
        dimension: 'taxData',
        title: 'Proposed facts await confirmation',
        detail: `${plural(proposedFacts.length, 'proposed fact')} came from extraction or entry and still needs preparer confirmation.`,
        section: 'facts',
      });
    }
  }
  if (disputedFacts.length > 0) {
    add({
      id: 'DISPUTED_FACTS',
      classification: 'WARNING',
      dimension: 'taxData',
      title: 'Facts are disputed',
      detail: `${plural(disputedFacts.length, 'fact')} is disputed and may conflict with the evidence.`,
      section: 'facts',
    });
  }

  if (
    input.incomeItemCount !== null &&
    input.incomeItemCount === 0 &&
    !unmetRequirements.has('INCOME_ITEMS_PRESENT')
  ) {
    add({
      id: 'INCOME_NOT_RECORDED',
      classification: 'WARNING',
      workState: 'NOT_STARTED',
      dimension: 'taxData',
      title: 'No income recorded yet',
      detail:
        'The selected income categories have no structured income item. Add the amounts as they are confirmed.',
      section: 'income',
    });
  }

  if (input.reconciliations !== null) {
    for (const bundle of input.reconciliations) {
      const type = bundle.summary.reconciliationType;
      if (bundle.summary.status === 'FAILED') {
        add({
          id: `RECONCILIATION_RUN_FAILED_${type}`,
          classification: 'BLOCKING',
          dimension: 'taxData',
          title: 'Reconciliation run failed',
          detail: `The ${type} run did not complete, so its sources were never compared.`,
          section: 'reconciliations',
        });
        continue;
      }
      if (bundle.items === null) continue;
      const escalated = bundle.items.filter(
        (item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === 'ESCALATED',
      );
      if (escalated.length > 0) {
        add({
          id: `RECONCILIATION_ESCALATED_${type}`,
          classification: 'REVIEW_REQUIRED',
          dimension: 'taxData',
          title: 'Escalated differences await a reviewer decision',
          detail: `${plural(escalated.length, 'difference')} in the ${type} run ${escalated.length === 1 ? 'was' : 'were'} escalated and still need a reviewer to accept, correct or reject.`,
          section: 'reconciliations',
        });
      }
      const unresolved = bundle.items.filter(
        (item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === null,
      );
      if (unresolved.length > 0) {
        add({
          id: `RECONCILIATION_UNRESOLVED_${type}`,
          classification: 'WARNING',
          dimension: 'taxData',
          title: 'Reconciliation differences are unresolved',
          detail: `${plural(unresolved.length, 'difference')} in the ${type} run has no resolution decision.`,
          section: 'reconciliations',
        });
      }
    }
  }

  if (input.reconciliations === null) {
    add({
      id: 'RECONCILIATION_STATUS_UNAVAILABLE',
      classification: 'WARNING',
      dimension: 'taxData',
      title: 'Reconciliation status unavailable',
      detail: 'The reconciliation runs could not be read, so open differences cannot be ruled out.',
      section: 'reconciliations',
    });
  }

  /* ------------------------------------------------------------------- snapshot */

  const currency = input.currency;
  const snapshotState: SnapshotReadiness['state'] =
    currency.latestSnapshot === null
      ? 'NONE'
      : currency.current === true
        ? 'CURRENT'
        : currency.snapshotStateSha256 === null
          ? 'UNVERIFIABLE'
          : 'STALE';
  const snapshot: SnapshotReadiness = {
    state: snapshotState,
    latestSnapshotId: currency.latestSnapshot?.id ?? null,
    snapshotVersion: currency.latestSnapshot?.snapshotVersion ?? null,
    snapshotSha256: currency.latestSnapshot?.sha256 ?? null,
    currentStateSha256: currency.currentStateSha256,
    snapshotStateSha256: currency.snapshotStateSha256,
  };
  if (snapshotState === 'STALE' || snapshotState === 'UNVERIFIABLE') {
    add({
      id: 'INPUTS_CHANGED_AFTER_SNAPSHOT',
      classification: 'WARNING',
      dimension: 'taxData',
      title:
        snapshotState === 'STALE'
          ? 'Inputs changed after the latest snapshot'
          : 'The latest snapshot cannot be compared with the inputs',
      detail:
        snapshotState === 'STALE'
          ? `Snapshot v${snapshot.snapshotVersion} no longer matches the confirmed inputs (an entry was added, edited or deleted, or a fact changed). Create a new snapshot; the earlier snapshot and its runs stay unchanged.`
          : `Snapshot v${snapshot.snapshotVersion} predates the comparable payload format. Create a new snapshot.`,
      section: 'runs',
    });
  } else if (snapshotState === 'CURRENT') {
    add({
      id: 'SNAPSHOT_CURRENT',
      classification: 'RESOLVED',
      dimension: 'taxData',
      title: `Snapshot v${snapshot.snapshotVersion} matches the confirmed inputs`,
      detail: 'No input or confirmed fact differs from what this snapshot froze.',
      section: 'runs',
    });
  }

  const taxDataItems = () => items.filter((item) => item.dimension === 'taxData');
  const taxDataBlockers = taxDataItems().filter((item) => item.classification === 'BLOCKING');
  const taxDataReview = taxDataItems().filter((item) => item.classification === 'REVIEW_REQUIRED');
  const taxDataWarnings = taxDataItems().filter((item) => item.classification === 'WARNING');
  const taxDataNotStarted = taxDataItems().filter(
    (item) => item.workState === 'NOT_STARTED' && item.classification !== 'BLOCKING',
  );
  const genuineBlockers = taxDataBlockers.filter((item) => item.workState === null);
  const nothingRecorded =
    input.incomeItemCount !== null &&
    input.incomeItemCount === 0 &&
    facts !== null &&
    confirmedFacts.length === 0;

  let taxDataState: ReadinessState;
  if (genuineBlockers.length > 0) taxDataState = 'BLOCKED';
  else if (!completeness) taxDataState = 'ACTION_REQUIRED';
  else if (nothingRecorded) taxDataState = 'NOT_STARTED';
  else if (
    taxDataBlockers.length +
      taxDataReview.length +
      taxDataWarnings.length +
      taxDataNotStarted.length >
    0
  ) {
    taxDataState = 'ACTION_REQUIRED';
  } else taxDataState = 'COMPLETE';

  const requirementCount = completeness?.requirements.length ?? 0;
  const taxDataSummary =
    taxDataState === 'BLOCKED'
      ? `${plural(genuineBlockers.length, 'genuine blocker')} must be resolved before computation`
      : taxDataState === 'NOT_STARTED'
        ? 'No confirmed tax data recorded yet'
        : taxDataState === 'ACTION_REQUIRED'
          ? `${plural(
              taxDataBlockers.length +
                taxDataReview.length +
                taxDataWarnings.length +
                taxDataNotStarted.length,
              'item',
            )} need attention`
          : completeness
            ? 'All snapshot requirements are satisfied'
            : 'Requirements could not be checked';

  /* -------------------------------------------------------------------- approval */

  const run = runs ? currentRun(runs) : null;
  const latestDecision = run ? latestLiveDecision(run) : null;
  let approvalState: ReadinessState;
  let approvalSummary: string;

  if (runs === null) {
    approvalState = 'ACTION_REQUIRED';
    approvalSummary = 'Computation history unavailable';
    add({
      id: 'RUNS_UNAVAILABLE',
      classification: 'WARNING',
      dimension: 'approval',
      title: 'Computation history unavailable',
      detail: 'The calculation runs could not be read, so approval readiness cannot be confirmed.',
      section: 'runs',
    });
  } else if (!run) {
    approvalState = 'NOT_STARTED';
    approvalSummary = 'No current computation run';
    add({
      id: 'NO_COMPUTATION_RUN',
      classification: 'INFORMATION',
      workState: 'NOT_STARTED',
      dimension: 'approval',
      title: 'No computation run yet',
      detail: 'Compute the return from a frozen input snapshot before a reviewer can decide.',
      section: 'runs',
    });
  } else if (run.status === 'FAILED' || run.blockers.length > 0) {
    approvalState = 'BLOCKED';
    approvalSummary = 'The latest computation cannot be approved';
    const messages = run.blockers.map((blocker) => blocker.message).join('; ');
    add({
      id: 'COMPUTATION_BLOCKED',
      classification: 'BLOCKING',
      dimension: 'approval',
      title: 'Computation run is blocked',
      detail:
        messages.length > 0
          ? messages
          : (run.error?.message ?? 'The latest computation run failed and produced no result.'),
      section: 'runs',
    });
  } else if (run.activeApproval === null && latestDecision?.decision === 'REJECTED') {
    approvalState = 'BLOCKED';
    approvalSummary = 'The reviewer rejected the latest run';
    add({
      id: 'APPROVAL_REJECTED',
      classification: 'BLOCKING',
      dimension: 'approval',
      title: 'Reviewer rejected the computation',
      detail:
        latestDecision.decisionNote.length > 0
          ? latestDecision.decisionNote
          : 'The reviewer rejected the latest run; correct the inputs and compute again.',
      section: 'approval',
    });
  } else if (run.resultStatus === 'NOT_A_TAX_RESULT') {
    approvalState = 'NOT_STARTED';
    approvalSummary = 'Only engineering output exists';
    add({
      id: 'ENGINEERING_ONLY',
      classification: 'WARNING',
      dimension: 'approval',
      title: 'Latest output is not a tax result',
      detail:
        'The latest run used an engineering rules release. It can be acknowledged, but it cannot be approved or filed as a statutory result.',
      section: 'runs',
    });
  } else if (run.activeApproval?.decision === 'APPROVED') {
    approvalState = 'COMPLETE';
    approvalSummary = 'Latest computation run is approved';
    add({
      id: 'RUN_APPROVED',
      classification: 'RESOLVED',
      dimension: 'approval',
      title: 'Latest computation run is approved',
      detail: 'A reviewer approved the exact run, snapshot and result hashes.',
      section: 'approval',
    });
  } else {
    approvalState = 'ACTION_REQUIRED';
    approvalSummary = 'Awaiting reviewer decision';
    add({
      id: 'APPROVAL_PENDING',
      classification: 'INFORMATION',
      workState: 'NOT_STARTED',
      dimension: 'approval',
      title: 'Computation awaits review',
      detail: 'A reviewer has not yet recorded a decision for the latest computation run.',
      section: 'approval',
    });
  }

  if (run && snapshot.latestSnapshotId !== null && run.snapshotId !== snapshot.latestSnapshotId) {
    add({
      id: 'COMPUTATION_STALE',
      classification: 'WARNING',
      dimension: 'approval',
      title: 'The latest computation used an earlier snapshot',
      detail:
        'A newer snapshot exists than the one the latest run used; compute again before approval.',
      section: 'runs',
    });
    if (approvalState === 'COMPLETE') {
      approvalState = 'ACTION_REQUIRED';
      approvalSummary = 'Inputs changed after approval';
    }
  }

  if (taxCase.status === 'APPROVED' && run?.activeApproval?.decision !== 'APPROVED') {
    add({
      id: 'STATUS_APPROVED_WITHOUT_APPROVAL',
      classification: 'WARNING',
      dimension: 'approval',
      title: 'Case status does not match its computation',
      detail:
        'The case is marked Approved, but no active computation approval exists. Approval must reference a run.',
      section: 'approval',
    });
  }

  /* ------------------------------------------------------------------ assembly */

  items.sort(
    (a, b) =>
      CLASSIFICATION_ORDER[a.classification] - CLASSIFICATION_ORDER[b.classification] ||
      a.id.localeCompare(b.id),
  );
  const counts: Record<ReadinessClassification, number> = {
    BLOCKING: 0,
    REVIEW_REQUIRED: 0,
    WARNING: 0,
    INFORMATION: 0,
    RESOLVED: 0,
  };
  for (const item of items) counts[item.classification] += 1;

  const reasons: SubmissionReadiness['reasons'] = [];
  if (snapshot.state === 'NONE') {
    reasons.push({
      code: 'NO_SNAPSHOT',
      message: 'Create an input snapshot from the confirmed inputs first.',
      section: 'runs',
    });
  } else if (snapshot.state !== 'CURRENT') {
    reasons.push({
      code: 'SNAPSHOT_STALE',
      message:
        'The latest snapshot no longer matches the confirmed inputs. Create a new snapshot first.',
      section: 'runs',
    });
  }
  for (const item of items) {
    if (item.classification === 'BLOCKING' || item.classification === 'REVIEW_REQUIRED') {
      reasons.push({ code: item.id, message: item.title, section: item.section });
    }
  }

  const states = [
    preparationState,
    taxDataState,
    approvalState,
  ] as const satisfies readonly ReadinessState[];
  const overall: ReadinessState = states.includes('BLOCKED')
    ? 'BLOCKED'
    : states.every((state) => state === 'COMPLETE')
      ? 'COMPLETE'
      : states.every((state) => state === 'NOT_STARTED')
        ? 'NOT_STARTED'
        : 'ACTION_REQUIRED';

  return {
    caseId: taxCase.id,
    generatedAt,
    overall,
    dimensions: {
      preparation: {
        state: preparationState,
        summary: `${stepsDone} of ${steps.length} preparation steps complete`,
        steps,
      },
      taxData: {
        state: taxDataState,
        summary: taxDataSummary,
        blockerCount: genuineBlockers.length,
        warningCount: taxDataWarnings.length + taxDataReview.length,
        notStartedCount: taxDataBlockers.length - genuineBlockers.length + taxDataNotStarted.length,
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
    },
    counts,
    items,
    snapshot,
    submission: { allowed: reasons.length === 0, reasons },
  };
}

/** Reads the persisted case state through the existing services and assesses it. */
export class CaseReadinessService {
  constructor(
    private readonly cases: Pick<TaxCaseRepository, 'findById'>,
    private readonly inputs: TaxInputService,
    private readonly profiles: Pick<TaxpayerProfileService, 'get'>,
    private readonly documents: Pick<DocumentService, 'list'>,
    private readonly computations: Pick<ComputationService, 'listRuns'>,
  ) {}

  async assess(actor: ActorContext, caseId: UUID): Promise<CaseReadiness> {
    const record = await this.cases.findById(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', `Tax case ${caseId} was not found`);

    const settled = async <T>(read: () => Promise<T>): Promise<T | null> => {
      try {
        return await read();
      } catch (error) {
        // Tenant and authorisation failures must surface, never degrade to "unavailable".
        if (
          error instanceof ServiceError &&
          (error.code === 'NOT_FOUND' ||
            error.code === 'FORBIDDEN' ||
            error.code === 'UNAUTHENTICATED')
        ) {
          throw error;
        }
        return null;
      }
    };

    const [profile, documents, facts, income, inputState, runs, summaries] = await Promise.all([
      settled(() => this.profiles.get(actor, record.clientId)),
      settled(() => this.documents.list(actor, caseId)),
      settled(() => this.inputs.listTaxFacts(actor, caseId, {})),
      settled(() => this.inputs.listIncomeItems(actor, caseId)),
      // Completeness and currency share one read of the input collections.
      settled(() => this.inputs.assessInputState(actor, caseId)),
      settled(() => this.computations.listRuns(actor, caseId, 25)),
      settled(() => this.inputs.listReconciliations(actor, caseId, 25)),
    ]);
    const completeness = inputState?.completeness ?? null;
    // When the shared read was suppressed above, the direct call raises the same failure as before.
    const currency = inputState?.currency ?? (await this.inputs.snapshotCurrency(actor, caseId));

    let reconciliations: ReadinessInput['reconciliations'] = null;
    if (summaries) {
      const latestByType = new Map<string, ReconciliationSummaryRecord>();
      for (const summary of summaries.items) {
        if (!latestByType.has(summary.reconciliationType)) {
          latestByType.set(summary.reconciliationType, summary);
        }
      }
      reconciliations = await Promise.all(
        [...latestByType.values()].map(async (summary) => {
          if (summary.status === 'FAILED') return { summary, items: null };
          const detail = await settled(() =>
            this.inputs.getReconciliation(actor, caseId, summary.id),
          );
          return { summary, items: detail?.items ?? null };
        }),
      );
    }

    return assessCaseReadiness(
      {
        taxCase: {
          id: record.id,
          clientId: record.clientId,
          status: record.status,
          caseSetup: record.caseSetup ?? null,
          assignedPreparerId: record.assignedPreparerId,
          assignedReviewerId: record.assignedReviewerId,
        },
        profileRecorded: profile ? profile.recorded : null,
        documents: documents ? documents.items : null,
        facts: facts ? (facts as Array<{ status: string; confirmedAt?: string | null }>) : null,
        incomeItemCount: income ? (income as unknown[]).length : null,
        completeness,
        reconciliations,
        runs,
        currency,
      },
      new Date().toISOString(),
    );
  }
}

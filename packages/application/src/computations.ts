import { randomBytes } from 'node:crypto';
import type {
  CapitalTransaction,
  DeductionClaim,
  IncomeItem,
  ISODateTime,
  LossBalance,
  LawFramework,
  TaxCaseInput,
  TaxComputationOutput,
  TaxCredit,
  TaxElection,
  TaxFact,
  UUID,
} from '@taxsuite/domain';
import {
  ENGINEERING_TEST_RELEASE_CODE,
  ComputationBlockedError,
  computeTaxCase,
  createEngineeringTestBundle,
  createAy202627Bundle,
  AY2026_27_RELEASE_CODE,
  type ComputationIssue,
  type RuleBundle,
} from '@taxsuite/tax-engine';
import { sha256Canonical } from './canonical';
import type { TaxPeriodRecord, TaxCaseRecord, TaxCaseRepository } from './tax-cases';
import type { TaxInputRepository } from './tax-inputs';
import type { WorkflowRepository } from './document-workflow';
import { ServiceError, type ActorContext } from './errors';

/** Bumped only with engine behaviour; persisted with every run. */
export const TAX_ENGINE_VERSION = '0.1.0';
export const SNAPSHOT_SCHEMA = 'taxsuite.confirmed-inputs.v2';

export type ComputationMode = 'FINAL' | 'PREVIEW';
export type ComputationReleaseKind = 'ENGINEERING_TEST' | 'STATUTORY';
export type ComputationResultStatus = 'STATUTORY' | 'NOT_A_TAX_RESULT';
export type ApprovalKind = 'ENGINEERING_ACKNOWLEDGEMENT' | 'STATUTORY_APPROVAL';
export type ApprovalDecision = 'APPROVED' | 'REJECTED';

export interface StoredComputationResult {
  output?: TaxComputationOutput;
  blockers?: ComputationIssue[];
  error?: { code: string; message: string };
}

/** A stored run without its frozen engine input, which list views never read and which can be large. */
export type CalculationRunSummaryRecord = Omit<CalculationRunRecord, 'inputSnapshot'>;

export interface CalculationRunRecord {
  id: UUID;
  caseId: UUID;
  runSequence: number;
  ruleReleaseId: UUID | null;
  releaseCode: string;
  releaseSha256: string;
  releaseKind: ComputationReleaseKind;
  resultStatus: ComputationResultStatus;
  engineVersion: string;
  computationMode: ComputationMode;
  snapshotId: UUID;
  snapshotSha256: string;
  framework: LawFramework;
  periodCode: string;
  status: 'SUCCEEDED' | 'FAILED';
  inputSnapshot: unknown;
  inputSha256: string;
  outputSnapshot: StoredComputationResult | null;
  outputSha256: string;
  warningCount: number;
  errorCount: number;
  computedAt: ISODateTime;
  createdBy: UUID | null;
  createdAt: string;
  supersededByRunId: UUID | null;
}

export interface CalculationApprovalRecord {
  id: UUID;
  calculationRunId: UUID;
  caseId: UUID;
  approvalKind: ApprovalKind;
  decision: ApprovalDecision;
  approverId: UUID;
  snapshotSha256: string;
  releaseSha256: string;
  outputSha256: string;
  decisionNote: string;
  decidedAt: string;
  invalidatedAt: string | null;
  invalidationReason: string | null;
}

export interface NewCalculationRun {
  firmId: UUID;
  caseId: UUID;
  ruleReleaseId: UUID | null;
  releaseCode: string;
  releaseSha256: string;
  releaseKind: ComputationReleaseKind;
  resultStatus: ComputationResultStatus;
  engineVersion: string;
  computationMode: ComputationMode;
  snapshotId: UUID;
  snapshotSha256: string;
  framework: LawFramework;
  periodCode: string;
  status: 'SUCCEEDED' | 'FAILED';
  inputSnapshot: unknown;
  inputSha256: string;
  outputSnapshot: StoredComputationResult;
  outputSha256: string;
  warningCount: number;
  errorCount: number;
  computedAt: ISODateTime;
  requestKey: string;
  createdBy: UUID;
}

export interface NewCalculationApproval {
  firmId: UUID;
  caseId: UUID;
  calculationRunId: UUID;
  approvalKind: ApprovalKind;
  decision: ApprovalDecision;
  approverId: UUID;
  snapshotSha256: string;
  releaseSha256: string;
  outputSha256: string;
  decisionNote: string;
}

/** Persistence port for immutable runs and append-only decisions. */
export interface ComputationRepository {
  findRun(firmId: UUID, caseId: UUID, runId: UUID): Promise<CalculationRunRecord | null>;
  findRunByRequestKey(
    firmId: UUID,
    caseId: UUID,
    requestKey: string,
  ): Promise<CalculationRunRecord | null>;
  listRuns(firmId: UUID, caseId: UUID, limit: number): Promise<CalculationRunSummaryRecord[]>;
  insertRun(input: NewCalculationRun): Promise<CalculationRunRecord>;
  listApprovals(firmId: UUID, caseId: UUID, runId: UUID): Promise<CalculationApprovalRecord[]>;
  /** Approvals for several runs in one query, newest decision first within each run. */
  listApprovalsForRuns(
    firmId: UUID,
    caseId: UUID,
    runIds: readonly UUID[],
  ): Promise<Map<UUID, CalculationApprovalRecord[]>>;
  insertApproval(input: NewCalculationApproval): Promise<CalculationApprovalRecord>;
}

export interface ComputationServiceOptions {
  /** Engineering releases are refused in production. */
  allowEngineeringTestRelease: boolean;
}

export interface CalculationRunView {
  id: UUID;
  caseId: UUID;
  runSequence: number;
  ruleReleaseCode: string;
  releaseSha256: string;
  releaseKind: ComputationReleaseKind;
  resultStatus: ComputationResultStatus;
  engineVersion: string;
  computationMode: ComputationMode;
  snapshotId: UUID;
  snapshotSha256: string;
  status: 'SUCCEEDED' | 'FAILED';
  disclaimer?: string;
  output: TaxComputationOutput | null;
  blockers: ComputationIssue[];
  error: { code: string; message: string } | null;
  warnings: TaxComputationOutput['warnings'];
  inputSha256: string;
  outputSha256: string;
  computedAt: ISODateTime;
  createdAt: string;
  supersededByRunId: UUID | null;
  approvals: CalculationApprovalRecord[];
  activeApproval: CalculationApprovalRecord | null;
}

export interface CalculationApprovalView {
  id: UUID;
  calculationRunId: UUID;
  approvalKind: ApprovalKind;
  decision: ApprovalDecision;
  approverId: UUID;
  snapshotSha256: string;
  releaseSha256: string;
  outputSha256: string;
  decisionNote: string;
  decidedAt: string;
  invalidatedAt: string | null;
  invalidationReason: string | null;
  label: string;
}

/** Identity and election definitions only; never rule parameters or thresholds. */
export interface RuleReleaseSummary {
  code: string;
  kind: ComputationReleaseKind;
  framework: LawFramework;
  status: 'RELEASED';
  label: string;
  statutory: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  elections: {
    electionCode: string;
    values: { selectedValue: string; regimeCode: string }[];
  }[];
}

const REQUEST_KEY = /^[0-9a-f]{64}$/;

interface ResolvedRelease {
  bundle: RuleBundle;
  code: string;
  sha256: string;
  kind: ComputationReleaseKind;
  ruleReleaseId: UUID | null;
}

interface SnapshotPayload {
  schemaVersion?: unknown;
  caseId?: unknown;
  periodCode?: unknown;
  framework?: unknown;
  completeness?: {
    status?: unknown;
    override?: { used?: unknown };
  };
  confirmedFacts?: unknown;
  incomeItems?: unknown;
  deductionClaims?: unknown;
  taxCredits?: unknown;
  taxElections?: unknown;
  lossBalances?: unknown;
  capitalTransactions?: unknown;
  bookStatements?: unknown;
}

/** Reads the election definitions the engineering bundle actually carries. */
function engineeringElections(bundle: RuleBundle): RuleReleaseSummary['elections'] {
  const definitions = bundle.parameters['REGIME.ELECTIONS'];
  if (!Array.isArray(definitions)) return [];
  const elections: RuleReleaseSummary['elections'] = [];
  for (const entry of definitions) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as { electionCode?: unknown; values?: unknown };
    if (typeof record.electionCode !== 'string' || !Array.isArray(record.values)) continue;
    const values: RuleReleaseSummary['elections'][number]['values'] = [];
    for (const value of record.values) {
      if (typeof value !== 'object' || value === null) continue;
      const item = value as { selectedValue?: unknown; regimeCode?: unknown };
      if (typeof item.selectedValue !== 'string' || typeof item.regimeCode !== 'string') continue;
      values.push({ selectedValue: item.selectedValue, regimeCode: item.regimeCode });
    }
    elections.push({ electionCode: record.electionCode, values });
  }
  return elections;
}

/** Reads the frozen books section; a snapshot taken before it existed, or without books, yields none. */
function booksFromPayload(raw: unknown): Pick<TaxCaseInput, 'books'> {
  if (!Array.isArray(raw) || raw.length === 0) return {};
  const entry = raw[0] as Record<string, unknown>;
  const ledgers = Array.isArray(entry['ledgers'])
    ? (entry['ledgers'] as Array<Record<string, unknown>>)
    : [];
  return {
    books: {
      importId: String(entry['importId']),
      snapshotSha256: String(entry['snapshotSha256']),
      companyName: String(entry['companyName']),
      periodStart: String(entry['periodStart']),
      periodEnd: String(entry['periodEnd']),
      ledgers: ledgers.map((ledger) => ({
        ledgerName: String(ledger['ledgerName']),
        tallyGroup: String(ledger['tallyGroup']),
        primaryGroup: String(ledger['primaryGroup']),
        closingAmount: String(ledger['closingAmount']),
        closingSide: ledger['closingSide'] === 'CR' ? 'CR' : 'DR',
        line: typeof ledger['line'] === 'string' ? ledger['line'] : null,
      })),
    },
  };
}

export class ComputationService {
  constructor(
    private readonly computations: ComputationRepository,
    private readonly cases: TaxCaseRepository,
    private readonly inputs: TaxInputRepository,
    private readonly workflow: WorkflowRepository,
    private readonly options: ComputationServiceOptions,
  ) {}

  /**
   * Resolves only a release the application can prove. No statutory release
   * exists yet, so a statutory code is refused instead of being approximated.
   * The engineering release is refused when it could reach a production server.
   */
  resolveRelease(code: string): ResolvedRelease {
    if (code === AY2026_27_RELEASE_CODE) {
      // Owner-unverified statutory release (docs/ASSUMPTION_REGISTER.md). Its
      // row in rule_releases is seeded by migration 018.
      const bundle = createAy202627Bundle();
      return {
        bundle,
        code: bundle.release.releaseCode,
        sha256: sha256Canonical(bundle),
        kind: 'STATUTORY',
        ruleReleaseId: bundle.release.id,
      };
    }
    if (code !== ENGINEERING_TEST_RELEASE_CODE) {
      throw new ServiceError(
        'NOT_FOUND',
        `No rule release "${code}" is available; choose ${AY2026_27_RELEASE_CODE} or the engineering test release`,
      );
    }
    if (!this.options.allowEngineeringTestRelease) {
      throw new ServiceError(
        'CONFLICT',
        'The engineering test release is disabled in this environment and produces no tax result',
      );
    }
    const bundle = createEngineeringTestBundle();
    return {
      bundle,
      code: bundle.release.releaseCode,
      sha256: sha256Canonical(bundle),
      kind: 'ENGINEERING_TEST',
      ruleReleaseId: null,
    };
  }

  /**
   * Lists only releases this service can resolve for the framework. No statutory
   * release exists, so the engineering release is the only possible entry and it
   * is absent when disabled in this environment or when it covers a different
   * framework. The summary carries identity and election definitions, never
   * rates, slabs or limits.
   */
  listReleases(framework: LawFramework): RuleReleaseSummary[] {
    const releases: RuleReleaseSummary[] = [];
    const ay = createAy202627Bundle();
    if (ay.release.framework === framework) {
      const source = ay.sourceReferences[0];
      releases.push({
        code: ay.release.releaseCode,
        kind: 'STATUTORY',
        framework,
        status: 'RELEASED',
        label: 'AY 2026-27 rule release R1 (owner-unverified; see the Assumption Register)',
        statutory: true,
        effectiveFrom: source?.effectiveFrom ?? '',
        effectiveTo: source?.effectiveTo ?? null,
        elections: engineeringElections(ay),
      });
    }
    if (!this.options.allowEngineeringTestRelease) return releases;
    const bundle = createEngineeringTestBundle();
    if (bundle.release.framework !== framework) return releases;
    const source = bundle.sourceReferences[0];
    releases.push({
      code: bundle.release.releaseCode,
      kind: 'ENGINEERING_TEST',
      framework,
      status: 'RELEASED',
      label: 'Engineering test release (synthetic; never a tax result)',
      statutory: false,
      effectiveFrom: source?.effectiveFrom ?? '',
      effectiveTo: source?.effectiveTo ?? null,
      elections: engineeringElections(bundle),
    });
    return releases;
  }

  async run(
    actor: ActorContext,
    caseId: UUID,
    request: {
      ruleReleaseCode: string;
      snapshotId: UUID;
      mode: ComputationMode;
      forceNewRun?: boolean;
    },
  ): Promise<CalculationRunView> {
    if (request.mode !== 'FINAL' && request.mode !== 'PREVIEW') {
      throw new ServiceError('VALIDATION_FAILED', 'mode must be FINAL or PREVIEW');
    }
    const record = await this.requireCase(actor, caseId);
    const release = this.resolveRelease(request.ruleReleaseCode);
    if (release.bundle.release.framework !== record.framework) {
      throw new ServiceError(
        'CONFLICT',
        `release ${release.code} covers ${release.bundle.release.framework}, not ${record.framework}`,
      );
    }
    const snapshot = await this.inputs.findSnapshot(actor.firmId, caseId, request.snapshotId);
    if (!snapshot) throw new ServiceError('NOT_FOUND', 'Input snapshot not found in this case');

    const storedHash = sha256Canonical(snapshot.payload);
    if (storedHash !== snapshot.sha256) {
      throw new ServiceError(
        'CONFLICT',
        'The stored input snapshot does not match its recorded hash; create a new snapshot',
      );
    }

    const requestKey = request.forceNewRun
      ? randomBytes(32).toString('hex')
      : sha256Canonical({
          snapshotSha256: snapshot.sha256,
          releaseCode: release.code,
          releaseSha256: release.sha256,
          mode: request.mode,
        });
    if (!REQUEST_KEY.test(requestKey)) throw new Error('request key generation failed');

    const existing = await this.computations.findRunByRequestKey(actor.firmId, caseId, requestKey);
    if (existing) return this.view(existing, []);

    const period = await this.cases.findPeriodByCode(record.periodCode);
    if (!period) throw new ServiceError('NOT_FOUND', 'Tax period not found for this case');
    if (period.framework !== record.framework) {
      throw new ServiceError('CONFLICT', 'Case framework and tax-period framework differ');
    }

    const input = buildTaxCaseInput(record, period, snapshot.payload as SnapshotPayload);
    const snapshotConfirmed = isConfirmedSnapshotPayload(snapshot.payload as SnapshotPayload);
    if (request.mode === 'FINAL' && !snapshotConfirmed) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'A FINAL computation requires a snapshot frozen from complete, confirmed inputs; use PREVIEW for provisional data',
      );
    }

    const computedAt = new Date().toISOString();
    const resultStatus: ComputationResultStatus =
      release.kind === 'STATUTORY' && request.mode === 'FINAL' ? 'STATUTORY' : 'NOT_A_TAX_RESULT';

    let stored: StoredComputationResult;
    let status: 'SUCCEEDED' | 'FAILED';
    try {
      const output = computeTaxCase({
        input,
        rules: release.bundle,
        engineVersion: TAX_ENGINE_VERSION,
        computedAt,
        mode: request.mode,
        snapshot: {
          id: snapshot.id,
          sha256: snapshot.sha256,
          confirmed: snapshotConfirmed,
        },
      });
      stored = { output };
      status = 'SUCCEEDED';
    } catch (error) {
      if (error instanceof ComputationBlockedError) {
        stored = { blockers: [...error.issues] };
      } else if (error instanceof Error) {
        stored = { error: { code: error.name, message: error.message } };
      } else {
        stored = { error: { code: 'UNKNOWN', message: String(error) } };
      }
      status = 'FAILED';
    }

    const outputSha256 = sha256Canonical(stored);
    const warnings = stored.output?.warnings ?? [];
    const blockers = stored.blockers ?? [];
    const failed = await this.computations.insertRun({
      firmId: actor.firmId,
      caseId,
      ruleReleaseId: release.ruleReleaseId,
      releaseCode: release.code,
      releaseSha256: release.sha256,
      releaseKind: release.kind,
      resultStatus: status === 'SUCCEEDED' ? resultStatus : 'NOT_A_TAX_RESULT',
      engineVersion: TAX_ENGINE_VERSION,
      computationMode: request.mode,
      snapshotId: snapshot.id,
      snapshotSha256: snapshot.sha256,
      framework: input.case.taxPeriod.framework,
      periodCode: input.case.taxPeriod.periodCode,
      status,
      inputSnapshot: input,
      inputSha256: sha256Canonical(input),
      outputSnapshot: stored,
      outputSha256,
      warningCount: warnings.length,
      errorCount: blockers.length + (stored.error ? 1 : 0),
      computedAt,
      requestKey,
      createdBy: actor.userId,
    });

    await this.workflow.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType: 'CALCULATION_RUN',
      entityId: failed.id,
      actionCode: status === 'SUCCEEDED' ? 'CREATE' : 'FAILED',
      after: {
        runSequence: failed.runSequence,
        status,
        resultStatus: failed.resultStatus,
        mode: failed.computationMode,
        releaseCode: failed.releaseCode,
        releaseSha256: failed.releaseSha256,
        snapshotSha256: failed.snapshotSha256,
        outputSha256: failed.outputSha256,
      },
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });

    return this.view(failed, []);
  }

  async getRun(actor: ActorContext, caseId: UUID, runId: UUID): Promise<CalculationRunView> {
    const record = await this.requireRun(actor, caseId, runId);
    const approvals = await this.computations.listApprovals(actor.firmId, caseId, runId);
    return this.view(record, approvals);
  }

  /**
   * The exact engine input frozen with a run. Used to derive downstream artefacts
   * (return drafts) from what was actually computed, never from live case data.
   */
  async getRunInput(actor: ActorContext, caseId: UUID, runId: UUID): Promise<TaxCaseInput> {
    const record = await this.requireRun(actor, caseId, runId);
    if (sha256Canonical(record.inputSnapshot) !== record.inputSha256) {
      throw new ServiceError('CONFLICT', 'The stored run input does not match its recorded hash');
    }
    return record.inputSnapshot as TaxCaseInput;
  }

  async listRuns(actor: ActorContext, caseId: UUID, limit: number): Promise<CalculationRunView[]> {
    await this.requireCase(actor, caseId);
    const runs = await this.computations.listRuns(actor.firmId, caseId, limit);
    const approvals = await this.computations.listApprovalsForRuns(
      actor.firmId,
      caseId,
      runs.map((run) => run.id),
    );
    return runs.map((run) => this.view(run, approvals.get(run.id) ?? []));
  }

  async decide(
    actor: ActorContext & { roles?: readonly string[] },
    caseId: UUID,
    runId: UUID,
    decision: { decision: ApprovalDecision; note: string },
  ): Promise<CalculationApprovalView> {
    if (decision.decision !== 'APPROVED' && decision.decision !== 'REJECTED') {
      throw new ServiceError('VALIDATION_FAILED', 'decision must be APPROVED or REJECTED');
    }
    if (!(actor.roles ?? []).some((role) => role === 'REVIEWER' || role === 'PARTNER')) {
      throw new ServiceError('FORBIDDEN', 'Only a reviewer or partner may decide on a run');
    }
    const note = decision.note.trim();
    if (note.length < 5 || note.length > 2000) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'decision note must contain 5 to 2000 characters',
      );
    }
    const run = await this.requireRun(actor, caseId, runId);
    if (run.status !== 'SUCCEEDED' || !run.outputSnapshot?.output) {
      throw new ServiceError('CONFLICT', 'A failed run cannot be approved or rejected');
    }
    if (run.supersededByRunId) {
      throw new ServiceError('CONFLICT', 'A superseded run cannot be decided');
    }
    if (run.createdBy && run.createdBy === actor.userId) {
      throw new ServiceError('FORBIDDEN', 'The maker of a run cannot decide on it');
    }
    const approvals = await this.computations.listApprovals(actor.firmId, caseId, runId);
    if (
      decision.decision === 'APPROVED' &&
      approvals.some((approval) => approval.decision === 'APPROVED' && !approval.invalidatedAt)
    ) {
      throw new ServiceError('CONFLICT', 'This run already has an active approval');
    }

    const approval = await this.computations.insertApproval({
      firmId: actor.firmId,
      caseId,
      calculationRunId: run.id,
      approvalKind:
        run.resultStatus === 'STATUTORY' ? 'STATUTORY_APPROVAL' : 'ENGINEERING_ACKNOWLEDGEMENT',
      decision: decision.decision,
      approverId: actor.userId,
      snapshotSha256: run.snapshotSha256,
      releaseSha256: run.releaseSha256,
      outputSha256: run.outputSha256,
      decisionNote: note,
    });

    await this.workflow.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType: 'CALCULATION_APPROVAL',
      entityId: approval.id,
      actionCode: decision.decision,
      after: {
        calculationRunId: run.id,
        approvalKind: approval.approvalKind,
        snapshotSha256: approval.snapshotSha256,
        releaseSha256: approval.releaseSha256,
        outputSha256: approval.outputSha256,
        note,
      },
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });

    return toApprovalView(approval);
  }

  private async requireCase(actor: ActorContext, caseId: UUID): Promise<TaxCaseRecord> {
    const record = await this.cases.findById(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    return record;
  }

  private async requireRun(
    actor: ActorContext,
    caseId: UUID,
    runId: UUID,
  ): Promise<CalculationRunRecord> {
    const run = await this.computations.findRun(actor.firmId, caseId, runId);
    if (!run) throw new ServiceError('NOT_FOUND', 'Calculation run not found in this case');
    return run;
  }

  private view(
    run: CalculationRunSummaryRecord,
    approvals: CalculationApprovalRecord[],
  ): CalculationRunView {
    const stored = run.outputSnapshot ?? {};
    const output = stored.output ?? null;
    const engineering = run.resultStatus !== 'STATUTORY';
    return {
      id: run.id,
      caseId: run.caseId,
      runSequence: run.runSequence,
      ruleReleaseCode: run.releaseCode,
      releaseSha256: run.releaseSha256,
      releaseKind: run.releaseKind,
      resultStatus: run.resultStatus,
      engineVersion: run.engineVersion,
      computationMode: run.computationMode,
      snapshotId: run.snapshotId,
      snapshotSha256: run.snapshotSha256,
      status: run.status,
      ...(engineering
        ? {
            disclaimer:
              'NOT A TAX RESULT - ENGINEERING TEST ONLY; no statutory release or CA-approved golden case exists',
          }
        : {}),
      output,
      blockers: stored.blockers ?? [],
      error: stored.error ?? null,
      warnings: output?.warnings ?? [],
      inputSha256: run.inputSha256,
      outputSha256: run.outputSha256,
      computedAt: run.computedAt,
      createdAt: run.createdAt,
      supersededByRunId: run.supersededByRunId,
      approvals,
      activeApproval:
        approvals.find(
          (approval) => approval.decision === 'APPROVED' && approval.invalidatedAt === null,
        ) ?? null,
    };
  }
}

export function toApprovalView(record: CalculationApprovalRecord): CalculationApprovalView {
  return {
    ...record,
    label:
      record.approvalKind === 'STATUTORY_APPROVAL'
        ? 'Statutory approval'
        : 'Engineering acknowledgement - not a statutory CA approval',
  };
}

export function isConfirmedSnapshotPayload(payload: unknown): boolean {
  const value = payload as SnapshotPayload;
  return value?.completeness?.status === 'COMPLETE' && value.completeness.override?.used !== true;
}

/** Maps a frozen snapshot to the engine contract without inventing any fact. */
export function buildTaxCaseInput(
  record: TaxCaseRecord,
  period: TaxPeriodRecord,
  payload: SnapshotPayload,
): TaxCaseInput {
  if (payload?.schemaVersion !== SNAPSHOT_SCHEMA) {
    bad('/schemaVersion', `snapshot schemaVersion must be ${SNAPSHOT_SCHEMA}`);
  }
  if (payload.caseId !== record.id) bad('/caseId', 'snapshot belongs to another tax case');
  if (payload.periodCode !== record.periodCode) {
    bad('/periodCode', 'snapshot period does not match the tax case');
  }
  if (payload.framework !== record.framework) {
    bad('/framework', 'snapshot framework does not match the tax case');
  }
  if (!Array.isArray(payload.confirmedFacts))
    bad('/confirmedFacts', 'confirmedFacts must be an array');
  if (!Array.isArray(payload.incomeItems)) bad('/incomeItems', 'incomeItems must be an array');
  if (!Array.isArray(payload.deductionClaims)) {
    bad('/deductionClaims', 'deductionClaims must be an array');
  }
  if (!Array.isArray(payload.taxCredits)) bad('/taxCredits', 'taxCredits must be an array');
  if (!Array.isArray(payload.taxElections)) bad('/taxElections', 'taxElections must be an array');

  const caseInput: TaxCaseInput = {
    case: {
      id: record.id,
      firmId: record.firmId,
      clientId: record.clientId,
      taxPeriod: {
        id: period.id,
        framework: period.framework,
        periodKind: period.framework === 'ACT_1961' ? 'FINANCIAL_YEAR' : 'TAX_YEAR',
        periodCode: period.periodCode,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        ...(period.assessmentYearLabel ? { assessmentYearLabel: period.assessmentYearLabel } : {}),
        ...(period.taxYearLabel ? { taxYearLabel: period.taxYearLabel } : {}),
      },
      purpose: record.purpose,
      status: record.status,
      version: record.version,
      ...(record.selectedRegimeCode ? { selectedRegimeCode: record.selectedRegimeCode } : {}),
    },
    facts: (payload.confirmedFacts as Array<Record<string, unknown>>).map((fact) =>
      toFact(fact, record.id),
    ),
    incomeItems: (payload.incomeItems as Array<Record<string, unknown>>).map(toIncomeItem),
    // Snapshots taken before capital transactions were frozen hold none; they are also reported
    // as not current, so a computation from one is never mistaken for the case's present state.
    capitalTransactions: Array.isArray(payload.capitalTransactions)
      ? (payload.capitalTransactions as Array<Record<string, unknown>>).map(toCapitalTransaction)
      : [],
    deductions: (payload.deductionClaims as Array<Record<string, unknown>>).map(toDeduction),
    credits: (payload.taxCredits as Array<Record<string, unknown>>).map(toCredit),
    // Recorded loss balances reach the engine so it can block; an empty list is
    // passed only when the snapshot genuinely holds none.
    losses: Array.isArray(payload.lossBalances)
      ? (payload.lossBalances as Array<Record<string, unknown>>).map(toLoss)
      : [],
    elections: (payload.taxElections as Array<Record<string, unknown>>).map(toElection),
    accountingSnapshotRefs: [],
    ...booksFromPayload(payload.bookStatements),
  };

  return caseInput;
}

const TRANSACTION_TYPES: ReadonlyArray<CapitalTransaction['transactionType']> = [
  'ACQUISITION',
  'TRANSFER',
  'CORPORATE_ACTION',
  'OTHER',
];

function toCapitalTransaction(raw: Record<string, unknown>): CapitalTransaction {
  const id = text(raw['id'], 'capitalTransaction.id');
  const transactionType = TRANSACTION_TYPES.find((type) => type === raw['transactionType']);
  if (!transactionType) {
    bad(`/capitalTransactions/${id}/transactionType`, 'transactionType is not recognised');
  }
  const optionalText = (key: string): string | undefined =>
    typeof raw[key] === 'string' && raw[key] !== '' ? (raw[key] as string) : undefined;
  const acquisitionDate = optionalText('acquisitionDate');
  const transferDate = optionalText('transferDate');
  const quantity = optionalText('quantity');
  const grossConsideration = optionalText('grossConsideration');
  const acquisitionCost = optionalText('acquisitionCost');
  const assetIdentifier = optionalText('assetIdentifier');
  return {
    id,
    assetClass: text(raw['assetClass'], 'capitalTransaction.assetClass'),
    ...(assetIdentifier ? { assetIdentifier } : {}),
    transactionType,
    ...(acquisitionDate ? { acquisitionDate } : {}),
    ...(transferDate ? { transferDate } : {}),
    ...(quantity ? { quantity } : {}),
    ...(grossConsideration ? { grossConsideration } : {}),
    transferExpenses: text(raw['transferExpenses'], 'capitalTransaction.transferExpenses'),
    ...(acquisitionCost ? { acquisitionCost } : {}),
    improvementCost: text(raw['improvementCost'], 'capitalTransaction.improvementCost'),
    sttAmount: text(raw['sttAmount'], 'capitalTransaction.sttAmount'),
    details: objectOf(raw['details']),
  };
}

function toLoss(raw: Record<string, unknown>): LossBalance {
  return {
    id: text(raw['id'], 'loss.id'),
    lossHeadCode: text(raw['lossHeadCode'], 'loss.lossHeadCode'),
    lossTypeCode: text(raw['lossTypeCode'], 'loss.lossTypeCode'),
    originPeriodCode: typeof raw['originPeriodCode'] === 'string' ? raw['originPeriodCode'] : '',
    openingAmount: text(raw['openingAmount'], 'loss.openingAmount'),
    utilisedAmount: text(raw['utilisedAmount'], 'loss.utilisedAmount'),
    closingAmount: text(raw['closingAmount'], 'loss.closingAmount'),
    verified: raw['verifiedStatus'] === 'VERIFIED',
    ...(typeof raw['priorReturnFilingDate'] === 'string'
      ? { priorReturnFilingDate: raw['priorReturnFilingDate'] }
      : {}),
  };
}

function toFact(raw: Record<string, unknown>, caseId: UUID): TaxFact {
  return {
    id: text(raw['id'], 'fact.id'),
    caseId,
    factCode: text(raw['factCode'], 'fact.factCode'),
    value: raw['value'],
    status: 'CONFIRMED',
    provenance: {
      ...(raw['sourceDocumentId'] ? { sourceDocumentId: String(raw['sourceDocumentId']) } : {}),
      ...(raw['sourceReference'] ? { note: String(raw['sourceReference']) } : {}),
      ...(raw['confirmedAt'] ? { confirmedAt: String(raw['confirmedAt']) } : {}),
    },
    version: 1,
  };
}

function toIncomeItem(raw: Record<string, unknown>): IncomeItem {
  return {
    id: text(raw['id'], 'income.id'),
    headCode: text(raw['headCode'], 'income.headCode') as IncomeItem['headCode'],
    ...(raw['subheadCode'] ? { subheadCode: String(raw['subheadCode']) } : {}),
    ...(raw['sourceName'] ? { sourceName: String(raw['sourceName']) } : {}),
    grossAmount: text(raw['grossAmount'], 'income.grossAmount'),
    exemptAmount: text(raw['exemptAmount'], 'income.exemptAmount'),
    ...(raw['taxableAmount'] ? { taxableAmount: String(raw['taxableAmount']) } : {}),
    currencyCode: 'INR',
    details: objectOf(raw['details']),
  };
}

function toDeduction(raw: Record<string, unknown>): DeductionClaim {
  return {
    id: text(raw['id'], 'deduction.id'),
    provisionCode: text(raw['provisionCode'], 'deduction.provisionCode'),
    claimedAmount: text(raw['claimedAmount'], 'deduction.claimedAmount'),
    ...(raw['eligibleAmount'] ? { eligibleAmount: String(raw['eligibleAmount']) } : {}),
    ...(raw['approvedAmount'] ? { approvedAmount: String(raw['approvedAmount']) } : {}),
    evidenceStatus: text(
      raw['evidenceStatus'],
      'deduction.evidenceStatus',
    ) as DeductionClaim['evidenceStatus'],
    // Snapshots frozen before details were included hold none; the engine then sees an empty object.
    details: objectOf(raw['details']),
  };
}

function toCredit(raw: Record<string, unknown>): TaxCredit {
  return {
    id: text(raw['id'], 'credit.id'),
    creditType: text(raw['creditType'], 'credit.creditType') as TaxCredit['creditType'],
    amountClaimed: text(raw['amountClaimed'], 'credit.amountClaimed'),
    ...(typeof raw['deductorOrBank'] === 'string' && raw['deductorOrBank'] !== ''
      ? { deductorOrBank: raw['deductorOrBank'] }
      : {}),
    ...(raw['amountMatched'] ? { amountMatched: String(raw['amountMatched']) } : {}),
    ...(raw['paymentDate'] ? { paymentDate: String(raw['paymentDate']) } : {}),
    ...(raw['challanOrReference'] ? { reference: String(raw['challanOrReference']) } : {}),
    details: objectOf(raw['details']),
  };
}

function toElection(raw: Record<string, unknown>): TaxElection {
  return {
    id: text(raw['id'], 'election.id'),
    electionCode: text(raw['electionCode'], 'election.electionCode'),
    selectedValue: raw['selectedValue'] ?? null,
    ...(raw['effectiveFrom'] ? { effectiveFrom: String(raw['effectiveFrom']) } : {}),
    ...(raw['effectiveTo'] ? { effectiveTo: String(raw['effectiveTo']) } : {}),
    ...(raw['evidenceDocumentId'] ? { evidenceDocumentId: String(raw['evidenceDocumentId']) } : {}),
  };
}

function text(value: unknown, field: string): string {
  if (typeof value === 'string' && value.length > 0) return value;
  bad(`/${field}`, `${field} must be non-empty text`);
}

function objectOf(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    bad('/details', 'details must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function bad(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

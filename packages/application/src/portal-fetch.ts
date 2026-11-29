import type { LawFramework, UUID } from '@taxsuite/domain';
import type { AuditLog } from './audit-log';
import { ServiceError, type ActorContext } from './errors';

export const PORTAL_ARTIFACT_KINDS = [
  'PREFILL_JSON',
  'AIS_JSON',
  'AIS_PDF',
  'TIS_PDF',
  'FORM_26AS_TXT',
  'FORM_26AS_PDF',
] as const;
export type PortalArtifactKind = (typeof PORTAL_ARTIFACT_KINDS)[number];

export const PORTAL_RUN_STATES = [
  'DRAFT',
  'AUTH_REQUIRED',
  'RUNNING',
  'NEEDS_USER_ACTION',
  'GENERATING',
  'COMPLETED',
  'COMPLETED_WITH_ERRORS',
  'CANCELLED',
  'FAILED',
] as const;
export type PortalRunState = (typeof PORTAL_RUN_STATES)[number];

export const PORTAL_FETCH_STATUSES = [
  'PENDING',
  'AUTH_REQUIRED',
  'PORTAL_REQUESTED',
  'GENERATING',
  'DOWNLOADING',
  'NEEDS_USER_ACTION',
  'DOWNLOADED',
  'ALREADY_PRESENT',
  'NO_DATA',
  'RETRYABLE_FAILURE',
  'FAILED',
  'CANCELLED',
] as const;
export type PortalFetchStatus = (typeof PORTAL_FETCH_STATUSES)[number];

export const PORTAL_INGESTION_STATUSES = [
  'NOT_READY',
  'VALIDATING',
  'REGISTERING',
  'QUEUED',
  'REVIEW_REQUIRED',
  'STORED_UNREAD',
  'COMPLETED',
  'REJECTED_IDENTITY',
  'EXTRACTION_FAILED',
  'SCAN_FAILED',
  'ALREADY_PRESENT',
] as const;
export type PortalIngestionStatus = (typeof PORTAL_INGESTION_STATUSES)[number];

export type PortalAuthenticationMode = 'TAXPAYER' | 'ERI_PORTAL';

export interface PortalFetchArtifactRecord {
  id: UUID;
  runId: UUID;
  kind: PortalArtifactKind;
  fetchStatus: PortalFetchStatus;
  ingestionStatus: PortalIngestionStatus;
  portalReferenceId: string | null;
  originalDocumentId: UUID | null;
  derivativeDocumentId: UUID | null;
  originalSha256: string | null;
  userActionCode: string | null;
  errorCode: string | null;
  attemptCount: number;
  retrievedAt: string | null;
  version: number;
}

export interface PortalFetchRunRecord {
  id: UUID;
  caseId: UUID;
  clientId: UUID;
  authenticationMode: PortalAuthenticationMode;
  periodCode: string;
  assessmentYear: string;
  financialYear: string;
  state: PortalRunState;
  authorisationReference: string;
  requestedBy: UUID;
  version: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  artifacts: PortalFetchArtifactRecord[];
}

export interface PortalFetchCaseContext {
  id: UUID;
  clientId: UUID;
  framework: LawFramework;
  status: string;
  periodCode: string;
  periodStart: string;
  periodEnd: string;
  assessmentYearLabel: string | null;
}

export interface PortalArtifactPatch {
  fetchStatus?: PortalFetchStatus;
  ingestionStatus?: PortalIngestionStatus;
  portalReferenceId?: string | null;
  originalDocumentId?: UUID | null;
  derivativeDocumentId?: UUID | null;
  originalSha256?: string | null;
  userActionCode?: string | null;
  errorCode?: string | null;
  attemptCount?: number;
  retrievedAt?: string | null;
}

export interface PortalFetchRepository {
  findCase(firmId: UUID, caseId: UUID): Promise<PortalFetchCaseContext | null>;
  createRun(input: {
    firmId: UUID;
    caseId: UUID;
    clientId: UUID;
    authenticationMode: PortalAuthenticationMode;
    periodCode: string;
    assessmentYear: string;
    financialYear: string;
    authorisationReference: string;
    idempotencyKey: string;
    requestedBy: UUID;
    artifactKinds: readonly PortalArtifactKind[];
  }): Promise<PortalFetchRunRecord>;
  findRunByIdempotencyKey(firmId: UUID, key: string): Promise<PortalFetchRunRecord | null>;
  findRun(firmId: UUID, runId: UUID): Promise<PortalFetchRunRecord | null>;
  listRuns(firmId: UUID, caseId: UUID): Promise<PortalFetchRunRecord[]>;
  findArtifact(firmId: UUID, artifactId: UUID): Promise<PortalFetchRunRecord | null>;
  updateRun(
    firmId: UUID,
    runId: UUID,
    patch: {
      state?: PortalRunState;
      startedAt?: string | null;
      completedAt?: string | null;
    },
  ): Promise<PortalFetchRunRecord | null>;
  updateArtifact(
    firmId: UUID,
    artifactId: UUID,
    patch: PortalArtifactPatch,
  ): Promise<PortalFetchRunRecord | null>;
}

export interface PortalFetchCreateInput {
  authenticationMode: PortalAuthenticationMode;
  artifactKinds: readonly PortalArtifactKind[];
  authorisationReference: string;
}

const LOCKED_CASE_STATUSES = new Set([
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'CANCELLED',
]);
const ACTIVE_FETCH_STATUSES = new Set<PortalFetchStatus>([
  'PENDING',
  'AUTH_REQUIRED',
  'PORTAL_REQUESTED',
  'GENERATING',
  'DOWNLOADING',
  'NEEDS_USER_ACTION',
  'RETRYABLE_FAILURE',
]);
const SUCCESS_INGESTION_STATUSES = new Set<PortalIngestionStatus>([
  'REVIEW_REQUIRED',
  'STORED_UNREAD',
  'COMPLETED',
  'ALREADY_PRESENT',
]);

function periodValue(value: string, prefix: string): string {
  const normalised = value.trim().replace(new RegExp(`^${prefix}\\s*`, 'i'), '');
  if (!/^\d{4}-\d{2}$/.test(normalised)) {
    throw new ServiceError('CONFLICT', `Case ${prefix} period is not supported for portal fetch`);
  }
  return normalised;
}

function aggregateState(run: PortalFetchRunRecord): PortalRunState {
  const artifacts = run.artifacts;
  if (artifacts.length > 0 && artifacts.every((item) => item.fetchStatus === 'CANCELLED')) {
    return 'CANCELLED';
  }
  if (
    artifacts.some(
      (item) => item.fetchStatus === 'NEEDS_USER_ACTION' || item.fetchStatus === 'AUTH_REQUIRED',
    )
  ) {
    return 'NEEDS_USER_ACTION';
  }
  if (artifacts.some((item) => item.fetchStatus === 'GENERATING')) return 'GENERATING';
  if (artifacts.some((item) => ACTIVE_FETCH_STATUSES.has(item.fetchStatus))) return 'RUNNING';
  const failed = artifacts.some(
    (item) =>
      item.fetchStatus === 'FAILED' ||
      item.fetchStatus === 'CANCELLED' ||
      item.ingestionStatus === 'REJECTED_IDENTITY' ||
      item.ingestionStatus === 'EXTRACTION_FAILED' ||
      item.ingestionStatus === 'SCAN_FAILED',
  );
  return failed ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
}

function terminalIngestion(item: PortalFetchArtifactRecord): boolean {
  return (
    item.fetchStatus === 'NO_DATA' ||
    item.fetchStatus === 'ALREADY_PRESENT' ||
    SUCCESS_INGESTION_STATUSES.has(item.ingestionStatus) ||
    item.ingestionStatus === 'REJECTED_IDENTITY' ||
    item.ingestionStatus === 'EXTRACTION_FAILED' ||
    item.ingestionStatus === 'SCAN_FAILED'
  );
}

export class PortalFetchService {
  constructor(
    private readonly repository: PortalFetchRepository,
    private readonly audit: AuditLog,
  ) {}

  async create(
    actor: ActorContext,
    caseId: UUID,
    input: PortalFetchCreateInput,
    idempotencyKey: string,
  ): Promise<PortalFetchRunRecord> {
    const existing = await this.repository.findRunByIdempotencyKey(actor.firmId, idempotencyKey);
    if (existing) return existing;
    const taxCase = await this.repository.findCase(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (LOCKED_CASE_STATUSES.has(taxCase.status)) {
      throw new ServiceError(
        'CONFLICT',
        `Case ${caseId} is ${taxCase.status} and cannot fetch documents`,
      );
    }
    if (taxCase.framework !== 'ACT_1961') {
      throw new ServiceError(
        'CONFLICT',
        'Portal fetch currently supports AY cases under Act 1961 only',
      );
    }
    if (input.authenticationMode === 'ERI_PORTAL') {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'ERI portal acquisition is not enabled yet; use taxpayer/representative mode',
      );
    }
    const artifactKinds = [...new Set(input.artifactKinds)];
    if (artifactKinds.length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'Select at least one official-data artifact');
    }
    if (artifactKinds.some((kind) => !PORTAL_ARTIFACT_KINDS.includes(kind))) {
      throw new ServiceError('VALIDATION_FAILED', 'A requested artifact is not supported');
    }
    if (input.authorisationReference.trim().length < 3) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'An authorisation or firm consent reference is required',
      );
    }
    const financialYear = `${taxCase.periodStart.slice(0, 4)}-${taxCase.periodEnd.slice(2, 4)}`;
    if (!/^\d{4}-\d{2}$/.test(financialYear)) {
      throw new ServiceError(
        'CONFLICT',
        'Case financial-year dates are not supported for portal fetch',
      );
    }
    if (!taxCase.assessmentYearLabel) {
      throw new ServiceError('CONFLICT', 'Case has no assessment-year label for portal fetch');
    }
    const assessmentYear = periodValue(taxCase.assessmentYearLabel, 'AY');
    const run = await this.repository.createRun({
      firmId: actor.firmId,
      caseId,
      clientId: taxCase.clientId,
      authenticationMode: input.authenticationMode,
      periodCode: taxCase.periodCode,
      assessmentYear,
      financialYear,
      authorisationReference: input.authorisationReference.trim(),
      idempotencyKey,
      requestedBy: actor.userId,
      artifactKinds,
    });
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType: 'PORTAL_FETCH_RUN',
      entityId: run.id,
      actionCode: 'PORTAL_FETCH_RUN_CREATED',
      after: { artifactKinds, authenticationMode: input.authenticationMode },
      correlationId: actor.correlationId,
    });
    return run;
  }

  async get(actor: ActorContext, runId: UUID): Promise<PortalFetchRunRecord> {
    const run = await this.repository.findRun(actor.firmId, runId);
    if (!run) throw new ServiceError('NOT_FOUND', 'Portal fetch run not found in this firm');
    return run;
  }

  async list(actor: ActorContext, caseId: UUID): Promise<PortalFetchRunRecord[]> {
    const taxCase = await this.repository.findCase(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    return this.repository.listRuns(actor.firmId, caseId);
  }

  async launch(actor: ActorContext, runId: UUID): Promise<PortalFetchRunRecord> {
    const run = await this.get(actor, runId);
    if (run.state !== 'DRAFT') {
      throw new ServiceError('CONFLICT', `Portal fetch run is ${run.state} and cannot be launched`);
    }
    return this.transitionRun(actor, runId, 'AUTH_REQUIRED');
  }

  async transitionRun(
    actor: ActorContext,
    runId: UUID,
    state: PortalRunState,
  ): Promise<PortalFetchRunRecord> {
    const current = await this.get(actor, runId);
    const startedAt = state === 'DRAFT' ? null : (current.startedAt ?? new Date().toISOString());
    const completedAt = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED', 'FAILED'].includes(
      state,
    )
      ? new Date().toISOString()
      : null;
    const updated = await this.repository.updateRun(actor.firmId, runId, {
      state,
      startedAt,
      completedAt,
    });
    if (!updated) throw new ServiceError('NOT_FOUND', 'Portal fetch run not found in this firm');
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: current.caseId,
      entityType: 'PORTAL_FETCH_RUN',
      entityId: runId,
      actionCode: 'PORTAL_FETCH_RUN_STATE_CHANGED',
      before: { state: current.state },
      after: { state },
      correlationId: actor.correlationId,
    });
    return updated;
  }

  async transitionArtifact(
    actor: ActorContext,
    artifactId: UUID,
    patch: PortalArtifactPatch,
  ): Promise<PortalFetchRunRecord> {
    const current = await this.getArtifact(actor, artifactId);
    const artifact = current.artifacts.find((item) => item.id === artifactId);
    if (!artifact) throw new ServiceError('NOT_FOUND', 'Portal fetch artifact not found');
    const updated = await this.repository.updateArtifact(actor.firmId, artifactId, patch);
    if (!updated) throw new ServiceError('NOT_FOUND', 'Portal fetch artifact not found');
    const changed = updated.artifacts.find((item) => item.id === artifactId);
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: current.caseId,
      entityType: 'PORTAL_FETCH_ARTIFACT',
      entityId: artifactId,
      actionCode: 'PORTAL_FETCH_ARTIFACT_CHANGED',
      before: { fetchStatus: artifact.fetchStatus, ingestionStatus: artifact.ingestionStatus },
      after: {
        fetchStatus: changed?.fetchStatus,
        ingestionStatus: changed?.ingestionStatus,
        errorCode: changed?.errorCode,
      },
      correlationId: actor.correlationId,
    });
    if (
      updated.state !== 'DRAFT' &&
      updated.state !== 'CANCELLED' &&
      terminalIngestion(changed ?? artifact)
    ) {
      const aggregate = aggregateState(updated);
      if (aggregate !== updated.state) {
        return this.transitionRun(actor, updated.id, aggregate);
      }
    }
    return updated;
  }

  async getArtifact(actor: ActorContext, artifactId: UUID): Promise<PortalFetchRunRecord> {
    const run = await this.repository.findArtifact(actor.firmId, artifactId);
    if (!run) throw new ServiceError('NOT_FOUND', 'Portal fetch artifact not found in this firm');
    return run;
  }

  async retryArtifact(actor: ActorContext, artifactId: UUID): Promise<PortalFetchRunRecord> {
    const run = await this.getArtifact(actor, artifactId);
    const artifact = run.artifacts.find((item) => item.id === artifactId);
    if (!artifact) throw new ServiceError('NOT_FOUND', 'Portal fetch artifact not found');
    if (!['FAILED', 'RETRYABLE_FAILURE', 'GENERATING'].includes(artifact.fetchStatus)) {
      throw new ServiceError(
        'CONFLICT',
        `Artifact is ${artifact.fetchStatus} and cannot be retried`,
      );
    }
    if (run.state === 'DRAFT') await this.transitionRun(actor, run.id, 'AUTH_REQUIRED');
    return this.transitionArtifact(actor, artifactId, {
      fetchStatus: 'PENDING',
      ingestionStatus: 'NOT_READY',
      errorCode: null,
      userActionCode: null,
    });
  }

  async cancel(actor: ActorContext, runId: UUID): Promise<PortalFetchRunRecord> {
    const run = await this.get(actor, runId);
    if (['COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED', 'FAILED'].includes(run.state)) {
      throw new ServiceError('CONFLICT', `Portal fetch run is already ${run.state}`);
    }
    for (const artifact of run.artifacts) {
      if (ACTIVE_FETCH_STATUSES.has(artifact.fetchStatus)) {
        await this.repository.updateArtifact(actor.firmId, artifact.id, {
          fetchStatus: 'CANCELLED',
        });
      }
    }
    return this.transitionRun(actor, runId, 'CANCELLED');
  }
}

import { createHash } from 'node:crypto';
import type { UUID } from '@taxsuite/domain';
import type { AuditLog } from '../audit-log';
import { ServiceError } from '../errors';
import type {
  CaDecisionCreateInput,
  CaDecisionRecord,
  CaDecisionStatus,
  ControlPlaneActor,
  ControlPlaneReadiness,
  ControlPlaneRepository,
  GoldenCaseCreateInput,
  GoldenCaseRecord,
  RecoveryControlDefault,
  RecoveryControlRecord,
  RecoveryControlStatus,
  SourceArtifactCreateInput,
  SourceArtifactRecord,
} from './types';

export const RECOVERY_CONTROL_DEFAULTS: RecoveryControlDefault[] = [
  {
    controlKey: 'OFF_MACHINE_REPOSITORY',
    title: 'Off-machine repository recovery',
    description:
      'Owner-approved private remote or immutable off-machine repository copy has been restore-tested.',
  },
  {
    controlKey: 'DATABASE_BACKUP_RESTORE',
    title: 'Database backup and restore drill',
    description:
      'Encrypted PostgreSQL backup exists and a recent backup was restored into an isolated environment.',
  },
  {
    controlKey: 'OBJECT_DOCUMENT_RECOVERY',
    title: 'Object and document recovery',
    description: 'Source documents and evidence objects restore with matching SHA-256 values.',
  },
  {
    controlKey: 'KEY_AND_SECRET_RECOVERY',
    title: 'Key and secret recovery',
    description:
      'Encryption-key inventory, rotation, escrow/export and recovery procedures have been tested.',
  },
  {
    controlKey: 'AUDIT_EVIDENCE_PRESERVATION',
    title: 'Audit and evidence preservation',
    description:
      'Audit events, snapshots, packages and legal-source archives survive backup and restore.',
  },
  {
    controlKey: 'RUNBOOK_RTO_RPO',
    title: 'Recovery runbook and objectives',
    description: 'Incident runbook, approved RTO/RPO and a dated restore-drill report exist.',
  },
  {
    controlKey: 'NODE22_PDF_TIMEOUT',
    title: 'Node 22 PDF investigation',
    description:
      'The headed PDF scenario was re-run on Node 22 with the existing timeout and the result recorded.',
  },
];

function hasAnyRole(actor: ControlPlaneActor, roles: readonly string[]): boolean {
  return actor.roles.some((role) => roles.includes(role));
}

function requireRole(actor: ControlPlaneActor, roles: readonly string[], action: string): void {
  if (!hasAnyRole(actor, roles)) {
    throw new ServiceError(
      'FORBIDDEN',
      `Role(s) ${actor.roles.join(', ') || '(none)'} cannot ${action}`,
    );
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const body = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',');
    return `{${body}}`;
  }
  return JSON.stringify(value ?? null);
}

export function goldenPayloadHash(input: {
  fixtureId: string;
  caseLabel: string;
  framework: string;
  periodCode: string;
  formCode: string;
  authorizationReference: string;
  anonymisationAttestation: string;
  sourceLineage: string;
  expectedValues: Record<string, unknown>;
}): string {
  return createHash('sha256').update(canonicalJson(input)).digest('hex');
}

function assertFound<T>(value: T | null, subject: string): T {
  if (value === null) throw new ServiceError('NOT_FOUND', `${subject} was not found`);
  return value;
}

/** Stage 0B evidence and release-control workflow; no tax computation lives here. */
export class ControlPlaneService {
  constructor(
    private readonly repository: ControlPlaneRepository,
    private readonly audit?: AuditLog,
  ) {}

  async listSources(actor: ControlPlaneActor): Promise<{ items: SourceArtifactRecord[] }> {
    return { items: await this.repository.listSources(actor.firmId) };
  }

  async createSource(
    actor: ControlPlaneActor,
    input: SourceArtifactCreateInput,
  ): Promise<SourceArtifactRecord> {
    requireRole(actor, ['ADMIN', 'PARTNER'], 'record source evidence');
    const source = await this.repository.createSource(actor.firmId, actor.userId, input);
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'SOURCE_ARTIFACT',
      entityId: source.id,
      actionCode: 'SOURCE_ARTIFACT_RECORDED',
      after: {
        sourceKey: source.sourceKey,
        status: source.status,
        sha256: source.sha256,
        version: source.version,
      },
    });
    return source;
  }

  async transitionSource(
    actor: ControlPlaneActor,
    sourceId: UUID,
    version: number,
    action: 'ARCHIVE' | 'CONFIRM_IDENTITY' | 'CONFIRM_CA',
  ): Promise<SourceArtifactRecord> {
    const actionText =
      action === 'ARCHIVE'
        ? 'archive source evidence'
        : action === 'CONFIRM_IDENTITY'
          ? 'confirm source identity'
          : 'confirm source for CA use';
    requireRole(
      actor,
      action === 'CONFIRM_CA' ? ['REVIEWER', 'PARTNER'] : ['ADMIN', 'PARTNER'],
      actionText,
    );
    const source = await this.repository.transitionSource(
      actor.firmId,
      actor.userId,
      sourceId,
      version,
      action,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'SOURCE_ARTIFACT',
      entityId: source.id,
      actionCode: `SOURCE_ARTIFACT_${action}`,
      after: { sourceKey: source.sourceKey, status: source.status, version: source.version },
    });
    return source;
  }

  async listDecisions(actor: ControlPlaneActor): Promise<{ items: CaDecisionRecord[] }> {
    return { items: await this.repository.listDecisions(actor.firmId) };
  }

  async createDecision(
    actor: ControlPlaneActor,
    input: CaDecisionCreateInput,
  ): Promise<CaDecisionRecord> {
    requireRole(
      actor,
      ['ADMIN', 'PARTNER', 'TAX_PREPARER', 'REVIEWER'],
      'create a CA decision request',
    );
    const decision = await this.repository.createDecision(actor.firmId, actor.userId, input);
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'CA_DECISION',
      entityId: decision.id,
      actionCode: 'CA_DECISION_CREATED',
      after: {
        decisionCode: decision.decisionCode,
        status: decision.status,
        version: decision.version,
      },
    });
    return decision;
  }

  async decideDecision(
    actor: ControlPlaneActor,
    decisionId: UUID,
    version: number,
    status: Exclude<CaDecisionStatus, 'OPEN'>,
    rationale: string,
  ): Promise<CaDecisionRecord> {
    requireRole(actor, ['REVIEWER', 'PARTNER'], 'decide a CA review question');
    const before = assertFound(
      await this.repository.findDecision(actor.firmId, decisionId),
      'CA decision',
    );
    if ((status === 'ANSWERED' || status === 'DISPUTED') && before.createdBy === actor.userId) {
      throw new ServiceError('FORBIDDEN', 'The requester cannot decide their own CA question');
    }
    if (status === 'ANSWERED' && rationale.trim().length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'An answered CA decision requires a rationale', [
        { path: '/rationale', code: 'REQUIRED', message: 'Record the CA rationale' },
      ]);
    }
    const decision = await this.repository.decideDecision(
      actor.firmId,
      decisionId,
      version,
      status,
      rationale,
      actor.userId,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'CA_DECISION',
      entityId: decision.id,
      actionCode: 'CA_DECISION_RECORDED',
      before: { status: before.status, version: before.version },
      after: {
        decisionCode: decision.decisionCode,
        status: decision.status,
        decidedBy: decision.decidedBy,
        version: decision.version,
      },
      reason: rationale,
    });
    return decision;
  }

  async listGoldenCases(actor: ControlPlaneActor): Promise<{ items: GoldenCaseRecord[] }> {
    return { items: await this.repository.listGoldenCases(actor.firmId) };
  }

  async createGoldenCase(
    actor: ControlPlaneActor,
    input: GoldenCaseCreateInput,
  ): Promise<GoldenCaseRecord> {
    requireRole(actor, ['ADMIN', 'PARTNER', 'TAX_PREPARER'], 'create a golden-case intake');
    const expectedValues = input.expectedValues ?? {};
    const payloadHash = goldenPayloadHash({
      fixtureId: input.fixtureId,
      caseLabel: input.caseLabel,
      framework: input.framework,
      periodCode: input.periodCode,
      formCode: input.formCode,
      authorizationReference: input.authorizationReference,
      anonymisationAttestation: input.anonymisationAttestation,
      sourceLineage: input.sourceLineage ?? '',
      expectedValues,
    });
    const intake = await this.repository.createGoldenCase(
      actor.firmId,
      actor.userId,
      { ...input, expectedValues },
      payloadHash,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'GOLDEN_CASE_INTAKE',
      entityId: intake.id,
      actionCode: 'GOLDEN_CASE_INTAKE_CREATED',
      after: {
        fixtureId: intake.fixtureId,
        status: intake.status,
        payloadHash: intake.payloadHash,
        version: intake.version,
      },
    });
    return intake;
  }

  async recordGoldenExpectedValues(
    actor: ControlPlaneActor,
    intakeId: UUID,
    version: number,
    expectedValues: Record<string, unknown>,
  ): Promise<GoldenCaseRecord> {
    requireRole(actor, ['ADMIN', 'PARTNER', 'TAX_PREPARER'], 'record independent expected results');
    const before = assertFound(
      await this.repository.findGoldenCase(actor.firmId, intakeId),
      'Golden case intake',
    );
    if (before.status !== 'ANONYMISED' && before.status !== 'INTAKE') {
      throw new ServiceError('CONFLICT', `Golden case intake is ${before.status}`, [
        {
          path: '/status',
          code: 'INVALID_STATE',
          message: 'Expected results can be recorded only during intake/anonymised review',
        },
      ]);
    }
    const payloadHash = goldenPayloadHash({
      fixtureId: before.fixtureId,
      caseLabel: before.caseLabel,
      framework: before.framework,
      periodCode: before.periodCode,
      formCode: before.formCode,
      authorizationReference: before.authorizationReference,
      anonymisationAttestation: before.anonymisationAttestation,
      sourceLineage: before.sourceLineage,
      expectedValues,
    });
    const intake = await this.repository.recordGoldenExpectedValues(
      actor.firmId,
      intakeId,
      version,
      expectedValues,
      payloadHash,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'GOLDEN_CASE_INTAKE',
      entityId: intake.id,
      actionCode: 'GOLDEN_CASE_EXPECTED_RESULTS_RECORDED',
      before: { status: before.status, version: before.version },
      after: {
        fixtureId: intake.fixtureId,
        status: intake.status,
        payloadHash: intake.payloadHash,
      },
    });
    return intake;
  }

  async decideGoldenCase(
    actor: ControlPlaneActor,
    intakeId: UUID,
    version: number,
    status: 'CA_APPROVED' | 'REJECTED',
    note: string,
  ): Promise<GoldenCaseRecord> {
    requireRole(actor, ['REVIEWER', 'PARTNER'], 'approve or reject a golden case');
    const before = assertFound(
      await this.repository.findGoldenCase(actor.firmId, intakeId),
      'Golden case intake',
    );
    if (before.submittedBy === actor.userId) {
      throw new ServiceError('FORBIDDEN', 'The submitter cannot approve their own golden case');
    }
    if (status === 'CA_APPROVED' && before.status !== 'EXPECTED_RECORDED') {
      throw new ServiceError('CONFLICT', `Golden case intake is ${before.status}`, [
        {
          path: '/status',
          code: 'INVALID_STATE',
          message: 'Independent expected results must be recorded before CA approval',
        },
      ]);
    }
    const intake = await this.repository.decideGoldenCase(
      actor.firmId,
      intakeId,
      version,
      status,
      note,
      actor.userId,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'GOLDEN_CASE_INTAKE',
      entityId: intake.id,
      actionCode: status === 'CA_APPROVED' ? 'GOLDEN_CASE_CA_APPROVED' : 'GOLDEN_CASE_REJECTED',
      before: { status: before.status, version: before.version },
      after: {
        fixtureId: intake.fixtureId,
        status: intake.status,
        caCheckedBy: intake.caCheckedBy,
        payloadHash: intake.payloadHash,
      },
      reason: note,
    });
    return intake;
  }

  async listRecoveryControls(
    actor: ControlPlaneActor,
  ): Promise<{ items: RecoveryControlRecord[] }> {
    await this.repository.ensureRecoveryControls(
      actor.firmId,
      actor.userId,
      RECOVERY_CONTROL_DEFAULTS,
    );
    return { items: await this.repository.listRecoveryControls(actor.firmId) };
  }

  async updateRecoveryControl(
    actor: ControlPlaneActor,
    controlId: UUID,
    version: number,
    status: RecoveryControlStatus,
    evidenceReference: string,
  ): Promise<RecoveryControlRecord> {
    requireRole(actor, ['ADMIN', 'PARTNER'], 'update a recovery control');
    if (status === 'PASSED' && evidenceReference.trim().length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'A passed recovery control requires evidence', [
        {
          path: '/evidenceReference',
          code: 'REQUIRED',
          message: 'Record the restore-drill report, backup id, runbook or investigation evidence',
        },
      ]);
    }
    const control = await this.repository.updateRecoveryControl(
      actor.firmId,
      controlId,
      version,
      status,
      evidenceReference,
      actor.userId,
    );
    await this.audit?.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'RECOVERY_CONTROL',
      entityId: control.id,
      actionCode: 'RECOVERY_CONTROL_UPDATED',
      after: {
        controlKey: control.controlKey,
        requiredStatus: control.requiredStatus,
        evidenceReference: control.evidenceReference,
        testedBy: control.testedBy,
        version: control.version,
      },
    });
    return control;
  }

  async readiness(actor: ControlPlaneActor): Promise<ControlPlaneReadiness> {
    const [sources, decisions, goldenCases, recoveryControls] = await Promise.all([
      this.repository.listSources(actor.firmId),
      this.repository.listDecisions(actor.firmId),
      this.repository.listGoldenCases(actor.firmId),
      this.listRecoveryControls(actor).then((page) => page.items),
    ]);

    const readiness: ControlPlaneReadiness = {
      sources: {
        total: sources.length,
        researchOnly: sources.filter((item) => item.status === 'RESEARCH_RETRIEVED').length,
        archived: sources.filter((item) => item.status === 'ARCHIVED').length,
        identityConfirmed: sources.filter((item) => item.status === 'IDENTITY_CONFIRMED').length,
        caConfirmed: sources.filter((item) => item.status === 'CA_CONFIRMED').length,
      },
      decisions: {
        total: decisions.length,
        open: decisions.filter((item) => item.status === 'OPEN').length,
        answered: decisions.filter((item) => item.status === 'ANSWERED').length,
        disputed: decisions.filter((item) => item.status === 'DISPUTED').length,
      },
      goldenCases: {
        total: goldenCases.length,
        expectedRecorded: goldenCases.filter(
          (item) => item.status === 'EXPECTED_RECORDED' || item.status === 'CA_APPROVED',
        ).length,
        caApproved: goldenCases.filter((item) => item.status === 'CA_APPROVED').length,
      },
      recovery: {
        total: recoveryControls.length,
        notStarted: recoveryControls.filter((item) => item.requiredStatus === 'NOT_STARTED').length,
        inProgress: recoveryControls.filter((item) => item.requiredStatus === 'IN_PROGRESS').length,
        passed: recoveryControls.filter((item) => item.requiredStatus === 'PASSED').length,
        blocked: recoveryControls.filter((item) => item.requiredStatus === 'BLOCKED').length,
      },
      stage0bStatus: 'READY',
      blockers: [],
    };

    if (readiness.sources.researchOnly > 0) {
      readiness.blockers.push(
        `${readiness.sources.researchOnly} source artefact(s) remain research-only`,
      );
    }
    if (readiness.decisions.open > 0 || readiness.decisions.disputed > 0) {
      readiness.blockers.push(
        `${readiness.decisions.open + readiness.decisions.disputed} CA decision(s) remain open or disputed`,
      );
    }
    if (readiness.goldenCases.caApproved < 5) {
      readiness.blockers.push(
        `${5 - readiness.goldenCases.caApproved} additional CA-approved golden case(s) are needed for the initial five-case target`,
      );
    }
    if (readiness.recovery.passed < readiness.recovery.total || readiness.recovery.blocked > 0) {
      readiness.blockers.push('One or more recovery controls are not passed');
    }
    readiness.stage0bStatus = readiness.blockers.length === 0 ? 'READY' : 'BLOCKED';
    return readiness;
  }
}

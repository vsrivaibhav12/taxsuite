import type { ISODate, ISODateTime, UUID } from '@taxsuite/domain';
import type { ActorContext } from '../errors';

export const CONTROL_PLANE_TRACKS = ['ACT_1961', 'ACT_2025', 'BOTH'] as const;
export type ControlPlaneTrack = (typeof CONTROL_PLANE_TRACKS)[number];

export const SOURCE_ARTIFACT_STATUSES = [
  'RESEARCH_RETRIEVED',
  'ARCHIVED',
  'IDENTITY_CONFIRMED',
  'CA_CONFIRMED',
  'SUPERSEDED',
] as const;
export type SourceArtifactStatus = (typeof SOURCE_ARTIFACT_STATUSES)[number];

export const CA_DECISION_STATUSES = ['OPEN', 'ANSWERED', 'DISPUTED', 'SUPERSEDED'] as const;
export type CaDecisionStatus = (typeof CA_DECISION_STATUSES)[number];

export const GOLDEN_CASE_STATUSES = [
  'INTAKE',
  'ANONYMISED',
  'EXPECTED_RECORDED',
  'CA_APPROVED',
  'REJECTED',
] as const;
export type GoldenCaseStatus = (typeof GOLDEN_CASE_STATUSES)[number];

export const RECOVERY_CONTROL_STATUSES = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'PASSED',
  'BLOCKED',
] as const;
export type RecoveryControlStatus = (typeof RECOVERY_CONTROL_STATUSES)[number];

/** Authenticated actor plus server-resolved roles for separation of duties. */
export interface ControlPlaneActor extends ActorContext {
  roles: readonly string[];
}

export interface SourceArtifactRecord {
  id: UUID;
  sourceKey: string;
  title: string;
  track: ControlPlaneTrack;
  instrumentNumber: string | null;
  gazetteId: string | null;
  publicationDate: ISODate | null;
  officialUrl: string;
  localPath: string | null;
  sha256: string;
  byteSize: number;
  retrievalRoute: string;
  retrievedAt: ISODateTime;
  retrievedBy: UUID;
  identityCheckedBy: UUID | null;
  identityCheckedAt: ISODateTime | null;
  caStatus: 'NOT_CONFIRMED' | 'CA_CONFIRMED';
  caCheckedBy: UUID | null;
  caCheckedAt: ISODateTime | null;
  applicabilitySummary: string;
  status: SourceArtifactStatus;
  supersedesArtifactId: UUID | null;
  version: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface SourceArtifactCreateInput {
  sourceKey: string;
  title: string;
  track: ControlPlaneTrack;
  instrumentNumber?: string | null;
  gazetteId?: string | null;
  publicationDate?: ISODate | null;
  officialUrl: string;
  localPath?: string | null;
  sha256: string;
  byteSize: number;
  retrievalRoute: string;
  retrievedAt: ISODateTime;
  applicabilitySummary?: string;
  supersedesArtifactId?: UUID | null;
}

export interface CaDecisionRecord {
  id: UUID;
  decisionCode: string;
  track: ControlPlaneTrack;
  title: string;
  question: string;
  proposedAnswer: string;
  status: CaDecisionStatus;
  sourceArtifactIds: UUID[];
  createdBy: UUID;
  decidedBy: UUID | null;
  decidedAt: ISODateTime | null;
  rationale: string;
  version: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface CaDecisionCreateInput {
  decisionCode: string;
  track: ControlPlaneTrack;
  title: string;
  question: string;
  proposedAnswer?: string;
  sourceArtifactIds?: UUID[];
}

export interface GoldenCaseRecord {
  id: UUID;
  fixtureId: string;
  caseLabel: string;
  framework: 'ACT_1961' | 'ACT_2025';
  periodCode: string;
  formCode: string;
  authorizationReference: string;
  anonymisationAttestation: string;
  sourceLineage: string;
  expectedResultStatus: 'NOT_RECORDED' | 'INDEPENDENTLY_DERIVED';
  expectedValues: Record<string, unknown>;
  status: GoldenCaseStatus;
  submittedBy: UUID;
  caCheckedBy: UUID | null;
  caCheckedAt: ISODateTime | null;
  caNote: string;
  payloadHash: string;
  version: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface GoldenCaseCreateInput {
  fixtureId: string;
  caseLabel: string;
  framework: 'ACT_1961' | 'ACT_2025';
  periodCode: string;
  formCode: string;
  authorizationReference: string;
  anonymisationAttestation: string;
  sourceLineage?: string;
  expectedValues?: Record<string, unknown>;
}

export interface RecoveryControlRecord {
  id: UUID;
  controlKey: string;
  title: string;
  description: string;
  requiredStatus: RecoveryControlStatus;
  evidenceReference: string;
  testedBy: UUID | null;
  testedAt: ISODateTime | null;
  version: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface RecoveryControlDefault {
  controlKey: string;
  title: string;
  description: string;
}

export interface ControlPlaneReadiness {
  sources: {
    total: number;
    researchOnly: number;
    archived: number;
    identityConfirmed: number;
    caConfirmed: number;
  };
  decisions: {
    total: number;
    open: number;
    answered: number;
    disputed: number;
  };
  goldenCases: {
    total: number;
    expectedRecorded: number;
    caApproved: number;
  };
  recovery: {
    total: number;
    notStarted: number;
    inProgress: number;
    passed: number;
    blocked: number;
  };
  stage0bStatus: 'READY' | 'BLOCKED';
  blockers: string[];
}

export interface ControlPlaneRepository {
  listSources(firmId: UUID): Promise<SourceArtifactRecord[]>;
  createSource(
    firmId: UUID,
    actorId: UUID,
    input: SourceArtifactCreateInput,
  ): Promise<SourceArtifactRecord>;
  transitionSource(
    firmId: UUID,
    actorId: UUID,
    sourceId: UUID,
    expectedVersion: number,
    action: 'ARCHIVE' | 'CONFIRM_IDENTITY' | 'CONFIRM_CA',
  ): Promise<SourceArtifactRecord>;
  findSource(firmId: UUID, sourceId: UUID): Promise<SourceArtifactRecord | null>;

  listDecisions(firmId: UUID): Promise<CaDecisionRecord[]>;
  createDecision(
    firmId: UUID,
    actorId: UUID,
    input: CaDecisionCreateInput,
  ): Promise<CaDecisionRecord>;
  decideDecision(
    firmId: UUID,
    decisionId: UUID,
    expectedVersion: number,
    status: Exclude<CaDecisionStatus, 'OPEN'>,
    rationale: string,
    actorId: UUID,
  ): Promise<CaDecisionRecord>;
  findDecision(firmId: UUID, decisionId: UUID): Promise<CaDecisionRecord | null>;

  listGoldenCases(firmId: UUID): Promise<GoldenCaseRecord[]>;
  createGoldenCase(
    firmId: UUID,
    actorId: UUID,
    input: GoldenCaseCreateInput,
    payloadHash: string,
  ): Promise<GoldenCaseRecord>;
  recordGoldenExpectedValues(
    firmId: UUID,
    intakeId: UUID,
    expectedVersion: number,
    expectedValues: Record<string, unknown>,
    payloadHash: string,
  ): Promise<GoldenCaseRecord>;
  decideGoldenCase(
    firmId: UUID,
    intakeId: UUID,
    expectedVersion: number,
    status: 'CA_APPROVED' | 'REJECTED',
    note: string,
    actorId: UUID,
  ): Promise<GoldenCaseRecord>;
  findGoldenCase(firmId: UUID, intakeId: UUID): Promise<GoldenCaseRecord | null>;

  ensureRecoveryControls(
    firmId: UUID,
    actorId: UUID,
    defaults: RecoveryControlDefault[],
  ): Promise<void>;
  listRecoveryControls(firmId: UUID): Promise<RecoveryControlRecord[]>;
  updateRecoveryControl(
    firmId: UUID,
    controlId: UUID,
    expectedVersion: number,
    status: RecoveryControlStatus,
    evidenceReference: string,
    actorId: UUID,
  ): Promise<RecoveryControlRecord>;
}

import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
// Nest injects ControlPlaneService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CA_DECISION_STATUSES,
  CONTROL_PLANE_TRACKS,
  ControlPlaneService,
  GOLDEN_CASE_STATUSES,
  RECOVERY_CONTROL_STATUSES,
} from '@taxsuite/application';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const TrackSchema = z.enum(CONTROL_PLANE_TRACKS);
const IsoDateTime = z.string().min(10).max(40);

const SourceArtifactCreateSchema = z
  .object({
    sourceKey: z.string().trim().min(2).max(80),
    title: z.string().trim().min(1).max(240),
    track: TrackSchema,
    instrumentNumber: z.string().trim().max(120).nullish(),
    gazetteId: z.string().trim().max(120).nullish(),
    publicationDate: z.string().trim().max(10).nullish(),
    officialUrl: z.string().trim().min(8).max(1000),
    localPath: z.string().trim().max(500).nullish(),
    sha256: Sha256,
    byteSize: z.number().int().min(1),
    retrievalRoute: z.string().trim().min(3).max(500),
    retrievedAt: IsoDateTime,
    applicabilitySummary: z.string().trim().max(4000).optional(),
    supersedesArtifactId: Uuid.nullish(),
  })
  .strict();

const VersionRequestSchema = z
  .object({ version: z.number().int().min(1) })
  .strict();

const CaDecisionCreateSchema = z
  .object({
    decisionCode: z.string().trim().min(2).max(60),
    track: TrackSchema,
    title: z.string().trim().min(1).max(240),
    question: z.string().trim().min(1).max(4000),
    proposedAnswer: z.string().trim().max(8000).optional(),
    sourceArtifactIds: z.array(Uuid).max(100).optional(),
  })
  .strict();

const CaDecisionRequestSchema = z
  .object({
    version: z.number().int().min(1),
    status: z.enum(CA_DECISION_STATUSES.filter((status) => status !== 'OPEN') as ['ANSWERED', 'DISPUTED', 'SUPERSEDED']),
    rationale: z.string().trim().max(8000).default(''),
  })
  .strict();

const GoldenCaseCreateSchema = z
  .object({
    fixtureId: z.string().trim().min(4).max(120),
    caseLabel: z.string().trim().min(1).max(240),
    framework: z.enum(['ACT_1961', 'ACT_2025']),
    periodCode: z.string().trim().min(4).max(24),
    formCode: z.string().trim().min(2).max(20),
    authorizationReference: z.string().trim().min(3).max(500),
    anonymisationAttestation: z.string().trim().min(3).max(4000),
    sourceLineage: z.string().trim().max(4000).optional(),
    expectedValues: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const GoldenExpectedRequestSchema = z
  .object({
    version: z.number().int().min(1),
    expectedValues: z.record(z.string(), z.unknown()),
  })
  .strict();

const GoldenDecisionRequestSchema = z
  .object({
    version: z.number().int().min(1),
    status: z.enum(GOLDEN_CASE_STATUSES.filter((status) => status === 'CA_APPROVED' || status === 'REJECTED') as ['CA_APPROVED', 'REJECTED']),
    note: z.string().trim().max(4000).default(''),
  })
  .strict();

const RecoveryControlPatchSchema = z
  .object({
    version: z.number().int().min(1),
    requiredStatus: z.enum(RECOVERY_CONTROL_STATUSES),
    evidenceReference: z.string().trim().max(1000).default(''),
  })
  .strict();

@Controller('control-plane')
export class ControlPlaneController {
  constructor(private readonly controlPlane: ControlPlaneService) {}

  @Get('readiness')
  @RequirePermission('audit:read')
  async readiness(@CurrentSession() session: ServerSession) {
    return this.controlPlane.readiness(actorOf(session));
  }

  @Get('source-artifacts')
  @RequirePermission('audit:read')
  async listSources(@CurrentSession() session: ServerSession) {
    return this.controlPlane.listSources(actorOf(session));
  }

  @Post('source-artifacts')
  @RequirePermission('admin:manage')
  async createSource(@CurrentSession() session: ServerSession, @Body() body: unknown) {
    return this.controlPlane.createSource(actorOf(session), parse(SourceArtifactCreateSchema, body));
  }

  @Post('source-artifacts/:artifactId/archive')
  @HttpCode(200)
  @RequirePermission('admin:manage')
  async archiveSource(
    @CurrentSession() session: ServerSession,
    @Param('artifactId') artifactId: string,
    @Body() body: unknown,
  ) {
    return this.controlPlane.transitionSource(
      actorOf(session),
      parse(Uuid, artifactId),
      parse(VersionRequestSchema, body).version,
      'ARCHIVE',
    );
  }

  @Post('source-artifacts/:artifactId/identity-confirmation')
  @HttpCode(200)
  @RequirePermission('admin:manage')
  async confirmSourceIdentity(
    @CurrentSession() session: ServerSession,
    @Param('artifactId') artifactId: string,
    @Body() body: unknown,
  ) {
    return this.controlPlane.transitionSource(
      actorOf(session),
      parse(Uuid, artifactId),
      parse(VersionRequestSchema, body).version,
      'CONFIRM_IDENTITY',
    );
  }

  @Post('source-artifacts/:artifactId/ca-confirmation')
  @HttpCode(200)
  @RequirePermission('package:approve')
  async confirmSourceForCa(
    @CurrentSession() session: ServerSession,
    @Param('artifactId') artifactId: string,
    @Body() body: unknown,
  ) {
    return this.controlPlane.transitionSource(
      actorOf(session),
      parse(Uuid, artifactId),
      parse(VersionRequestSchema, body).version,
      'CONFIRM_CA',
    );
  }

  @Get('ca-decisions')
  @RequirePermission('audit:read')
  async listDecisions(@CurrentSession() session: ServerSession) {
    return this.controlPlane.listDecisions(actorOf(session));
  }

  @Post('ca-decisions')
  @RequirePermission('fact:confirm')
  async createDecision(@CurrentSession() session: ServerSession, @Body() body: unknown) {
    return this.controlPlane.createDecision(actorOf(session), parse(CaDecisionCreateSchema, body));
  }

  @Post('ca-decisions/:decisionId')
  @HttpCode(200)
  @RequirePermission('package:approve')
  async decideDecision(
    @CurrentSession() session: ServerSession,
    @Param('decisionId') decisionId: string,
    @Body() body: unknown,
  ) {
    const input = parse(CaDecisionRequestSchema, body);
    return this.controlPlane.decideDecision(
      actorOf(session),
      parse(Uuid, decisionId),
      input.version,
      input.status,
      input.rationale,
    );
  }

  @Get('golden-cases')
  @RequirePermission('audit:read')
  async listGoldenCases(@CurrentSession() session: ServerSession) {
    return this.controlPlane.listGoldenCases(actorOf(session));
  }

  @Post('golden-cases')
  @RequirePermission('fact:confirm')
  async createGoldenCase(@CurrentSession() session: ServerSession, @Body() body: unknown) {
    return this.controlPlane.createGoldenCase(actorOf(session), parse(GoldenCaseCreateSchema, body));
  }

  @Post('golden-cases/:intakeId/expected-results')
  @HttpCode(200)
  @RequirePermission('fact:confirm')
  async recordExpectedResults(
    @CurrentSession() session: ServerSession,
    @Param('intakeId') intakeId: string,
    @Body() body: unknown,
  ) {
    const input = parse(GoldenExpectedRequestSchema, body);
    return this.controlPlane.recordGoldenExpectedValues(
      actorOf(session),
      parse(Uuid, intakeId),
      input.version,
      input.expectedValues,
    );
  }

  @Post('golden-cases/:intakeId/ca-decision')
  @HttpCode(200)
  @RequirePermission('package:approve')
  async decideGoldenCase(
    @CurrentSession() session: ServerSession,
    @Param('intakeId') intakeId: string,
    @Body() body: unknown,
  ) {
    const input = parse(GoldenDecisionRequestSchema, body);
    return this.controlPlane.decideGoldenCase(
      actorOf(session),
      parse(Uuid, intakeId),
      input.version,
      input.status,
      input.note,
    );
  }

  @Get('recovery-controls')
  @RequirePermission('audit:read')
  async listRecoveryControls(@CurrentSession() session: ServerSession) {
    return this.controlPlane.listRecoveryControls(actorOf(session));
  }

  @Patch('recovery-controls/:controlId')
  @RequirePermission('admin:manage')
  async updateRecoveryControl(
    @CurrentSession() session: ServerSession,
    @Param('controlId') controlId: string,
    @Body() body: unknown,
  ) {
    const input = parse(RecoveryControlPatchSchema, body);
    return this.controlPlane.updateRecoveryControl(
      actorOf(session),
      parse(Uuid, controlId),
      input.version,
      input.requiredStatus,
      input.evidenceReference,
    );
  }
}

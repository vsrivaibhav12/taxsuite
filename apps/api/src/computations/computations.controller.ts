import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
// Nest injects ComputationService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ComputationService } from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const RunCreate = z
  .object({
    ruleReleaseCode: z.string().trim().min(1).max(120),
    snapshotId: Uuid,
    mode: z.enum(['FINAL', 'PREVIEW']),
    forceNewRun: z.boolean().optional(),
  })
  .strict();

const RunListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const DecisionCreate = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    note: z.string().trim().min(5).max(2000),
  })
  .strict();

const ReleasesQuery = z.object({
  framework: z.enum(['ACT_1961', 'ACT_2025']),
});

@Controller('rule-releases')
export class RuleReleasesController {
  constructor(private readonly computations: ComputationService) {}

  @Get()
  @RequirePermission('case:read')
  list(@Query() query: unknown) {
    const { framework } = parse(ReleasesQuery, query);
    return { items: this.computations.listReleases(framework) };
  }
}

@Controller('tax-cases')
export class ComputationsController {
  constructor(private readonly computations: ComputationService) {}

  @Post(':caseId/calculations')
  @RequirePermission('calculation:run')
  async run(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(RunCreate, body);
    const run = await this.computations.run(actorOf(session), parse(Uuid, caseId), input);
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/calculations/${run.id}`);
    response.setHeader('ETag', `"${run.outputSha256}"`);
    return run;
  }

  @Get(':caseId/calculations')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const { limit } = parse(RunListQuery, query);
    const items = await this.computations.listRuns(actorOf(session), parse(Uuid, caseId), limit);
    return { items };
  }

  @Get(':caseId/calculations/:runId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.computations.getRun(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, runId),
    );
  }

  @Post(':caseId/calculations/:runId/approvals')
  @RequirePermission('package:approve')
  async decide(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(DecisionCreate, body);
    const approval = await this.computations.decide(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, runId),
      input,
    );
    response.status(201);
    response.setHeader(
      'Location',
      `/api/v1/tax-cases/${caseId}/calculations/${runId}/approvals/${approval.id}`,
    );
    return approval;
  }
}

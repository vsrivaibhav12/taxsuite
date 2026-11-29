import { Body, Controller, Get, Headers, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
// Nest injects TaxCaseService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  INCOME_SOURCE_CATEGORIES,
  ServiceError,
  TaxCaseService,
  type TaxCaseView,
} from '@taxsuite/application';
import type { IncomeHead } from '@taxsuite/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const INCOME_HEAD_VALUES = [...INCOME_SOURCE_CATEGORIES] as [IncomeHead, ...IncomeHead[]];

/** Typed case intent only; no income amount, income item or confirmed fact is implied. */
const CaseSetupInputSchema = z
  .object({
    schemaVersion: z.literal(1),
    incomeSourceCategories: z.array(z.enum(INCOME_HEAD_VALUES)).min(1).max(INCOME_HEAD_VALUES.length),
  })
  .strict();

const CASE_PURPOSES = [
  'ORIGINAL',
  'BELATED',
  'REVISED',
  'UPDATED',
  'RECTIFICATION',
  'REASSESSMENT',
  'OTHER',
] as const;

const CASE_STATUSES = [
  'DRAFT',
  'COLLECTING',
  'PROCESSING',
  'CLARIFICATION',
  'READY_FOR_REVIEW',
  'UNDER_REVIEW',
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'ON_HOLD',
  'CANCELLED',
] as const;

const TaxCaseCreateSchema = z
  .object({
    clientId: Uuid,
    periodCode: z.string().trim().min(4).max(24),
    purpose: z.enum(CASE_PURPOSES),
    assignedPreparerId: Uuid.optional(),
    assignedReviewerId: Uuid.optional(),
    caseSetup: CaseSetupInputSchema.optional(),
  })
  .strict();

const TaxCasePatchSchema = z
  .object({
    status: z.enum(CASE_STATUSES).optional(),
    itrFormCode: z.string().trim().max(20).optional(),
    selectedRegimeCode: z.string().trim().max(40).optional(),
    assignedPreparerId: Uuid.optional(),
    assignedReviewerId: Uuid.optional(),
    dueDate: z.string().trim().max(10).optional(),
  })
  .strict();

const TaxCaseListSchema = z.object({
  clientId: Uuid.optional(),
  periodCode: z.string().max(24).optional(),
  status: z.enum(CASE_STATUSES).optional(),
  assignedTo: z.literal('me').optional(),
  assignedRole: z.enum(['preparer', 'reviewer', 'either']).default('either'),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function toResponse(view: TaxCaseView): Record<string, unknown> {
  return {
    id: view.id,
    clientId: view.clientId,
    periodCode: view.periodCode,
    framework: view.framework,
    purpose: view.purpose,
    status: view.status,
    itrFormCode: view.itrFormCode,
    selectedRegimeCode: view.selectedRegimeCode,
    assignedPreparerId: view.assignedPreparerId,
    assignedReviewerId: view.assignedReviewerId,
    caseReference: view.caseReference,
    dueDate: view.dueDate,
    caseSetup: view.caseSetup,
    version: view.version,
    createdAt: view.createdAt,
  };
}

function ifMatchOf(value: string | undefined): string {
  if (!value) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      { path: '/If-Match', code: 'REQUIRED', message: 'Send the ETag returned with the resource' },
    ]);
  }
  return value;
}

@Controller('tax-cases')
export class TaxCasesController {
  constructor(private readonly cases: TaxCaseService) {}

  @Get()
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Query() query: unknown) {
    const input = parse(TaxCaseListSchema, query);
    return this.cases.list(actorOf(session), {
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
      ...(input.periodCode !== undefined ? { periodCode: input.periodCode } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.assignedTo === 'me'
        ? { assigneeId: session.userId, assigneeRole: input.assignedRole }
        : {}),
      ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
      limit: input.limit,
    });
  }

  @Post()
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.cases.create(actorOf(session), parse(TaxCaseCreateSchema, body));
    response.setHeader('ETag', `"${view.etag}"`);
    response.setHeader('Location', `/api/v1/tax-cases/${view.id}`);
    response.status(201);
    return toResponse(view);
  }

  @Get(':caseId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.cases.get(actorOf(session), parse(Uuid, caseId));
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }

  @Patch(':caseId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.cases.update(
      actorOf(session),
      parse(Uuid, caseId),
      parse(TaxCasePatchSchema, body),
      ifMatchOf(ifMatch),
    );
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }

  @Put(':caseId/case-setup')
  @RequirePermission('case:write')
  async setCaseSetup(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.cases.setCaseSetup(
      actorOf(session),
      parse(Uuid, caseId),
      parse(CaseSetupInputSchema, body),
      ifMatchOf(ifMatch),
    );
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }
}

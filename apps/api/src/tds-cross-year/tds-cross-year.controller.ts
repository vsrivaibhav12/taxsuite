import { Body, Controller, Get, Headers, Param, Patch, Post, Res } from '@nestjs/common';
// Nest injects TdsCrossYearService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ServiceError, TdsCrossYearService } from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const CreateSchema = z
  .object({
    claimablePeriodCode: z.string().trim().min(3).max(24),
    deductorTan: z.string().trim().min(10).max(10),
    deductorName: z.string().trim().min(1).max(200),
    sectionCode: z.string().trim().min(1).max(12),
    amountDeducted: z.string().regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/),
    reason: z.string().trim().min(5).max(1000),
  })
  .strict();

const UpdateSchema = z
  .object({
    status: z.enum(['CLAIMED', 'WITHDRAWN']),
    claimedTaxCreditId: Uuid.nullable().optional(),
  })
  .strict();

function versionOf(value: string | undefined): number {
  const match = value ? /^"?(\d+)"?$/.exec(value.trim()) : null;
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match must contain the resource version', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Send the ETag (version) returned with the resource',
      },
    ]);
  }
  return Number(match[1]);
}

@Controller('tax-cases')
export class TdsCrossYearController {
  constructor(private readonly ledger: TdsCrossYearService) {}

  @Get(':caseId/tds-cross-year')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return this.ledger.list(actorOf(session), parse(Uuid, caseId));
  }

  @Post(':caseId/tds-cross-year')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const record = await this.ledger.create(
      actorOf(session),
      validCaseId,
      parse(CreateSchema, body),
    );
    response.status(201);
    response.setHeader('ETag', `"${record.version}"`);
    return record;
  }

  @Patch(':caseId/tds-cross-year/:entryId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(UpdateSchema, body);
    const record = await this.ledger.update(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, entryId),
      {
        status: input.status,
        ...(input.claimedTaxCreditId !== undefined
          ? { claimedTaxCreditId: input.claimedTaxCreditId }
          : {}),
      },
      versionOf(ifMatch),
    );
    response.setHeader('ETag', `"${record.version}"`);
    return record;
  }
}

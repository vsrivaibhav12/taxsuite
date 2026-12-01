import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
// Nest injects FirmPartnerService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { FirmPartnerService, ServiceError } from '@taxsuite/application';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();
const Money = z.string().regex(/^-?\d{1,18}(\.\d{1,2})?$/);
const Percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/);

const PartnerSchema = z
  .object({
    key: z.string().min(1).max(64),
    partnerClientId: Uuid.nullable().optional(),
    partnerName: z.string().trim().min(1).max(125),
    profitSharePercent: Percent,
    isWorkingPartner: z.boolean().nullable(),
    deedAuthorisesRemuneration: z.boolean().nullable(),
    deedAuthorisesInterest: z.boolean().nullable(),
    remunerationPaid: Money,
    interestPaid: Money,
    interestRatePercent: Percent,
  })
  .strict();

const LinkSchema = z
  .object({
    partnerKey: z.string().min(1).max(64),
    relation: z.enum(['SPOUSE', 'PARENT_OF_MINOR']),
    linkedPartnerKey: z.string().min(1).max(64).nullable().optional(),
    linkedClientId: Uuid.nullable().optional(),
  })
  .strict();

const ReplaceSchema = z
  .object({ partners: z.array(PartnerSchema).max(200), links: z.array(LinkSchema).max(400) })
  .strict();

const FiguresSchema = z
  .object({
    netProfitPerBooks: Money,
    bookDepreciation: Money,
    taxDepreciation: Money,
    otherAdditions: Money,
    otherDeductions: Money,
  })
  .strict();

const DecisionSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'REJECT']),
    partnerCaseId: Uuid.nullable().optional(),
    natureOfBusiness: z.string().regex(/^\d{5}$/).nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
  })
  .strict();

const StatusQuery = z.object({ status: z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'SUPERSEDED']).optional() }).strict();

function versionOf(value: string | undefined): number {
  const match = value ? /^"?(\d+)"?$/.exec(value.trim()) : null;
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match must carry the proposal version');
  }
  return Number(match[1]);
}

@Controller()
export class FirmPartnersController {
  constructor(private readonly service: FirmPartnerService) {}

  @Get('clients/:clientId/firm-partners')
  @RequirePermission('client:read')
  list(@CurrentSession() session: ServerSession, @Param('clientId') clientId: string) {
    return this.service.listPartners(actorOf(session), parse(Uuid, clientId));
  }

  @Put('clients/:clientId/firm-partners')
  @RequirePermission('client:write')
  replace(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Body() body: unknown,
  ) {
    const input = parse(ReplaceSchema, body);
    return this.service.replacePartners(
      actorOf(session),
      parse(Uuid, clientId),
      input.partners.map((p) => ({ ...p })),
      input.links.map((l) => ({ ...l })),
    );
  }

  @Post('tax-cases/:caseId/firm-distribution')
  @HttpCode(200)
  @RequirePermission('case:write')
  distribute(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
  ) {
    return this.service.distribute(actorOf(session), parse(Uuid, caseId), parse(FiguresSchema, body));
  }

  @Get('tax-cases/:caseId/firm-proposals')
  @RequirePermission('case:read')
  forFirmCase(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return this.service.listForFirmCase(actorOf(session), parse(Uuid, caseId));
  }

  @Get('tax-cases/:caseId/partner-proposals')
  @RequirePermission('case:read')
  forPartnerCase(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const { status } = parse(StatusQuery, query);
    return this.service.listForPartnerCase(actorOf(session), parse(Uuid, caseId), status);
  }

  @Post('firm-proposals/:proposalId/decision')
  @HttpCode(200)
  @RequirePermission('case:write')
  decide(
    @CurrentSession() session: ServerSession,
    @Param('proposalId') proposalId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    const input = parse(DecisionSchema, body);
    return this.service.decide(actorOf(session), parse(Uuid, proposalId), {
      decision: input.decision,
      expectedVersion: versionOf(ifMatch),
      partnerCaseId: input.partnerCaseId ?? null,
      natureOfBusiness: input.natureOfBusiness ?? null,
      note: input.note ?? null,
    });
  }
}

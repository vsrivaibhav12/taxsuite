import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
// Nest injects TaxInputService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CREDIT_TYPES,
  EVIDENCE_STATUSES,
  INCOME_HEADS,
  ServiceError,
  TaxInputService,
} from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();
const Money = z.string().regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/);
const NullableUuid = Uuid.nullable().optional();
const NullableText = (max: number) => z.string().max(max).nullable().optional();

const ForeignCurrency = z
  .object({
    originalCurrencyCode: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/),
    originalGrossAmount: Money,
    exchangeRateToInr: Money,
    exchangeRateDate: z.string().max(10),
    exchangeRateSource: z.string().min(1).max(300),
    conversionRuleReference: z.string().min(1).max(300),
  })
  .strict();

const IncomeItemCreate = z
  .object({
    headCode: z.enum(INCOME_HEADS),
    subheadCode: NullableText(100),
    sourceName: NullableText(300),
    grossAmount: Money,
    exemptAmount: Money,
    taxableAmount: Money.nullable().optional(),
    foreignCurrency: ForeignCurrency.nullable().optional(),
    description: NullableText(2000),
    sourceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const IncomeItemPatch = IncomeItemCreate.omit({ headCode: true }).partial().strict();

const DeductionClaimCreate = z
  .object({
    provisionCode: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/),
    claimedAmount: Money,
    eligibleAmount: Money.nullable().optional(),
    approvedAmount: Money.nullable().optional(),
    evidenceStatus: z.enum(EVIDENCE_STATUSES),
    sourceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
    reviewerNote: NullableText(2000),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const DeductionClaimPatch = DeductionClaimCreate.omit({ provisionCode: true }).partial().strict();

const TaxCreditCreate = z
  .object({
    creditType: z.enum(CREDIT_TYPES),
    deductorOrBank: NullableText(300),
    identifierFingerprint: NullableText(200),
    amountClaimed: Money,
    amountMatched: Money.nullable().optional(),
    challanOrReference: NullableText(300),
    paymentDate: NullableText(10),
    sourceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const TaxCreditPatch = TaxCreditCreate.omit({ creditType: true }).partial().strict();

const TaxElectionCreate = z
  .object({
    electionCode: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/),
    selectedValue: z.unknown(),
    effectiveFrom: NullableText(10),
    effectiveTo: NullableText(10),
    evidenceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
  })
  .strict();

const TaxElectionPatch = z
  .object({
    selectedValue: z.unknown().optional(),
    effectiveFrom: NullableText(10),
    effectiveTo: NullableText(10),
    evidenceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
  })
  .strict();

function versionOf(value: string | undefined): number {
  if (!value) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Send the ETag (version) returned with the resource',
      },
    ]);
  }
  const match = /^"?(\d+)"?$/.exec(value.trim());
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match must contain the resource version');
  }
  return Number(match[1]);
}

function versioned<T extends { id: string; version: number }>(
  record: T,
  response: Response,
): T {
  response.setHeader('ETag', `"${record.version}"`);
  return record;
}

const RevisionQuery = z
  .object({
    entityType: z.enum([
      'INCOME_ITEM',
      'DEDUCTION_CLAIM',
      'TAX_CREDIT',
      'CAPITAL_TRANSACTION',
      'LOSS_BALANCE',
    ]),
    entityId: Uuid,
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

/** Read-only, firm-scoped view of the append-only revision history. */
@Controller('tax-cases')
export class InputRevisionsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/input-revisions')
  @RequirePermission('audit:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const filter = parse(RevisionQuery, query);
    const items = await this.inputs.listRevisions(actorOf(session), parse(Uuid, caseId), {
      entityType: filter.entityType,
      entityId: filter.entityId,
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
    return { items };
  }
}

@Controller('tax-cases')
export class IncomeItemsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/income-items')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const items = await this.inputs.listIncomeItems(actorOf(session), parse(Uuid, caseId));
    return { items, nextCursor: null };
  }

  @Post(':caseId/income-items')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.createIncomeItem(
      actorOf(session),
      parse(Uuid, caseId),
      parse(IncomeItemCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/income-items/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/income-items/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.inputs.getIncomeItem(actorOf(session), parse(Uuid, caseId), parse(Uuid, itemId)),
      response,
    );
  }

  @Patch(':caseId/income-items/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.updateIncomeItem(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(IncomeItemPatch, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/income-items/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.inputs.deleteIncomeItem(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

@Controller('tax-cases')
export class DeductionClaimsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/deductions')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const items = await this.inputs.listDeductionClaims(actorOf(session), parse(Uuid, caseId));
    return { items, nextCursor: null };
  }

  @Post(':caseId/deductions')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.createDeductionClaim(
      actorOf(session),
      parse(Uuid, caseId),
      parse(DeductionClaimCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/deductions/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/deductions/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.inputs.getDeductionClaim(
        actorOf(session),
        parse(Uuid, caseId),
        parse(Uuid, itemId),
      ),
      response,
    );
  }

  @Patch(':caseId/deductions/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.updateDeductionClaim(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(DeductionClaimPatch, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/deductions/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.inputs.deleteDeductionClaim(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

@Controller('tax-cases')
export class TaxCreditsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/tax-credits')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const items = await this.inputs.listTaxCredits(actorOf(session), parse(Uuid, caseId));
    return { items, nextCursor: null };
  }

  @Post(':caseId/tax-credits')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.createTaxCredit(
      actorOf(session),
      parse(Uuid, caseId),
      parse(TaxCreditCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/tax-credits/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/tax-credits/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.inputs.getTaxCredit(actorOf(session), parse(Uuid, caseId), parse(Uuid, itemId)),
      response,
    );
  }

  @Patch(':caseId/tax-credits/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.updateTaxCredit(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(TaxCreditPatch, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/tax-credits/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.inputs.deleteTaxCredit(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

@Controller('tax-cases')
export class TaxElectionsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/elections')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const items = await this.inputs.listTaxElections(actorOf(session), parse(Uuid, caseId));
    return { items, nextCursor: null };
  }

  @Post(':caseId/elections')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.createTaxElection(
      actorOf(session),
      parse(Uuid, caseId),
      parse(TaxElectionCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/elections/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/elections/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.inputs.getTaxElection(actorOf(session), parse(Uuid, caseId), parse(Uuid, itemId)),
      response,
    );
  }

  @Patch(':caseId/elections/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.updateTaxElection(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(TaxElectionPatch, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/elections/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.inputs.deleteTaxElection(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

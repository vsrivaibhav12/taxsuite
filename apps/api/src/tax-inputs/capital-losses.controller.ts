import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
// Nest injects CapitalLossesService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CAPITAL_TRANSACTION_TYPES,
  CapitalLossesService,
  LOSS_VERIFIED_STATUSES,
  ServiceError,
  type CapitalLossesRepository,
  type CapitalTransactionInsert,
  type CapitalTransactionPage,
  type CapitalTransactionRecord,
  type CapitalTransactionType,
  type CapitalTransactionUpdate,
  type LossBalanceEntry,
  type LossBalanceInsert,
  type LossBalancePage,
  type LossBalanceUpdate,
  type LossVerifiedStatus,
} from '@taxsuite/application';
import { withTenant } from '@taxsuite/database';
import type { UUID } from '@taxsuite/domain';
import type { Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
import { PG_POOL } from '../persistence/persistence.module.js';

const Uuid = z.string().uuid();
const CapitalMoney = z.string().regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,4})?$/);
const CapitalQuantity = z.string().regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$/);
const LossMoney = z.string().regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/);
const Code = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/);
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const NullableUuid = Uuid.nullable().optional();
const NullableText = (max: number) => z.string().max(max).nullable().optional();
const NullableIsoDate = IsoDate.nullable().optional();

const PageQuery = z
  .object({
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

const CapitalTransactionCreate = z
  .object({
    assetClass: z.string().trim().min(1).max(120),
    assetIdentifier: NullableText(300),
    transactionType: z.enum(CAPITAL_TRANSACTION_TYPES),
    acquisitionDate: NullableIsoDate,
    transferDate: NullableIsoDate,
    quantity: CapitalQuantity.nullable().optional(),
    grossConsideration: CapitalMoney.nullable().optional(),
    transferExpenses: CapitalMoney,
    acquisitionCost: CapitalMoney.nullable().optional(),
    improvementCost: CapitalMoney,
    sttAmount: CapitalMoney,
    sourceDocumentId: NullableUuid,
    sourceReference: NullableText(300),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const CapitalTransactionPatchSchema = CapitalTransactionCreate.partial().strict();

const LossBalanceCreate = z
  .object({
    lossHeadCode: Code,
    lossTypeCode: Code,
    originPeriodCode: z.string().trim().min(1).max(64),
    openingAmount: LossMoney,
    utilisedAmount: LossMoney,
    closingAmount: LossMoney,
    carryForwardExpiryDate: NullableIsoDate,
    verifiedStatus: z.enum(LOSS_VERIFIED_STATUSES).optional(),
    sourceReference: NullableText(300),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const LossBalancePatchSchema = LossBalanceCreate.omit({
  lossHeadCode: true,
  lossTypeCode: true,
  originPeriodCode: true,
})
  .partial()
  .strict();

interface CapitalTransactionRow {
  id: string;
  tax_case_id: string;
  asset_class: string;
  asset_identifier: string | null;
  transaction_type: CapitalTransactionType;
  acquisition_date: string | null;
  transfer_date: string | null;
  quantity: string | null;
  gross_consideration: string | null;
  transfer_expenses: string;
  acquisition_cost: string | null;
  improvement_cost: string;
  stt_amount: string;
  source_document_id: string | null;
  source_reference: string | null;
  transaction_metadata: Record<string, unknown> | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_at_token: string;
}

interface LossBalanceRow {
  id: string;
  source_case_id: string | null;
  loss_head_code: string;
  loss_type_code: string;
  opening_amount: string;
  utilised_amount: string;
  closing_amount: string;
  carry_forward_expiry_date: string | null;
  verified_status: LossVerifiedStatus;
  source_reference: string | null;
  details_json: Record<string, unknown> | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_at_token: string;
}

const CAPITAL_COLUMNS = `
  id, tax_case_id, asset_class, asset_identifier, transaction_type,
  acquisition_date::text AS acquisition_date, transfer_date::text AS transfer_date,
  quantity::text AS quantity, gross_consideration::text AS gross_consideration,
  transfer_expenses::text AS transfer_expenses, acquisition_cost::text AS acquisition_cost,
  improvement_cost::text AS improvement_cost, stt_amount::text AS stt_amount,
  source_document_id, source_reference, transaction_metadata, version,
  created_at, updated_at, created_at::text AS created_at_token
`;

const LOSS_COLUMNS = `
  l.id, l.source_case_id, l.loss_head_code, l.loss_type_code,
  l.opening_amount::text AS opening_amount,
  l.utilised_amount::text AS utilised_amount,
  l.closing_amount::text AS closing_amount,
  l.carry_forward_expiry_date::text AS carry_forward_expiry_date,
  l.verified_status, l.source_reference, l.details_json, l.version,
  l.created_at, l.updated_at, l.created_at::text AS created_at_token
`;

function encodeCursor(createdAtToken: string, id: string): string {
  return Buffer.from(JSON.stringify({ c: createdAtToken, i: id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      c?: unknown;
      i?: unknown;
    };
    if (
      typeof parsed.c !== 'string' ||
      typeof parsed.i !== 'string' ||
      !Uuid.safeParse(parsed.i).success
    ) {
      throw new Error('shape');
    }
    return { createdAt: parsed.c, id: parsed.i };
  } catch {
    throw new ServiceError('VALIDATION_FAILED', 'Invalid cursor', [
      { path: '/cursor', code: 'INVALID_VALUE', message: 'cursor is not valid' },
    ]);
  }
}

function patchValue(patch: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(patch, key) ? patch[key] : undefined;
}

function mapCapitalTransaction(row: CapitalTransactionRow): CapitalTransactionRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    assetClass: row.asset_class,
    assetIdentifier: row.asset_identifier,
    transactionType: row.transaction_type,
    acquisitionDate: row.acquisition_date,
    transferDate: row.transfer_date,
    quantity: row.quantity,
    grossConsideration: row.gross_consideration,
    transferExpenses: row.transfer_expenses,
    acquisitionCost: row.acquisition_cost,
    improvementCost: row.improvement_cost,
    sttAmount: row.stt_amount,
    sourceDocumentId: row.source_document_id,
    sourceReference: row.source_reference,
    details: row.transaction_metadata ?? {},
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapLossBalance(row: LossBalanceRow): LossBalanceEntry {
  const rawDetails = row.details_json ?? {};
  const originPeriodCode =
    typeof rawDetails.originPeriodCode === 'string' ? rawDetails.originPeriodCode : '';
  const details = Object.fromEntries(
    Object.entries(rawDetails).filter(([key]) => key !== 'originPeriodCode'),
  );
  return {
    id: row.id,
    sourceCaseId: row.source_case_id,
    lossHeadCode: row.loss_head_code,
    lossTypeCode: row.loss_type_code,
    originPeriodCode,
    openingAmount: row.opening_amount,
    utilisedAmount: row.utilised_amount,
    closingAmount: row.closing_amount,
    carryForwardExpiryDate: row.carry_forward_expiry_date,
    verifiedStatus: row.verified_status,
    sourceReference: row.source_reference,
    details,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mergeLossDetails(
  details: Record<string, unknown> | undefined,
  originPeriodCode: string,
): Record<string, unknown> {
  return {
    ...(details ?? {}),
    originPeriodCode,
  };
}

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

@Injectable()
export class PgCapitalLossesRepository implements CapitalLossesRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async hasApprovedOrLockedReturnPackage(firmId: UUID, caseId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query(
        `SELECT 1
           FROM return_packages rp
           JOIN tax_cases tc ON tc.id = rp.tax_case_id
          WHERE tc.firm_id = $1
            AND rp.tax_case_id = $2
            AND (
              rp.is_locked = TRUE
              OR rp.approval_status = 'APPROVED'
              OR EXISTS (
                SELECT 1
                  FROM return_approvals ra
                 WHERE ra.return_package_id = rp.id
                   AND ra.approval_kind = 'FILING_APPROVAL'
                   AND ra.approval_status = 'APPROVED'
              )
            )
          LIMIT 1`,
        [firmId, caseId],
      );
      return rows.length > 0;
    });
  }

  async listCapitalTransactions(
    firmId: UUID,
    caseId: UUID,
    query: { cursor?: string; limit: number },
  ): Promise<CapitalTransactionPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CapitalTransactionRow>(
        `SELECT ${CAPITAL_COLUMNS}
           FROM capital_transactions
          WHERE tax_case_id = $1
            AND ($2::timestamptz IS NULL OR (created_at, id) > ($2::timestamptz, $3::uuid))
          ORDER BY created_at ASC, id ASC
          LIMIT $4`,
        [caseId, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit + 1],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        items: pageRows.map(mapCapitalTransaction),
        nextCursor: hasMore && last ? encodeCursor(last.created_at_token, last.id) : null,
      };
    });
  }

  async findCapitalTransaction(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<CapitalTransactionRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CapitalTransactionRow>(
        `SELECT ${CAPITAL_COLUMNS}
           FROM capital_transactions
          WHERE tax_case_id = $1 AND id = $2`,
        [caseId, itemId],
      );
      return rows[0] ? mapCapitalTransaction(rows[0]) : null;
    });
  }

  async insertCapitalTransaction(
    input: CapitalTransactionInsert,
  ): Promise<CapitalTransactionRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<CapitalTransactionRow>(
        `INSERT INTO capital_transactions (
           tax_case_id, asset_class, asset_identifier, transaction_type,
           acquisition_date, transfer_date, quantity, gross_consideration,
           transfer_expenses, acquisition_cost, improvement_cost, stt_amount,
           source_document_id, source_reference, transaction_metadata,
           version, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$17)
         RETURNING ${CAPITAL_COLUMNS}`,
        [
          input.caseId,
          input.assetClass,
          input.assetIdentifier,
          input.transactionType,
          input.acquisitionDate,
          input.transferDate,
          input.quantity,
          input.grossConsideration,
          input.transferExpenses,
          input.acquisitionCost,
          input.improvementCost,
          input.sttAmount,
          input.sourceDocumentId,
          input.sourceReference,
          JSON.stringify(input.details),
          input.version,
          input.actorId,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Capital transaction insert returned no row');
      return mapCapitalTransaction(row);
    });
  }

  async updateCapitalTransaction(
    input: CapitalTransactionUpdate,
  ): Promise<CapitalTransactionRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.caseId, input.itemId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };

      const simple: Array<[string, string]> = [
        ['assetClass', 'asset_class'],
        ['assetIdentifier', 'asset_identifier'],
        ['transactionType', 'transaction_type'],
        ['acquisitionDate', 'acquisition_date'],
        ['transferDate', 'transfer_date'],
        ['quantity', 'quantity'],
        ['grossConsideration', 'gross_consideration'],
        ['transferExpenses', 'transfer_expenses'],
        ['acquisitionCost', 'acquisition_cost'],
        ['improvementCost', 'improvement_cost'],
        ['sttAmount', 'stt_amount'],
        ['sourceDocumentId', 'source_document_id'],
        ['sourceReference', 'source_reference'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      const details = patchValue(input.patch, 'details');
      if (details !== undefined) {
        add('transaction_metadata', JSON.stringify(details), '::jsonb');
      }
      values.push(input.actorId);
      assignments.push(
        `updated_by = $${values.length}`,
        'updated_at = now()',
        'version = version + 1',
      );
      const { rows } = await client.query<CapitalTransactionRow>(
        `UPDATE capital_transactions
            SET ${assignments.join(', ')}
          WHERE tax_case_id = $1 AND id = $2 AND version = $3
          RETURNING ${CAPITAL_COLUMNS}`,
        values,
      );
      return rows[0] ? mapCapitalTransaction(rows[0]) : null;
    });
  }

  async deleteCapitalTransaction(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM capital_transactions
          WHERE tax_case_id = $1 AND id = $2 AND version = $3`,
        [caseId, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async listLossBalances(
    firmId: UUID,
    caseId: UUID,
    query: { cursor?: string; limit: number },
  ): Promise<LossBalancePage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<LossBalanceRow>(
        `SELECT ${LOSS_COLUMNS}
           FROM loss_balances l
           JOIN tax_cases c ON c.client_id = l.client_id AND c.tax_period_id = l.tax_period_id
          WHERE c.firm_id = $1 AND c.id = $2
            AND ($3::timestamptz IS NULL OR (l.created_at, l.id) > ($3::timestamptz, $4::uuid))
          ORDER BY l.created_at ASC, l.id ASC
          LIMIT $5`,
        [firmId, caseId, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit + 1],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        items: pageRows.map(mapLossBalance),
        nextCursor: hasMore && last ? encodeCursor(last.created_at_token, last.id) : null,
      };
    });
  }

  async findLossBalance(firmId: UUID, caseId: UUID, itemId: UUID): Promise<LossBalanceEntry | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<LossBalanceRow>(
        `SELECT ${LOSS_COLUMNS}
           FROM loss_balances l
           JOIN tax_cases c ON c.client_id = l.client_id AND c.tax_period_id = l.tax_period_id
          WHERE c.firm_id = $1 AND c.id = $2 AND l.id = $3`,
        [firmId, caseId, itemId],
      );
      return rows[0] ? mapLossBalance(rows[0]) : null;
    });
  }

  async insertLossBalance(input: LossBalanceInsert): Promise<LossBalanceEntry> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<LossBalanceRow>(
        `INSERT INTO loss_balances (
           client_id, tax_period_id, source_case_id, loss_head_code, loss_type_code,
           opening_amount, utilised_amount, closing_amount, carry_forward_expiry_date,
           verified_status, source_reference, details_json, version, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$14)
         RETURNING id, source_case_id, loss_head_code, loss_type_code,
                   opening_amount::text AS opening_amount,
                   utilised_amount::text AS utilised_amount,
                   closing_amount::text AS closing_amount,
                   carry_forward_expiry_date::text AS carry_forward_expiry_date,
                   verified_status, source_reference, details_json, version,
                   created_at, updated_at, created_at::text AS created_at_token`,
        [
          input.clientId,
          input.taxPeriodId,
          input.sourceCaseId,
          input.lossHeadCode,
          input.lossTypeCode,
          input.openingAmount,
          input.utilisedAmount,
          input.closingAmount,
          input.carryForwardExpiryDate,
          input.verifiedStatus,
          input.sourceReference,
          JSON.stringify(mergeLossDetails(input.details, input.originPeriodCode)),
          input.version,
          input.actorId,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Loss balance insert returned no row');
      return mapLossBalance(row);
    });
  }

  async updateLossBalance(input: LossBalanceUpdate): Promise<LossBalanceEntry | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const caseRow = await client.query<{ client_id: string; tax_period_id: string }>(
        `SELECT client_id, tax_period_id FROM tax_cases WHERE firm_id = $1 AND id = $2`,
        [input.firmId, input.caseId],
      );
      const scope = caseRow.rows[0];
      if (!scope) return null;

      const assignments: string[] = [];
      const values: unknown[] = [
        scope.client_id,
        scope.tax_period_id,
        input.itemId,
        input.expectedVersion,
      ];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };

      const simple: Array<[string, string]> = [
        ['openingAmount', 'opening_amount'],
        ['utilisedAmount', 'utilised_amount'],
        ['closingAmount', 'closing_amount'],
        ['carryForwardExpiryDate', 'carry_forward_expiry_date'],
        ['verifiedStatus', 'verified_status'],
        ['sourceReference', 'source_reference'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      const details = patchValue(input.patch, 'details');
      if (details !== undefined) {
        add(
          'details_json',
          JSON.stringify(
            mergeLossDetails(details as Record<string, unknown>, input.originPeriodCode),
          ),
          '::jsonb',
        );
      }
      values.push(input.actorId);
      assignments.push(
        `updated_by = $${values.length}`,
        'updated_at = now()',
        'version = version + 1',
      );
      const { rows } = await client.query<LossBalanceRow>(
        `UPDATE loss_balances
            SET ${assignments.join(', ')}
          WHERE client_id = $1 AND tax_period_id = $2 AND id = $3 AND version = $4
          RETURNING id, source_case_id, loss_head_code, loss_type_code,
                    opening_amount::text AS opening_amount,
                    utilised_amount::text AS utilised_amount,
                    closing_amount::text AS closing_amount,
                    carry_forward_expiry_date::text AS carry_forward_expiry_date,
                    verified_status, source_reference, details_json, version,
                    created_at, updated_at, created_at::text AS created_at_token`,
        values,
      );
      return rows[0] ? mapLossBalance(rows[0]) : null;
    });
  }

  async deleteLossBalance(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const caseRow = await client.query<{ client_id: string; tax_period_id: string }>(
        `SELECT client_id, tax_period_id FROM tax_cases WHERE firm_id = $1 AND id = $2`,
        [firmId, caseId],
      );
      const scope = caseRow.rows[0];
      if (!scope) return false;
      const { rowCount } = await client.query(
        `DELETE FROM loss_balances
          WHERE client_id = $1 AND tax_period_id = $2 AND id = $3 AND version = $4`,
        [scope.client_id, scope.tax_period_id, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }
}

@Controller('tax-cases')
export class CapitalTransactionsController {
  constructor(private readonly capitalLosses: CapitalLossesService) {}

  @Get(':caseId/capital-transactions')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const filter = parse(PageQuery, query);
    return this.capitalLosses.listCapitalTransactions(actorOf(session), parse(Uuid, caseId), {
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Post(':caseId/capital-transactions')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.capitalLosses.createCapitalTransaction(
      actorOf(session),
      parse(Uuid, caseId),
      parse(CapitalTransactionCreate, body),
    );
    response.status(201);
    response.setHeader(
      'Location',
      `/api/v1/tax-cases/${caseId}/capital-transactions/${record.id}`,
    );
    return versioned(record, response);
  }

  @Get(':caseId/capital-transactions/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.capitalLosses.getCapitalTransaction(
        actorOf(session),
        parse(Uuid, caseId),
        parse(Uuid, itemId),
      ),
      response,
    );
  }

  @Patch(':caseId/capital-transactions/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.capitalLosses.updateCapitalTransaction(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(CapitalTransactionPatchSchema, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/capital-transactions/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.capitalLosses.deleteCapitalTransaction(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

@Controller('tax-cases')
export class LossesController {
  constructor(private readonly capitalLosses: CapitalLossesService) {}

  @Get(':caseId/losses')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const filter = parse(PageQuery, query);
    return this.capitalLosses.listLossBalances(actorOf(session), parse(Uuid, caseId), {
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Post(':caseId/losses')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.capitalLosses.createLossBalance(
      actorOf(session),
      parse(Uuid, caseId),
      parse(LossBalanceCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/losses/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/losses/:itemId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.capitalLosses.getLossBalance(
        actorOf(session),
        parse(Uuid, caseId),
        parse(Uuid, itemId),
      ),
      response,
    );
  }

  @Patch(':caseId/losses/:itemId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.capitalLosses.updateLossBalance(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      parse(LossBalancePatchSchema, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete(':caseId/losses/:itemId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('itemId') itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.capitalLosses.deleteLossBalance(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, itemId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

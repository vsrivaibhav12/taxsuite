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
// Nest injects PracticeOpsService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  BILLING_STATUSES,
  PracticeOpsService,
  ServiceError,
  UDIN_AUDIT_FORMS,
  type BillingEngagementInsert,
  type BillingEngagementPage,
  type BillingEngagementRecord,
  type BillingEngagementUpdate,
  type BillingStatus,
  type FilingRegisterPage,
  type FilingRegisterRowRecord,
  type PracticeOpsRepository,
  type UdinAuditForm,
  type UdinEntryInsert,
  type UdinEntryPage,
  type UdinEntryRecord,
  type UdinEntryUpdate,
} from '@taxsuite/application';
import { withTenant } from '@taxsuite/database';
import type { UUID } from '@taxsuite/domain';
import type { Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
import { PG_POOL } from '../persistence/persistence.module.js';

const Uuid = z.string().uuid();
const Money = z.string().regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/);
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const NullableUuid = Uuid.nullable().optional();
const NullableText = (max: number) => z.string().max(max).nullable().optional();

const BillingListQuery = z
  .object({
    clientId: Uuid.optional(),
    status: z.enum(BILLING_STATUSES).optional(),
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

const RegisterListQuery = z
  .object({
    clientId: Uuid.optional(),
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

const BillingEngagementCreate = z
  .object({
    clientId: Uuid,
    caseId: NullableUuid,
    engagementScope: z.string().trim().min(1).max(300),
    invoiceReference: NullableText(120),
    quotedAmount: Money.optional(),
    billedAmount: Money.optional(),
    collectedAmount: Money.optional(),
    status: z.enum(BILLING_STATUSES).optional(),
  })
  .strict();

const BillingEngagementPatchSchema = BillingEngagementCreate.omit({ clientId: true })
  .partial()
  .strict();

const UdinEntryCreate = z
  .object({
    clientId: Uuid,
    caseId: NullableUuid,
    udin: z.string().trim().min(5).max(30),
    auditForm: z.enum(UDIN_AUDIT_FORMS),
    signedOn: IsoDate,
    partnerUserId: Uuid,
  })
  .strict();

const UdinEntryPatchSchema = UdinEntryCreate.omit({ clientId: true }).partial().strict();

interface BillingRow {
  id: string;
  client_id: string;
  tax_case_id: string | null;
  client_name: string;
  pan_masked: string | null;
  engagement_scope: string;
  invoice_reference: string | null;
  quoted_amount: string;
  billed_amount: string;
  collected_amount: string;
  outstanding_amount: string;
  status: BillingStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_at_token: string;
}

interface FilingRegisterRow {
  filing_record_id: string;
  return_package_id: string;
  package_version: number;
  case_id: string;
  client_id: string;
  client_name: string;
  pan_masked: string | null;
  form_code: string;
  filing_status: string;
  portal_acknowledgement_number: string | null;
  submitted_at: Date | null;
  verified_at: Date | null;
  created_at: Date;
  created_at_token: string;
}

interface UdinRow {
  id: string;
  client_id: string;
  tax_case_id: string | null;
  client_name: string;
  pan_masked: string | null;
  udin: string;
  audit_form: UdinAuditForm;
  signed_on: string;
  partner_user_id: string;
  partner_name: string;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_at_token: string;
}

const MASKED_PAN = `CASE WHEN c.pan_last4 IS NOT NULL THEN repeat('*', 6) || c.pan_last4 END`;

const BILLING_COLUMNS = `
  b.id, b.client_id, b.tax_case_id, c.display_name AS client_name,
  ${MASKED_PAN} AS pan_masked,
  b.engagement_scope, b.invoice_reference,
  b.quoted_amount::text AS quoted_amount,
  b.billed_amount::text AS billed_amount,
  b.collected_amount::text AS collected_amount,
  (b.billed_amount - b.collected_amount)::text AS outstanding_amount,
  b.status, b.version, b.created_at, b.updated_at,
  b.created_at::text AS created_at_token
`;

const UDIN_COLUMNS = `
  u.id, u.client_id, u.tax_case_id, c.display_name AS client_name,
  ${MASKED_PAN} AS pan_masked,
  u.udin, u.audit_form, u.signed_on::text AS signed_on,
  u.partner_user_id, au.full_name AS partner_name,
  u.version, u.created_at, u.updated_at, u.created_at::text AS created_at_token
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

function mapBilling(row: BillingRow): BillingEngagementRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    caseId: row.tax_case_id,
    clientName: row.client_name,
    panMasked: row.pan_masked,
    engagementScope: row.engagement_scope,
    invoiceReference: row.invoice_reference,
    quotedAmount: row.quoted_amount,
    billedAmount: row.billed_amount,
    collectedAmount: row.collected_amount,
    outstandingAmount: row.outstanding_amount,
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapFilingRegister(row: FilingRegisterRow): FilingRegisterRowRecord {
  return {
    filingRecordId: row.filing_record_id,
    returnPackageId: row.return_package_id,
    packageVersion: row.package_version,
    caseId: row.case_id,
    clientId: row.client_id,
    clientName: row.client_name,
    panMasked: row.pan_masked,
    formCode: row.form_code,
    filingStatus: row.filing_status,
    acknowledgementNumber: row.portal_acknowledgement_number,
    submittedAt: row.submitted_at ? row.submitted_at.toISOString() : null,
    verifiedAt: row.verified_at ? row.verified_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

function mapUdin(row: UdinRow): UdinEntryRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    caseId: row.tax_case_id,
    clientName: row.client_name,
    panMasked: row.pan_masked,
    udin: row.udin,
    auditForm: row.audit_form,
    signedOn: row.signed_on,
    partnerUserId: row.partner_user_id,
    partnerName: row.partner_name,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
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

function versioned<T extends { id: string; version: number }>(record: T, response: Response): T {
  response.setHeader('ETag', `"${record.version}"`);
  return record;
}

/** Client-scoped selects so inserts and updates re-read inside their own transaction. */
async function selectBilling(
  client: PoolClient,
  firmId: UUID,
  engagementId: string,
): Promise<BillingEngagementRecord | null> {
  const { rows } = await client.query<BillingRow>(
    `SELECT ${BILLING_COLUMNS}
       FROM billing_engagements b
       JOIN clients c ON c.firm_id = b.firm_id AND c.id = b.client_id
      WHERE b.firm_id = $1 AND b.id = $2`,
    [firmId, engagementId],
  );
  return rows[0] ? mapBilling(rows[0]) : null;
}

async function selectUdin(
  client: PoolClient,
  firmId: UUID,
  entryId: string,
): Promise<UdinEntryRecord | null> {
  const { rows } = await client.query<UdinRow>(
    `SELECT ${UDIN_COLUMNS}
       FROM udin_entries u
       JOIN clients c ON c.firm_id = u.firm_id AND c.id = u.client_id
       JOIN app_users au ON au.id = u.partner_user_id
      WHERE u.firm_id = $1 AND u.id = $2`,
    [firmId, entryId],
  );
  return rows[0] ? mapUdin(rows[0]) : null;
}

@Injectable()
export class PgPracticeOpsRepository implements PracticeOpsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async clientExists(firmId: UUID, clientId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `SELECT 1 FROM clients WHERE firm_id = $1 AND id = $2`,
        [firmId, clientId],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async caseExistsForClient(firmId: UUID, caseId: UUID, clientId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `SELECT 1 FROM tax_cases WHERE firm_id = $1 AND id = $2 AND client_id = $3`,
        [firmId, caseId, clientId],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async memberRole(firmId: UUID, userId: UUID): Promise<string | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ role_code: string }>(
        `SELECT role_code FROM firm_memberships WHERE firm_id = $1 AND user_id = $2`,
        [firmId, userId],
      );
      return rows[0]?.role_code ?? null;
    });
  }

  async listBillingEngagements(
    firmId: UUID,
    query: { clientId?: string; status?: string; cursor?: string; limit: number },
  ): Promise<BillingEngagementPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<BillingRow>(
        `SELECT ${BILLING_COLUMNS}
           FROM billing_engagements b
           JOIN clients c ON c.firm_id = b.firm_id AND c.id = b.client_id
          WHERE b.firm_id = $1
            AND ($2::uuid IS NULL OR b.client_id = $2::uuid)
            AND ($3::text IS NULL OR b.status = $3)
            AND ($4::timestamptz IS NULL OR (b.created_at, b.id) < ($4::timestamptz, $5::uuid))
          ORDER BY b.created_at DESC, b.id DESC
          LIMIT $6`,
        [
          firmId,
          query.clientId ?? null,
          query.status ?? null,
          cursor?.createdAt ?? null,
          cursor?.id ?? null,
          query.limit + 1,
        ],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        items: pageRows.map(mapBilling),
        nextCursor: hasMore && last ? encodeCursor(last.created_at_token, last.id) : null,
      };
    });
  }

  async findBillingEngagement(
    firmId: UUID,
    engagementId: UUID,
  ): Promise<BillingEngagementRecord | null> {
    return withTenant(this.pool, firmId, (client) =>
      selectBilling(client, firmId, engagementId),
    );
  }

  async insertBillingEngagement(input: BillingEngagementInsert): Promise<BillingEngagementRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO billing_engagements (
           firm_id, client_id, tax_case_id, engagement_scope, invoice_reference,
           quoted_amount, billed_amount, collected_amount, status, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
         RETURNING id`,
        [
          input.firmId,
          input.clientId,
          input.caseId,
          input.engagementScope,
          input.invoiceReference,
          input.quotedAmount,
          input.billedAmount,
          input.collectedAmount,
          input.status,
          input.actorId,
        ],
      );
      const inserted = rows[0];
      if (!inserted) throw new Error('Billing engagement insert returned no row');
      const record = await selectBilling(client, input.firmId, inserted.id);
      if (!record) throw new Error('Billing engagement vanished after insert');
      return record;
    });
  }

  async updateBillingEngagement(input: BillingEngagementUpdate): Promise<BillingEngagementRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.firmId, input.engagementId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };

      const simple: Array<[string, string]> = [
        ['caseId', 'tax_case_id'],
        ['engagementScope', 'engagement_scope'],
        ['invoiceReference', 'invoice_reference'],
        ['quotedAmount', 'quoted_amount'],
        ['billedAmount', 'billed_amount'],
        ['collectedAmount', 'collected_amount'],
        ['status', 'status'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      values.push(input.actorId);
      assignments.push(
        `updated_by = $${values.length}`,
        'updated_at = now()',
        'version = version + 1',
      );
      const { rowCount } = await client.query(
        `UPDATE billing_engagements
            SET ${assignments.join(', ')}
          WHERE firm_id = $1 AND id = $2 AND version = $3`,
        values,
      );
      if ((rowCount ?? 0) === 0) return null;
      return selectBilling(client, input.firmId, input.engagementId);
    });
  }

  async deleteBillingEngagement(
    firmId: UUID,
    engagementId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM billing_engagements WHERE firm_id = $1 AND id = $2 AND version = $3`,
        [firmId, engagementId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async listFilingRegister(
    firmId: UUID,
    query: { clientId?: string; cursor?: string; limit: number },
  ): Promise<FilingRegisterPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<FilingRegisterRow>(
        `SELECT
           fr.id AS filing_record_id, rp.id AS return_package_id, rp.package_version,
           tc.id AS case_id, c.id AS client_id, c.display_name AS client_name,
           ${MASKED_PAN} AS pan_masked,
           rp.form_code, fr.filing_status::text AS filing_status,
           fr.portal_acknowledgement_number, fr.submitted_at, fr.verified_at,
           fr.created_at, fr.created_at::text AS created_at_token
         FROM filing_records fr
         JOIN return_packages rp ON rp.id = fr.return_package_id
         JOIN tax_cases tc ON tc.id = rp.tax_case_id
         JOIN clients c ON c.firm_id = tc.firm_id AND c.id = tc.client_id
        WHERE tc.firm_id = $1
          AND ($2::uuid IS NULL OR tc.client_id = $2::uuid)
          AND ($3::timestamptz IS NULL OR (fr.created_at, fr.id) < ($3::timestamptz, $4::uuid))
        ORDER BY fr.created_at DESC, fr.id DESC
        LIMIT $5`,
        [firmId, query.clientId ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit + 1],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        items: pageRows.map(mapFilingRegister),
        nextCursor: hasMore && last ? encodeCursor(last.created_at_token, last.filing_record_id) : null,
      };
    });
  }

  async listUdinEntries(
    firmId: UUID,
    query: { clientId?: string; cursor?: string; limit: number },
  ): Promise<UdinEntryPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<UdinRow>(
        `SELECT ${UDIN_COLUMNS}
           FROM udin_entries u
           JOIN clients c ON c.firm_id = u.firm_id AND c.id = u.client_id
           JOIN app_users au ON au.id = u.partner_user_id
          WHERE u.firm_id = $1
            AND ($2::uuid IS NULL OR u.client_id = $2::uuid)
            AND ($3::timestamptz IS NULL OR (u.created_at, u.id) < ($3::timestamptz, $4::uuid))
          ORDER BY u.created_at DESC, u.id DESC
          LIMIT $5`,
        [firmId, query.clientId ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, query.limit + 1],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        items: pageRows.map(mapUdin),
        nextCursor: hasMore && last ? encodeCursor(last.created_at_token, last.id) : null,
      };
    });
  }

  async findUdinEntry(firmId: UUID, entryId: UUID): Promise<UdinEntryRecord | null> {
    return withTenant(this.pool, firmId, (client) => selectUdin(client, firmId, entryId));
  }

  async insertUdinEntry(input: UdinEntryInsert): Promise<UdinEntryRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO udin_entries (
           firm_id, client_id, tax_case_id, udin, audit_form, signed_on,
           partner_user_id, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
         RETURNING id`,
        [
          input.firmId,
          input.clientId,
          input.caseId,
          input.udin,
          input.auditForm,
          input.signedOn,
          input.partnerUserId,
          input.actorId,
        ],
      );
      const inserted = rows[0];
      if (!inserted) throw new Error('UDIN entry insert returned no row');
      const record = await selectUdin(client, input.firmId, inserted.id);
      if (!record) throw new Error('UDIN entry vanished after insert');
      return record;
    });
  }

  async updateUdinEntry(input: UdinEntryUpdate): Promise<UdinEntryRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.firmId, input.entryId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };

      const simple: Array<[string, string]> = [
        ['caseId', 'tax_case_id'],
        ['udin', 'udin'],
        ['auditForm', 'audit_form'],
        ['signedOn', 'signed_on'],
        ['partnerUserId', 'partner_user_id'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      values.push(input.actorId);
      assignments.push(
        `updated_by = $${values.length}`,
        'updated_at = now()',
        'version = version + 1',
      );
      const { rowCount } = await client.query(
        `UPDATE udin_entries
            SET ${assignments.join(', ')}
          WHERE firm_id = $1 AND id = $2 AND version = $3`,
        values,
      );
      if ((rowCount ?? 0) === 0) return null;
      return selectUdin(client, input.firmId, input.entryId);
    });
  }

  async deleteUdinEntry(firmId: UUID, entryId: UUID, expectedVersion: number): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM udin_entries WHERE firm_id = $1 AND id = $2 AND version = $3`,
        [firmId, entryId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }
}

/**
 * Practice Ops endpoints. Writes need admin:manage (ADMIN/PARTNER only; the
 * shared RBAC matrix has no dedicated billing permission yet — see the module
 * report). Reads need case:read, which every role including AUDITOR and
 * READ_ONLY holds, matching their existing visibility of client and case data.
 * Status fields record human actions; nothing here is transmitted (R11/R14).
 */
@Controller('practice-ops')
export class PracticeOpsController {
  constructor(private readonly practiceOps: PracticeOpsService) {}

  @Get('billing-engagements')
  @RequirePermission('case:read')
  async listBilling(
    @CurrentSession() session: ServerSession,
    @Query() query: unknown,
  ) {
    const filter = parse(BillingListQuery, query);
    return this.practiceOps.listBillingEngagements(actorOf(session), {
      ...(filter.clientId !== undefined ? { clientId: filter.clientId } : {}),
      ...(filter.status !== undefined ? { status: filter.status } : {}),
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Post('billing-engagements')
  @RequirePermission('admin:manage')
  async createBilling(
    @CurrentSession() session: ServerSession,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.practiceOps.createBillingEngagement(
      actorOf(session),
      parse(BillingEngagementCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/practice-ops/billing-engagements/${record.id}`);
    return versioned(record, response);
  }

  @Get('billing-engagements/:engagementId')
  @RequirePermission('case:read')
  async getBilling(
    @CurrentSession() session: ServerSession,
    @Param('engagementId') engagementId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.practiceOps.getBillingEngagement(actorOf(session), parse(Uuid, engagementId)),
      response,
    );
  }

  @Patch('billing-engagements/:engagementId')
  @RequirePermission('admin:manage')
  async updateBilling(
    @CurrentSession() session: ServerSession,
    @Param('engagementId') engagementId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.practiceOps.updateBillingEngagement(
      actorOf(session),
      parse(Uuid, engagementId),
      parse(BillingEngagementPatchSchema, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete('billing-engagements/:engagementId')
  @RequirePermission('admin:manage')
  async deleteBilling(
    @CurrentSession() session: ServerSession,
    @Param('engagementId') engagementId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.practiceOps.deleteBillingEngagement(
      actorOf(session),
      parse(Uuid, engagementId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }

  @Get('filing-register')
  @RequirePermission('case:read')
  async filingRegister(@CurrentSession() session: ServerSession, @Query() query: unknown) {
    const filter = parse(RegisterListQuery, query);
    return this.practiceOps.listFilingRegister(actorOf(session), {
      ...(filter.clientId !== undefined ? { clientId: filter.clientId } : {}),
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Get('udin-entries')
  @RequirePermission('case:read')
  async listUdin(@CurrentSession() session: ServerSession, @Query() query: unknown) {
    const filter = parse(RegisterListQuery, query);
    return this.practiceOps.listUdinEntries(actorOf(session), {
      ...(filter.clientId !== undefined ? { clientId: filter.clientId } : {}),
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Post('udin-entries')
  @RequirePermission('admin:manage')
  async createUdin(
    @CurrentSession() session: ServerSession,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.practiceOps.createUdinEntry(
      actorOf(session),
      parse(UdinEntryCreate, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/practice-ops/udin-entries/${record.id}`);
    return versioned(record, response);
  }

  @Get('udin-entries/:entryId')
  @RequirePermission('case:read')
  async getUdin(
    @CurrentSession() session: ServerSession,
    @Param('entryId') entryId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return versioned(
      await this.practiceOps.getUdinEntry(actorOf(session), parse(Uuid, entryId)),
      response,
    );
  }

  @Patch('udin-entries/:entryId')
  @RequirePermission('admin:manage')
  async updateUdin(
    @CurrentSession() session: ServerSession,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.practiceOps.updateUdinEntry(
      actorOf(session),
      parse(Uuid, entryId),
      parse(UdinEntryPatchSchema, body),
      versionOf(ifMatch),
    );
    return versioned(record, response);
  }

  @Delete('udin-entries/:entryId')
  @RequirePermission('admin:manage')
  async deleteUdin(
    @CurrentSession() session: ServerSession,
    @Param('entryId') entryId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    await this.practiceOps.deleteUdinEntry(
      actorOf(session),
      parse(Uuid, entryId),
      versionOf(ifMatch),
    );
    response.status(204).end();
  }
}

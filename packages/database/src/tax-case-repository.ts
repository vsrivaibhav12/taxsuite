import type { CasePurpose, CaseStatus, LawFramework, PeriodKind, UUID } from '@taxsuite/domain';
import {
  ServiceError,
  parseStoredCaseSetup,
  type CaseSetup,
  type NewTaxCaseRecord,
  type TaxCaseListQuery,
  type TaxCasePage,
  type TaxCasePatchRecord,
  type TaxCaseRecord,
  type TaxCaseRepository,
  type TaxPeriodRecord,
} from '@taxsuite/application';
import type { Pool, PoolClient } from 'pg';
import { withTenant } from './tenant';

interface TaxCaseRow {
  id: string;
  firm_id: string;
  client_id: string;
  tax_period_id: string;
  period_code: string;
  framework: LawFramework;
  purpose: CasePurpose;
  status: CaseStatus;
  itr_form_code: string | null;
  selected_regime_code: string | null;
  assigned_preparer_id: string | null;
  assigned_reviewer_id: string | null;
  case_reference: string | null;
  due_date: string | null;
  metadata_json: Record<string, unknown> | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  opened_at_token: string;
}

interface TaxPeriodRow {
  id: string;
  framework: LawFramework;
  period_kind: PeriodKind;
  period_code: string;
  period_start: string;
  period_end: string;
  assessment_year_label: string | null;
  tax_year_label: string | null;
  is_open_for_new_cases: boolean;
}

const CASE_COLUMNS = `
  c.id, c.firm_id, c.client_id, c.tax_period_id, p.period_code, p.framework,
  c.purpose, c.status, c.itr_form_code, c.selected_regime_code,
  c.assigned_preparer_id, c.assigned_reviewer_id, c.case_reference,
  c.due_date::text AS due_date, c.metadata_json, c.version, c.created_at, c.updated_at,
  c.opened_at::text AS opened_at_token
`;

const CASE_FROM = 'FROM tax_cases c JOIN tax_periods p ON p.id = c.tax_period_id';

function toIsoDate(value: string): string {
  return value.slice(0, 10);
}

function mapCase(row: TaxCaseRow): TaxCaseRecord {
  return {
    id: row.id,
    firmId: row.firm_id,
    clientId: row.client_id,
    taxPeriodId: row.tax_period_id,
    periodCode: row.period_code,
    framework: row.framework,
    purpose: row.purpose,
    status: row.status,
    itrFormCode: row.itr_form_code,
    selectedRegimeCode: row.selected_regime_code,
    assignedPreparerId: row.assigned_preparer_id,
    assignedReviewerId: row.assigned_reviewer_id,
    caseReference: row.case_reference,
    dueDate: row.due_date,
    caseSetup: parseStoredCaseSetup(row.metadata_json?.caseSetup),
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    openedAtToken: row.opened_at_token,
  };
}

function encodeCursor(openedAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ o: openedAt, i: id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { openedAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      o?: unknown;
      i?: unknown;
    };
    if (typeof parsed.o !== 'string' || typeof parsed.i !== 'string') throw new Error('shape');
    return { openedAt: parsed.o, id: parsed.i };
  } catch {
    throw new ServiceError('VALIDATION_FAILED', 'Invalid cursor', [
      { path: '/cursor', code: 'INVALID_VALUE', message: 'cursor is not valid' },
    ]);
  }
}

function isPgError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === code;
}

export class PgTaxCaseRepository implements TaxCaseRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: NewTaxCaseRecord): Promise<TaxCaseRecord> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO tax_cases (
             firm_id, client_id, tax_period_id, purpose,
             assigned_preparer_id, assigned_reviewer_id, metadata_json, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
           RETURNING id`,
          [
            input.firmId,
            input.clientId,
            input.taxPeriodId,
            input.purpose,
            input.assignedPreparerId,
            input.assignedReviewerId,
            JSON.stringify(input.caseSetup ? { caseSetup: input.caseSetup } : {}),
            input.createdBy,
          ],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error('Tax case insert returned no row');
        const created = await this.selectById(client, input.firmId, id);
        if (!created) throw new Error('Tax case was not readable after insert');
        return created;
      });
    } catch (error) {
      if (isPgError(error, '23505')) {
        throw new ServiceError(
          'CONFLICT',
          'A case already exists for this client, period and purpose',
        );
      }
      if (isPgError(error, '23503')) {
        throw new ServiceError(
          'NOT_FOUND',
          'A referenced client, period or user does not exist in this firm',
        );
      }
      throw error;
    }
  }

  async findById(firmId: UUID, caseId: UUID): Promise<TaxCaseRecord | null> {
    return withTenant(this.pool, firmId, (client) => this.selectById(client, firmId, caseId));
  }

  async list(firmId: UUID, query: TaxCaseListQuery): Promise<TaxCasePage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<TaxCaseRow>(
        `SELECT ${CASE_COLUMNS} ${CASE_FROM}
          WHERE c.firm_id = $1
            AND ($2::uuid IS NULL OR c.client_id = $2)
            AND ($3::text IS NULL OR p.period_code = $3)
            AND ($4::text IS NULL OR c.status = $4::case_status)
            AND ($5::timestamptz IS NULL OR (c.opened_at, c.id) < ($5::timestamptz, $6::uuid))
            AND ($7::uuid IS NULL OR (
                  ($8::text = 'either' AND (c.assigned_preparer_id = $7 OR c.assigned_reviewer_id = $7))
               OR ($8::text = 'preparer' AND c.assigned_preparer_id = $7)
               OR ($8::text = 'reviewer' AND c.assigned_reviewer_id = $7)
            ))
          ORDER BY c.opened_at DESC, c.id DESC
          LIMIT $9`,
        [
          firmId,
          query.clientId ?? null,
          query.periodCode ?? null,
          query.status ?? null,
          cursor?.openedAt ?? null,
          cursor?.id ?? null,
          query.assigneeId ?? null,
          query.assigneeRole ?? 'either',
          query.limit + 1,
        ],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        rows: pageRows.map(mapCase),
        nextCursor: hasMore && last ? encodeCursor(last.opened_at_token, last.id) : null,
      };
    });
  }

  async update(
    firmId: UUID,
    caseId: UUID,
    patch: TaxCasePatchRecord,
    expectedVersion: number,
  ): Promise<TaxCaseRecord | null> {
    const assignments: string[] = [];
    const values: unknown[] = [firmId, caseId, expectedVersion];
    const add = (column: string, value: unknown): void => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (patch.status !== undefined) add('status', patch.status);
    if (patch.itrFormCode !== undefined) add('itr_form_code', patch.itrFormCode);
    if (patch.selectedRegimeCode !== undefined) add('selected_regime_code', patch.selectedRegimeCode);
    if (patch.assignedPreparerId !== undefined) add('assigned_preparer_id', patch.assignedPreparerId);
    if (patch.assignedReviewerId !== undefined) add('assigned_reviewer_id', patch.assignedReviewerId);
    if (patch.dueDate !== undefined) add('due_date', patch.dueDate);
    const caseSetup = patch.caseSetup as CaseSetup | undefined;
    if (caseSetup !== undefined) {
      values.push(JSON.stringify(caseSetup));
      assignments.push(`metadata_json = jsonb_set(metadata_json, '{caseSetup}', $${values.length}::jsonb, true)`);
    }
    if (assignments.length === 0) return this.findById(firmId, caseId);

    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `UPDATE tax_cases
            SET ${assignments.join(', ')}, version = version + 1, updated_at = now()
          WHERE firm_id = $1 AND id = $2 AND version = $3
          RETURNING id`,
        values,
      );
      const id = rows[0]?.id;
      if (!id) return null;
      return this.selectById(client, firmId, id);
    });
  }

  async findPeriodByCode(periodCode: string): Promise<TaxPeriodRecord | null> {
    const { rows } = await this.pool.query<TaxPeriodRow>(
      `SELECT id, framework, period_kind, period_code, period_start::text AS period_start,
              period_end::text AS period_end,
              assessment_year_label, tax_year_label, is_open_for_new_cases
         FROM tax_periods
        WHERE period_code = $1`,
      [periodCode],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      framework: row.framework,
      periodKind: row.period_kind,
      periodCode: row.period_code,
      periodStart: toIsoDate(row.period_start),
      periodEnd: toIsoDate(row.period_end),
      assessmentYearLabel: row.assessment_year_label,
      taxYearLabel: row.tax_year_label,
      isOpenForNewCases: row.is_open_for_new_cases,
    };
  }

  async clientExists(firmId: UUID, clientId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query('SELECT 1 FROM clients WHERE firm_id = $1 AND id = $2', [
        firmId,
        clientId,
      ]);
      return rows.length > 0;
    });
  }

  async hasActiveMembership(firmId: UUID, userId: UUID, roles: readonly string[]): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query(
        `SELECT 1
           FROM firm_memberships
          WHERE firm_id = $1 AND user_id = $2 AND is_active AND role_code = ANY($3::text[])`,
        [firmId, userId, [...roles]],
      );
      return rows.length > 0;
    });
  }

  private async selectById(
    client: PoolClient,
    firmId: string,
    caseId: string,
  ): Promise<TaxCaseRecord | null> {
    const { rows } = await client.query<TaxCaseRow>(
      `SELECT ${CASE_COLUMNS} ${CASE_FROM} WHERE c.firm_id = $1 AND c.id = $2`,
      [firmId, caseId],
    );
    const row = rows[0];
    return row ? mapCase(row) : null;
  }
}

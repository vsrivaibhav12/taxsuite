import type {
  TdsCrossYearCreateInput,
  TdsCrossYearRecord,
  TdsCrossYearRepository,
  TdsCrossYearStatus,
  TdsCrossYearView,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface Row {
  id: string;
  client_id: string;
  origin_tax_case_id: string;
  deducted_period_code: string;
  claimable_period_code: string;
  deductor_tan: string;
  deductor_name: string;
  section_code: string;
  amount_deducted: string;
  reason: string;
  rule_basis: string;
  status: TdsCrossYearStatus;
  claimed_tax_case_id: string | null;
  claimed_tax_credit_id: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, client_id, origin_tax_case_id, deducted_period_code, claimable_period_code,
  deductor_tan, deductor_name, section_code, amount_deducted::text AS amount_deducted, reason,
  rule_basis, status, claimed_tax_case_id, claimed_tax_credit_id, version, created_at, updated_at`;

function map(row: Row): TdsCrossYearRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    originCaseId: row.origin_tax_case_id,
    deductedPeriodCode: row.deducted_period_code,
    claimablePeriodCode: row.claimable_period_code,
    deductorTan: row.deductor_tan,
    deductorName: row.deductor_name,
    sectionCode: row.section_code,
    amountDeducted: row.amount_deducted,
    reason: row.reason,
    ruleBasis: row.rule_basis,
    status: row.status,
    claimedCaseId: row.claimed_tax_case_id,
    claimedTaxCreditId: row.claimed_tax_credit_id,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function correlation(value?: string): string | undefined {
  return value && UUID_PATTERN.test(value) ? value : undefined;
}

function summary(record: TdsCrossYearRecord): Record<string, unknown> {
  // Amounts and the TAN are tax data, not secrets; the deductor name is left out of the audit row.
  return {
    status: record.status,
    deductedPeriodCode: record.deductedPeriodCode,
    claimablePeriodCode: record.claimablePeriodCode,
    sectionCode: record.sectionCode,
    amountDeducted: record.amountDeducted,
    version: record.version,
  };
}

export class PgTdsCrossYearRepository implements TdsCrossYearRepository {
  constructor(private readonly pool: Pool) {}

  async insert(input: {
    firmId: UUID;
    clientId: UUID;
    originCaseId: UUID;
    deductedPeriodCode: string;
    input: TdsCrossYearCreateInput;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TdsCrossYearRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<Row>(
        `INSERT INTO tds_cross_year_credits (
           firm_id, client_id, origin_tax_case_id, deducted_period_code, claimable_period_code,
           deductor_tan, deductor_name, section_code, amount_deducted, reason, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
         RETURNING ${COLUMNS}`,
        [
          input.firmId,
          input.clientId,
          input.originCaseId,
          input.deductedPeriodCode,
          input.input.claimablePeriodCode,
          input.input.deductorTan,
          input.input.deductorName,
          input.input.sectionCode,
          input.input.amountDeducted,
          input.input.reason,
          input.actorId,
        ],
      );
      const created = map(rows[0] as Row);
      const corr = correlation(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.originCaseId,
        entityType: 'TDS_CROSS_YEAR_CREDIT',
        entityId: created.id,
        actionCode: 'CREATE',
        after: summary(created),
        ...(corr !== undefined ? { correlationId: corr } : {}),
      });
      return created;
    });
  }

  async list(
    firmId: UUID,
    clientId: UUID,
    caseId: UUID,
    periodCode: string,
  ): Promise<TdsCrossYearView> {
    return withTenant(this.pool, firmId, async (client) => {
      const deferred = await client.query<Row>(
        `SELECT ${COLUMNS} FROM tds_cross_year_credits
          WHERE firm_id = $1 AND origin_tax_case_id = $2
          ORDER BY created_at ASC, id ASC`,
        [firmId, caseId],
      );
      const incoming = await client.query<Row>(
        `SELECT ${COLUMNS} FROM tds_cross_year_credits
          WHERE firm_id = $1 AND client_id = $2 AND claimable_period_code = $3
            AND origin_tax_case_id <> $4
          ORDER BY created_at ASC, id ASC`,
        [firmId, clientId, periodCode, caseId],
      );
      return { deferred: deferred.rows.map(map), incoming: incoming.rows.map(map) };
    });
  }

  async findById(firmId: UUID, entryId: UUID): Promise<TdsCrossYearRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM tds_cross_year_credits WHERE firm_id = $1 AND id = $2`,
        [firmId, entryId],
      );
      return rows[0] ? map(rows[0]) : null;
    });
  }

  async update(input: {
    firmId: UUID;
    entryId: UUID;
    expectedVersion: number;
    status: 'CLAIMED' | 'WITHDRAWN';
    claimedCaseId: UUID | null;
    claimedTaxCreditId: UUID | null;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TdsCrossYearRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<Row>(
        `UPDATE tds_cross_year_credits
            SET status = $4, claimed_tax_case_id = $5, claimed_tax_credit_id = $6,
                version = version + 1, updated_by = $7
          WHERE firm_id = $1 AND id = $2 AND version = $3 AND status = 'OPEN'
          RETURNING ${COLUMNS}`,
        [
          input.firmId,
          input.entryId,
          input.expectedVersion,
          input.status,
          input.claimedCaseId,
          input.claimedTaxCreditId,
          input.actorId,
        ],
      );
      const updated = rows[0] ? map(rows[0]) : null;
      if (!updated) return null;
      const corr = correlation(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.claimedCaseId ?? updated.originCaseId,
        entityType: 'TDS_CROSS_YEAR_CREDIT',
        entityId: updated.id,
        actionCode: input.status === 'CLAIMED' ? 'CLAIM' : 'WITHDRAW',
        after: summary(updated),
        ...(corr !== undefined ? { correlationId: corr } : {}),
      });
      return updated;
    });
  }
}

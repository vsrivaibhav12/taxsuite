import {
  CaseAutoAdvanceService,
  type AutoAdvanceDecision,
  type AutoAdvanceFacts,
  type CaseAutoAdvanceStore,
  type CaseChangeHook,
  type FirmExpressPolicy,
  type FirmExpressPolicyRepository,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

/** Reads the collecting facts for one case and performs the single guarded status write. */
export class PgCaseAutoAdvanceStore implements CaseAutoAdvanceStore {
  constructor(private readonly pool: Pool) {}

  async readFacts(firmId: UUID, caseId: UUID): Promise<AutoAdvanceFacts | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const taxCase = await client.query<{ status: string }>(
        `SELECT status::text AS status FROM tax_cases WHERE firm_id = $1 AND id = $2`,
        [firmId, caseId],
      );
      const status = taxCase.rows[0]?.status;
      if (!status) return null;
      const documents = await client.query<{ status: string; scan_status: string }>(
        `SELECT status::text AS status, scan_status
           FROM source_documents WHERE firm_id = $1 AND tax_case_id = $2`,
        [firmId, caseId],
      );
      // Only each document's latest extraction run counts; a replayed run supersedes older ones.
      const pending = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
           FROM extracted_facts f
           JOIN document_extraction_runs r ON r.id = f.extraction_run_id
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE d.firm_id = $1 AND d.tax_case_id = $2
            AND d.status::text NOT IN ('REJECTED', 'ARCHIVED')
            AND f.review_state = 'PENDING'
            AND r.id = (
              SELECT r2.id FROM document_extraction_runs r2
               WHERE r2.source_document_id = d.id
               ORDER BY r2.created_at DESC, r2.id DESC LIMIT 1)`,
        [firmId, caseId],
      );
      const proposed = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM tax_facts WHERE tax_case_id = $1 AND status = 'PROPOSED'`,
        [caseId],
      );
      return {
        caseStatus: status,
        documents: documents.rows.map((row) => ({
          status: row.status,
          scanStatus: row.scan_status,
        })),
        pendingExtractedFactCount: Number(pending.rows[0]?.n ?? Number.NaN),
        proposedTaxFactCount: Number(proposed.rows[0]?.n ?? Number.NaN),
      };
    });
  }

  async advance(input: {
    firmId: UUID;
    caseId: UUID;
    actorId: UUID | null;
    decision: AutoAdvanceDecision;
    trigger: string;
  }): Promise<boolean> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const moved = await client.query(
        `UPDATE tax_cases
            SET status = 'PROCESSING', version = version + 1, updated_at = now()
          WHERE firm_id = $1 AND id = $2 AND status = 'COLLECTING'`,
        [input.firmId, input.caseId],
      );
      if ((moved.rowCount ?? 0) === 0) return false;
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'tax_case',
        entityId: input.caseId,
        actionCode: 'CASE_AUTO_ADVANCED',
        before: { status: 'COLLECTING' },
        after: { status: 'PROCESSING' },
        reason: `COLLECTING_COMPLETE:${input.trigger}`,
      });
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'tax_case',
        entityId: input.caseId,
        actionCode: 'CASE_AUTO_ADVANCE_EVIDENCE',
        after: { code: input.decision.code, evidence: input.decision.evidence },
      });
      return true;
    });
  }
}

interface PolicyRow {
  firm_id: string;
  express_mode_enabled: boolean;
  express_income_limit: string | null;
  version: number;
  updated_at: Date;
}

function mapPolicy(row: PolicyRow): FirmExpressPolicy {
  return {
    firmId: row.firm_id,
    expressModeEnabled: row.express_mode_enabled,
    expressIncomeLimit: row.express_income_limit,
    version: row.version,
    persisted: true,
    updatedAt: row.updated_at.toISOString(),
  };
}

const POLICY_COLUMNS = `firm_id, express_mode_enabled, express_income_limit::text AS express_income_limit,
  version, updated_at`;

export class PgFirmExpressPolicyRepository implements FirmExpressPolicyRepository {
  constructor(private readonly pool: Pool) {}

  async find(firmId: UUID): Promise<FirmExpressPolicy | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<PolicyRow>(
        `SELECT ${POLICY_COLUMNS} FROM firm_express_policy WHERE firm_id = $1`,
        [firmId],
      );
      return rows[0] ? mapPolicy(rows[0]) : null;
    });
  }

  async save(input: {
    firmId: UUID;
    actorId: UUID;
    expressModeEnabled: boolean;
    expressIncomeLimit: string | null;
    expectedVersion: number | null;
  }): Promise<FirmExpressPolicy | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      if (input.expectedVersion === null) {
        const { rows } = await client.query<PolicyRow>(
          `INSERT INTO firm_express_policy
             (firm_id, express_mode_enabled, express_income_limit, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $4)
           ON CONFLICT (firm_id) DO NOTHING
           RETURNING ${POLICY_COLUMNS}`,
          [input.firmId, input.expressModeEnabled, input.expressIncomeLimit, input.actorId],
        );
        return rows[0] ? mapPolicy(rows[0]) : null;
      }
      const { rows } = await client.query<PolicyRow>(
        `UPDATE firm_express_policy
            SET express_mode_enabled = $2, express_income_limit = $3, updated_by = $4,
                version = version + 1
          WHERE firm_id = $1 AND version = $5
          RETURNING ${POLICY_COLUMNS}`,
        [
          input.firmId,
          input.expressModeEnabled,
          input.expressIncomeLimit,
          input.actorId,
          input.expectedVersion,
        ],
      );
      return rows[0] ? mapPolicy(rows[0]) : null;
    });
  }
}

/** The hook the services call after a change that can complete collecting. Never rejects. */
export function createCaseAutoAdvanceHook(pool: Pool): CaseChangeHook {
  const service = new CaseAutoAdvanceService(new PgCaseAutoAdvanceStore(pool));
  return async (firmId, caseId, actorId, trigger) => {
    await service.check(firmId, caseId, actorId, trigger);
  };
}

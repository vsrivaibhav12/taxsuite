import type {
  PortalArtifactPatch,
  PortalFetchArtifactRecord,
  PortalFetchCaseContext,
  PortalFetchRepository,
  PortalFetchRunRecord,
  PortalRunState,
} from '@taxsuite/application';
import type { Pool, PoolClient } from 'pg';
import { withTenant } from './tenant';

interface RunRow {
  id: string;
  tax_case_id: string;
  client_id: string;
  authentication_mode: PortalFetchRunRecord['authenticationMode'];
  period_code: string;
  assessment_year: string;
  financial_year: string;
  state: PortalRunState;
  authorisation_reference: string;
  requested_by: string;
  version: number;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  updated_at: Date;
}

interface ArtifactRow {
  id: string;
  portal_fetch_run_id: string;
  artifact_kind: PortalFetchArtifactRecord['kind'];
  fetch_status: PortalFetchArtifactRecord['fetchStatus'];
  ingestion_status: PortalFetchArtifactRecord['ingestionStatus'];
  portal_reference_id: string | null;
  original_document_id: string | null;
  derivative_document_id: string | null;
  original_sha256: string | null;
  user_action_code: string | null;
  error_code: string | null;
  attempt_count: number;
  retrieved_at: Date | null;
  version: number;
}

const RUN_COLUMNS = `
  id, tax_case_id, client_id, authentication_mode, period_code, assessment_year,
  financial_year, state, authorisation_reference, requested_by, version,
  created_at, started_at, completed_at, updated_at
`;
const ARTIFACT_COLUMNS = `
  id, portal_fetch_run_id, artifact_kind, fetch_status, ingestion_status,
  portal_reference_id, original_document_id, derivative_document_id, original_sha256,
  user_action_code, error_code, attempt_count, retrieved_at, version
`;

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function mapArtifact(row: ArtifactRow): PortalFetchArtifactRecord {
  return {
    id: row.id,
    runId: row.portal_fetch_run_id,
    kind: row.artifact_kind,
    fetchStatus: row.fetch_status,
    ingestionStatus: row.ingestion_status,
    portalReferenceId: row.portal_reference_id,
    originalDocumentId: row.original_document_id,
    derivativeDocumentId: row.derivative_document_id,
    originalSha256: row.original_sha256,
    userActionCode: row.user_action_code,
    errorCode: row.error_code,
    attemptCount: row.attempt_count,
    retrievedAt: iso(row.retrieved_at),
    version: row.version,
  };
}

function mapRun(row: RunRow, artifacts: PortalFetchArtifactRecord[]): PortalFetchRunRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    clientId: row.client_id,
    authenticationMode: row.authentication_mode,
    periodCode: row.period_code,
    assessmentYear: row.assessment_year,
    financialYear: row.financial_year,
    state: row.state,
    authorisationReference: row.authorisation_reference,
    requestedBy: row.requested_by,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
    updatedAt: row.updated_at.toISOString(),
    artifacts,
  };
}

export class PgPortalFetchRepository implements PortalFetchRepository {
  constructor(private readonly pool: Pool) {}

  async findCase(firmId: string, caseId: string): Promise<PortalFetchCaseContext | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<PortalFetchCaseContext & { assessment_year_label: string | null }>(
        `SELECT c.id, c.client_id AS "clientId", p.framework, c.status,
                p.period_code AS "periodCode", p.period_start::text AS "periodStart",
                p.period_end::text AS "periodEnd", p.assessment_year_label
           FROM tax_cases c
           JOIN tax_periods p ON p.id = c.tax_period_id
          WHERE c.firm_id = $1 AND c.id = $2`,
        [firmId, caseId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        clientId: row.clientId,
        framework: row.framework,
        status: row.status,
        periodCode: row.periodCode,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        assessmentYearLabel: row.assessment_year_label,
      };
    });
  }

  private async runWithArtifacts(
    client: PoolClient,
    row: RunRow,
  ): Promise<PortalFetchRunRecord> {
    const { rows } = await client.query<ArtifactRow>(
      `SELECT ${ARTIFACT_COLUMNS} FROM portal_fetch_artifacts
        WHERE portal_fetch_run_id = $1 ORDER BY created_at, id`,
      [row.id],
    );
    return mapRun(row, rows.map(mapArtifact));
  }

  private async findRunWithClient(
    client: PoolClient,
    firmId: string,
    runId: string,
  ): Promise<PortalFetchRunRecord | null> {
    const { rows } = await client.query<RunRow>(
      `SELECT ${RUN_COLUMNS} FROM portal_fetch_runs WHERE firm_id = $1 AND id = $2`,
      [firmId, runId],
    );
    return rows[0] ? this.runWithArtifacts(client, rows[0]) : null;
  }

  async createRun(
    input: Parameters<PortalFetchRepository['createRun']>[0],
  ): Promise<PortalFetchRunRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<RunRow>(
        `INSERT INTO portal_fetch_runs (
           firm_id, tax_case_id, client_id, authentication_mode, period_code,
           assessment_year, financial_year, authorisation_reference, idempotency_key, requested_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING ${RUN_COLUMNS}`,
        [
          input.firmId,
          input.caseId,
          input.clientId,
          input.authenticationMode,
          input.periodCode,
          input.assessmentYear,
          input.financialYear,
          input.authorisationReference,
          input.idempotencyKey,
          input.requestedBy,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Portal fetch run insert returned no row');
      for (const kind of input.artifactKinds) {
        await client.query(
          `INSERT INTO portal_fetch_artifacts (portal_fetch_run_id, firm_id, tax_case_id, artifact_kind)
           VALUES ($1,$2,$3,$4)`,
          [row.id, input.firmId, input.caseId, kind],
        );
      }
      return this.runWithArtifacts(client, row);
    });
  }

  async findRunByIdempotencyKey(firmId: string, key: string): Promise<PortalFetchRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM portal_fetch_runs WHERE firm_id = $1 AND idempotency_key = $2`,
        [firmId, key],
      );
      return rows[0] ? this.findRunWithClient(client, firmId, rows[0].id) : null;
    });
  }

  async findRun(firmId: string, runId: string): Promise<PortalFetchRunRecord | null> {
    return withTenant(this.pool, firmId, (client) =>
      this.findRunWithClient(client, firmId, runId),
    );
  }

  async listRuns(firmId: string, caseId: string): Promise<PortalFetchRunRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM portal_fetch_runs
          WHERE firm_id = $1 AND tax_case_id = $2 ORDER BY created_at DESC, id DESC`,
        [firmId, caseId],
      );
      return Promise.all(rows.map((row) => this.runWithArtifacts(client, row)));
    });
  }

  async findArtifact(firmId: string, artifactId: string): Promise<PortalFetchRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ portal_fetch_run_id: string }>(
        `SELECT portal_fetch_run_id FROM portal_fetch_artifacts
          WHERE firm_id = $1 AND id = $2`,
        [firmId, artifactId],
      );
      return rows[0]
        ? this.findRunWithClient(client, firmId, rows[0].portal_fetch_run_id)
        : null;
    });
  }

  async updateRun(
    firmId: string,
    runId: string,
    patch: { state?: PortalRunState; startedAt?: string | null; completedAt?: string | null },
  ): Promise<PortalFetchRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const assignments = ['version = version + 1'];
      const values: unknown[] = [];
      const add = (sql: string, value: unknown) => {
        values.push(value);
        assignments.push(`${sql} $${values.length}`);
      };
      if (patch.state !== undefined) add('state =', patch.state);
      if (patch.startedAt !== undefined) add('started_at =', patch.startedAt);
      if (patch.completedAt !== undefined) add('completed_at =', patch.completedAt);
      values.push(firmId, runId);
      await client.query(
        `UPDATE portal_fetch_runs SET ${assignments.join(', ')}
          WHERE firm_id = $${values.length - 1} AND id = $${values.length}`,
        values,
      );
      return this.findRunWithClient(client, firmId, runId);
    });
  }

  async updateArtifact(
    firmId: string,
    artifactId: string,
    patch: PortalArtifactPatch,
  ): Promise<PortalFetchRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const columns: Array<[keyof PortalArtifactPatch, string]> = [
        ['fetchStatus', 'fetch_status'],
        ['ingestionStatus', 'ingestion_status'],
        ['portalReferenceId', 'portal_reference_id'],
        ['originalDocumentId', 'original_document_id'],
        ['derivativeDocumentId', 'derivative_document_id'],
        ['originalSha256', 'original_sha256'],
        ['userActionCode', 'user_action_code'],
        ['errorCode', 'error_code'],
        ['attemptCount', 'attempt_count'],
        ['retrievedAt', 'retrieved_at'],
      ];
      const assignments = ['version = version + 1'];
      const values: unknown[] = [];
      for (const [key, column] of columns) {
        if (patch[key] !== undefined) {
          values.push(patch[key]);
          assignments.push(`${column} = $${values.length}`);
        }
      }
      values.push(firmId, artifactId);
      const { rows } = await client.query<{ portal_fetch_run_id: string }>(
        `UPDATE portal_fetch_artifacts SET ${assignments.join(', ')}
          WHERE firm_id = $${values.length - 1} AND id = $${values.length}
          RETURNING portal_fetch_run_id`,
        values,
      );
      return rows[0]
        ? this.findRunWithClient(client, firmId, rows[0].portal_fetch_run_id)
        : null;
    });
  }
}

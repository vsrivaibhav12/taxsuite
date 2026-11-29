import {
  ServiceError,
  type CalculationApprovalRecord,
  type CalculationRunRecord,
  type CalculationRunSummaryRecord,
  type ComputationRepository,
  type NewCalculationApproval,
  type NewCalculationRun,
  type StoredComputationResult,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface RunRow {
  id: string;
  tax_case_id: string;
  run_sequence: number;
  rule_release_id: string | null;
  release_code: string;
  release_sha256: string;
  release_kind: CalculationRunRecord['releaseKind'];
  result_status: CalculationRunRecord['resultStatus'];
  engine_version: string;
  computation_mode: CalculationRunRecord['computationMode'];
  snapshot_id: string;
  snapshot_sha256: string;
  framework: CalculationRunRecord['framework'];
  period_code: string;
  computation_status: CalculationRunRecord['status'];
  input_snapshot: unknown;
  input_sha256: string;
  output_snapshot: StoredComputationResult | null;
  output_sha256: string;
  warning_count: number;
  error_count: number;
  computed_at: Date;
  created_by: string | null;
  created_at: Date;
  superseded_by_id: string | null;
}

interface ApprovalRow {
  id: string;
  calculation_run_id: string;
  tax_case_id: string;
  approval_kind: CalculationApprovalRecord['approvalKind'];
  decision: CalculationApprovalRecord['decision'];
  approver_id: string;
  snapshot_sha256: string;
  release_sha256: string;
  output_sha256: string;
  decision_note: string;
  decided_at: Date;
  invalidated_at: Date | null;
  invalidation_reason: string | null;
}

const RUN_COLUMNS = `
  id, tax_case_id, run_sequence, rule_release_id, release_code, release_sha256,
  release_kind, result_status, engine_version, computation_mode, snapshot_id,
  snapshot_sha256, framework, period_code, computation_status, input_snapshot,
  input_sha256, output_snapshot, output_sha256, warning_count, error_count,
  computed_at, created_by, created_at, superseded_by_id
`;

const RUN_SUMMARY_COLUMNS = RUN_COLUMNS.replace('input_snapshot,', '');

const APPROVAL_COLUMNS = `
  id, calculation_run_id, tax_case_id, approval_kind, decision, approver_id,
  snapshot_sha256, release_sha256, output_sha256, decision_note, decided_at,
  invalidated_at, invalidation_reason
`;

export class PgComputationRepository implements ComputationRepository {
  constructor(private readonly pool: Pool) {}

  async findRun(
    firmId: UUID,
    caseId: UUID,
    runId: UUID,
  ): Promise<CalculationRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM calculation_runs WHERE tax_case_id = $1 AND id = $2`,
        [caseId, runId],
      );
      return rows[0] ? mapRun(rows[0]) : null;
    });
  }

  async findRunByRequestKey(
    firmId: UUID,
    caseId: UUID,
    requestKey: string,
  ): Promise<CalculationRunRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<RunRow>(
        `SELECT ${RUN_COLUMNS} FROM calculation_runs WHERE tax_case_id = $1 AND request_key = $2`,
        [caseId, requestKey],
      );
      return rows[0] ? mapRun(rows[0]) : null;
    });
  }

  async listRuns(
    firmId: UUID,
    caseId: UUID,
    limit: number,
  ): Promise<CalculationRunSummaryRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<Omit<RunRow, 'input_snapshot'>>(
        `SELECT ${RUN_SUMMARY_COLUMNS} FROM calculation_runs
          WHERE tax_case_id = $1
          ORDER BY run_sequence DESC
          LIMIT $2`,
        [caseId, limit],
      );
      return rows.map(mapRunSummary);
    });
  }

  async insertRun(input: NewCalculationRun): Promise<CalculationRunRecord> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        await client.query('SELECT id FROM tax_cases WHERE id = $1 AND firm_id = $2 FOR UPDATE', [
          input.caseId,
          input.firmId,
        ]);
        const sequence = await client.query<{ next: number }>(
          `SELECT COALESCE(MAX(run_sequence), 0) + 1 AS next
             FROM calculation_runs WHERE tax_case_id = $1`,
          [input.caseId],
        );
        const runSequence = sequence.rows[0]?.next;
        if (!runSequence) throw new Error('could not allocate a calculation run sequence');

        const { rows } = await client.query<RunRow>(
          `INSERT INTO calculation_runs (
             tax_case_id, rule_release_id, release_code, release_sha256, release_kind,
             result_status, engine_version, computation_mode, snapshot_id, snapshot_sha256,
             framework, period_code, input_snapshot, input_sha256, output_snapshot,
             output_sha256, computation_status, warning_count, error_count, run_sequence,
             request_key, computed_at, created_by
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23
           )
           RETURNING ${RUN_COLUMNS}`,
          [
            input.caseId,
            input.ruleReleaseId,
            input.releaseCode,
            input.releaseSha256,
            input.releaseKind,
            input.resultStatus,
            input.engineVersion,
            input.computationMode,
            input.snapshotId,
            input.snapshotSha256,
            input.framework,
            input.periodCode,
            JSON.stringify(input.inputSnapshot),
            input.inputSha256,
            JSON.stringify(input.outputSnapshot),
            input.outputSha256,
            input.status,
            input.warningCount,
            input.errorCount,
            runSequence,
            input.requestKey,
            input.computedAt,
            input.createdBy,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('calculation run insert returned no row');
        return mapRun(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await this.findRunByRequestKey(
          input.firmId,
          input.caseId,
          input.requestKey,
        );
        if (existing) return existing;
      }
      throw error;
    }
  }

  async listApprovals(
    firmId: UUID,
    caseId: UUID,
    runId: UUID,
  ): Promise<CalculationApprovalRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ApprovalRow>(
        `SELECT ${APPROVAL_COLUMNS} FROM calculation_approvals
          WHERE tax_case_id = $1 AND calculation_run_id = $2
          ORDER BY decided_at DESC`,
        [caseId, runId],
      );
      return rows.map(mapApproval);
    });
  }

  async listApprovalsForRuns(
    firmId: UUID,
    caseId: UUID,
    runIds: readonly UUID[],
  ): Promise<Map<UUID, CalculationApprovalRecord[]>> {
    const byRun = new Map<UUID, CalculationApprovalRecord[]>();
    if (runIds.length === 0) return byRun;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ApprovalRow>(
        `SELECT ${APPROVAL_COLUMNS} FROM calculation_approvals
          WHERE tax_case_id = $1 AND calculation_run_id = ANY($2::uuid[])
          ORDER BY decided_at DESC`,
        [caseId, [...runIds]],
      );
      for (const row of rows) {
        const approval = mapApproval(row);
        const list = byRun.get(approval.calculationRunId);
        if (list) list.push(approval);
        else byRun.set(approval.calculationRunId, [approval]);
      }
      return byRun;
    });
  }

  async insertApproval(input: NewCalculationApproval): Promise<CalculationApprovalRecord> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const { rows } = await client.query<ApprovalRow>(
          `INSERT INTO calculation_approvals (
             calculation_run_id, tax_case_id, approval_kind, decision, approver_id,
             snapshot_sha256, release_sha256, output_sha256, decision_note
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           RETURNING ${APPROVAL_COLUMNS}`,
          [
            input.calculationRunId,
            input.caseId,
            input.approvalKind,
            input.decision,
            input.approverId,
            input.snapshotSha256,
            input.releaseSha256,
            input.outputSha256,
            input.decisionNote,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('calculation approval insert returned no row');
        return mapApproval(row);
      });
    } catch (error) {
      if (isRaisedException(error)) {
        throw new ServiceError('CONFLICT', error.message);
      }
      throw error;
    }
  }
}

function mapRunSummary(row: Omit<RunRow, 'input_snapshot'>): CalculationRunSummaryRecord {
  const { inputSnapshot: _omitted, ...summary } = mapRun({ ...row, input_snapshot: null });
  return summary;
}

function mapRun(row: RunRow): CalculationRunRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    runSequence: row.run_sequence,
    ruleReleaseId: row.rule_release_id,
    releaseCode: row.release_code,
    releaseSha256: row.release_sha256,
    releaseKind: row.release_kind,
    resultStatus: row.result_status,
    engineVersion: row.engine_version,
    computationMode: row.computation_mode,
    snapshotId: row.snapshot_id,
    snapshotSha256: row.snapshot_sha256,
    framework: row.framework,
    periodCode: row.period_code,
    status: row.computation_status,
    inputSnapshot: row.input_snapshot,
    inputSha256: row.input_sha256,
    outputSnapshot: row.output_snapshot,
    outputSha256: row.output_sha256,
    warningCount: row.warning_count,
    errorCount: row.error_count,
    computedAt: toIso(row.computed_at),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    supersededByRunId: row.superseded_by_id,
  };
}

function mapApproval(row: ApprovalRow): CalculationApprovalRecord {
  return {
    id: row.id,
    calculationRunId: row.calculation_run_id,
    caseId: row.tax_case_id,
    approvalKind: row.approval_kind,
    decision: row.decision,
    approverId: row.approver_id,
    snapshotSha256: row.snapshot_sha256,
    releaseSha256: row.release_sha256,
    outputSha256: row.output_sha256,
    decisionNote: row.decision_note,
    decidedAt: toIso(row.decided_at),
    invalidatedAt: row.invalidated_at ? toIso(row.invalidated_at) : null,
    invalidationReason: row.invalidation_reason,
  };
}

function toIso(value: Date): string {
  return value.toISOString();
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

interface RaisedException {
  code?: string;
  message: string;
}

function isRaisedException(error: unknown): error is RaisedException {
  return typeof error === 'object' && error !== null && (error as RaisedException).code === 'P0001';
}

import type { UUID } from '@taxsuite/domain';
import {
  AUDIT_ACTIONS,
  ServiceError,
  type NewReturnPackage,
  type NewReturnReview,
  type ReturnPackageRecord,
  type ReturnPackageRepository,
  type ReturnReviewRecord,
} from '@taxsuite/application';
import type { Pool, PoolClient } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

interface PackageRow {
  id: string;
  tax_case_id: string;
  calculation_run_id: string;
  package_version: number;
  package_kind: ReturnPackageRecord['packageKind'];
  form_code: string;
  adapter_version: string;
  schema_pin_id: string;
  schema_version: string;
  schema_sha256: string;
  schema_approval_status: ReturnPackageRecord['schemaApprovalStatus'];
  calculation_output_sha256: string;
  result_status: ReturnPackageRecord['resultStatus'];
  payload_sha256: string;
  payload_ciphertext: string;
  key_id: string;
  mapping: unknown;
  validation_issue_count: number;
  identity_included: boolean;
  created_by: string | null;
  created_at: Date;
  latest_version: number;
}

const COLUMNS = `
  p.id, p.tax_case_id, p.calculation_run_id, p.package_version, p.package_kind,
  p.form_code, p.adapter_version, p.schema_pin_id, p.schema_version, p.schema_sha256,
  p.schema_approval_status, p.calculation_output_sha256, p.result_status,
  p.payload_sha256, p.payload_ciphertext, p.key_id, p.mapping,
  p.validation_issue_count, p.identity_included, p.created_by, p.created_at,
  (SELECT max(n.package_version) FROM return_packages n
     WHERE n.tax_case_id = p.tax_case_id) AS latest_version
`;

function map(row: PackageRow): ReturnPackageRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    calculationRunId: row.calculation_run_id,
    packageVersion: row.package_version,
    packageKind: row.package_kind,
    formCode: row.form_code,
    adapterVersion: row.adapter_version,
    schemaPinId: row.schema_pin_id,
    schemaVersion: row.schema_version,
    schemaSha256: row.schema_sha256,
    schemaApprovalStatus: row.schema_approval_status,
    calculationOutputSha256: row.calculation_output_sha256,
    resultStatus: row.result_status,
    payloadSha256: row.payload_sha256,
    payloadCiphertext: row.payload_ciphertext,
    keyId: row.key_id,
    mapping: row.mapping,
    validationIssueCount: row.validation_issue_count,
    identityIncluded: row.identity_included,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    latestVersion: row.latest_version,
  };
}

interface ReviewRow {
  id: string;
  return_package_id: string;
  reviewer_id: string;
  approval_status: ReturnReviewRecord['decision'];
  approval_kind: ReturnReviewRecord['approvalKind'];
  decision_note: string;
  payload_sha256: string;
  decided_at: Date;
}

const REVIEW_COLUMNS = `
  r.id, r.return_package_id, r.reviewer_id, r.approval_status::text AS approval_status,
  r.approval_kind, r.decision_note, r.payload_sha256, r.decided_at
`;

function mapReview(row: ReviewRow): ReturnReviewRecord {
  return {
    id: row.id,
    packageId: row.return_package_id,
    reviewerId: row.reviewer_id,
    decision: row.approval_status,
    approvalKind: row.approval_kind,
    note: row.decision_note,
    payloadSha256: row.payload_sha256,
    decidedAt: row.decided_at.toISOString(),
  };
}

async function caseInFirm(client: PoolClient, firmId: UUID, caseId: UUID): Promise<boolean> {
  const { rowCount } = await client.query('SELECT 1 FROM tax_cases WHERE id = $1 AND firm_id = $2', [
    caseId,
    firmId,
  ]);
  return (rowCount ?? 0) > 0;
}

/** Database guard failures carry a readable message; surface them as conflicts. */
function guardFailure(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/cannot review|superseded|already has an approval|does not match|accepts only|requires a/.test(message)) {
    throw new ServiceError('CONFLICT', message);
  }
  throw error;
}

export class PgReturnPackageRepository implements ReturnPackageRepository {
  constructor(private readonly pool: Pool) {}

  async findReleaseRows(query: {
    framework: string;
    periodCode: string;
    formCode: string;
    schemaVersion: string;
    adapterVersion: string;
  }): Promise<{ formSchemaReleaseId: UUID; adapterReleaseId: UUID } | null> {
    const result = await this.pool.query<{ form_id: UUID; adapter_id: UUID }>(
      `SELECT f.id AS form_id, a.id AS adapter_id
         FROM form_schema_releases f
         JOIN adapter_releases a ON a.form_schema_release_id = f.id
        WHERE f.framework = $1::law_framework AND f.tax_period_code = $2 AND f.form_code = $3
          AND f.schema_version = $4 AND a.adapter_version = $5
          AND f.is_approved = TRUE AND a.status = 'APPROVED'`,
      [query.framework, query.periodCode, query.formCode, query.schemaVersion, query.adapterVersion],
    );
    const row = result.rows[0];
    return row ? { formSchemaReleaseId: row.form_id, adapterReleaseId: row.adapter_id } : null;
  }

  async insert(
    input: NewReturnPackage,
  ): Promise<{ record: ReturnPackageRecord; created: boolean }> {
    return withTenant(this.pool, input.firmId, async (client) => {
      if (!(await caseInFirm(client, input.firmId, input.caseId))) {
        throw new ServiceError('NOT_FOUND', 'Tax case not found');
      }
      // Serialise version numbering per case.
      await client.query('SELECT 1 FROM tax_cases WHERE id = $1 FOR UPDATE', [input.caseId]);

      // Reuse a match only while it is the newest version. An older match is
      // superseded and cannot be reviewed, so the current draft needs a new version.
      const existing = await client.query<PackageRow>(
        `SELECT ${COLUMNS} FROM return_packages p
          WHERE p.calculation_run_id = $1 AND p.payload_sha256 = $2 AND p.tax_case_id = $3
            AND p.package_version = (
              SELECT max(n.package_version) FROM return_packages n WHERE n.tax_case_id = $3
            )`,
        [input.calculationRunId, input.payloadSha256, input.caseId],
      );
      if (existing.rows[0]) return { record: map(existing.rows[0]), created: false };

      const version = await client.query<{ next: number }>(
        `SELECT COALESCE(max(package_version), 0) + 1 AS next
           FROM return_packages WHERE tax_case_id = $1`,
        [input.caseId],
      );
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO return_packages (
           tax_case_id, calculation_run_id, package_version, package_kind, form_code,
           adapter_version, schema_pin_id, schema_version, schema_sha256,
           schema_approval_status, calculation_output_sha256, result_status,
           payload_sha256, payload_ciphertext, key_id, mapping, validation_issue_count,
           identity_included, validation_status, created_by,
           form_schema_release_id, adapter_release_id
         )
         SELECT $1::uuid, r.id, $3::int, $4::text, $5::text, $6::text, $7::text, $8::text,
                $9::text, $10::text, $11::text, $12::text, $13::text, $14::text, $15::text,
                $16::jsonb, $17::int, $18::boolean, $19::validation_status, $20::uuid,
                $21::uuid, $22::uuid
           FROM calculation_runs r
          WHERE r.id = $2 AND r.tax_case_id = $1
         RETURNING id`,
        [
          input.caseId,
          input.calculationRunId,
          version.rows[0]?.next ?? 1,
          input.packageKind,
          input.formCode,
          input.adapterVersion,
          input.schemaPinId,
          input.schemaVersion,
          input.schemaSha256,
          input.schemaApprovalStatus,
          input.calculationOutputSha256,
          input.resultStatus,
          input.payloadSha256,
          input.payloadCiphertext,
          input.keyId,
          JSON.stringify(input.mapping),
          input.validationIssueCount,
          input.identityIncluded,
          input.validationIssueCount > 0 ? 'FAILED' : 'PASSED',
          input.createdBy,
          input.formSchemaReleaseId ?? null,
          input.adapterReleaseId ?? null,
        ],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new ServiceError('NOT_FOUND', 'Calculation run not found in this case');
      const stored = await client.query<PackageRow>(
        `SELECT ${COLUMNS} FROM return_packages p WHERE p.id = $1`,
        [id],
      );
      const record = map(stored.rows[0] as PackageRow);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.createdBy,
        caseId: input.caseId,
        entityType: 'return_package',
        entityId: record.id,
        actionCode: AUDIT_ACTIONS.PACKAGE_FROZEN,
        after: {
          version: record.packageVersion,
          kind: record.packageKind,
          payloadSha256: record.payloadSha256,
          schemaApprovalStatus: record.schemaApprovalStatus,
          identityIncluded: record.identityIncluded,
          keyId: record.keyId,
        },
      });
      return { record, created: true };
    });
  }

  async find(firmId: UUID, caseId: UUID, packageId: UUID): Promise<ReturnPackageRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<PackageRow>(
        `SELECT ${COLUMNS} FROM return_packages p
           JOIN tax_cases c ON c.id = p.tax_case_id
          WHERE c.firm_id = $1 AND p.tax_case_id = $2 AND p.id = $3`,
        [firmId, caseId, packageId],
      );
      return rows[0] ? map(rows[0]) : null;
    });
  }

  async list(firmId: UUID, caseId: UUID): Promise<ReturnPackageRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<PackageRow>(
        `SELECT ${COLUMNS} FROM return_packages p
           JOIN tax_cases c ON c.id = p.tax_case_id
          WHERE c.firm_id = $1 AND p.tax_case_id = $2
          ORDER BY p.package_version DESC`,
        [firmId, caseId],
      );
      return rows.map(map);
    });
  }

  async listReviews(firmId: UUID, caseId: UUID, packageId: UUID): Promise<ReturnReviewRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ReviewRow>(
        `SELECT ${REVIEW_COLUMNS}
           FROM return_approvals r
           JOIN return_packages p ON p.id = r.return_package_id
           JOIN tax_cases c ON c.id = p.tax_case_id
          WHERE c.firm_id = $1 AND p.tax_case_id = $2 AND r.return_package_id = $3
          ORDER BY r.decided_at DESC`,
        [firmId, caseId, packageId],
      );
      return rows.map(mapReview);
    });
  }

  async insertReview(input: NewReturnReview): Promise<ReturnReviewRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const owned = await client.query(
        `SELECT 1 FROM return_packages p JOIN tax_cases c ON c.id = p.tax_case_id
          WHERE p.id = $1 AND p.tax_case_id = $2 AND c.firm_id = $3`,
        [input.packageId, input.caseId, input.firmId],
      );
      if ((owned.rowCount ?? 0) === 0) throw new ServiceError('NOT_FOUND', 'Return package not found');
      try {
        const { rows } = await client.query<ReviewRow>(
          `INSERT INTO return_approvals (
             return_package_id, reviewer_id, approval_status, approval_kind,
             decision_note, payload_sha256
           ) VALUES ($1, $2, $3::approval_status, $4, $5, $6)
           RETURNING id, return_package_id, reviewer_id, approval_status::text AS approval_status,
                     approval_kind, decision_note, payload_sha256, decided_at`,
          [
            input.packageId,
            input.reviewerId,
            input.decision,
            input.approvalKind,
            input.note,
            input.payloadSha256,
          ],
        );
        const review = mapReview(rows[0] as ReviewRow);
        await insertAuditEvent(client, {
          firmId: input.firmId,
          actorId: input.reviewerId,
          caseId: input.caseId,
          entityType: 'return_package',
          entityId: input.packageId,
          actionCode: AUDIT_ACTIONS.PACKAGE_REVIEWED,
          after: {
            reviewId: review.id,
            decision: review.decision,
            kind: review.approvalKind,
            payloadSha256: review.payloadSha256,
          },
        });
        return review;
      } catch (error) {
        return guardFailure(error);
      }
    });
  }
}

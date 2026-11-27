import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_ACTIONS,
  ServiceError,
  sha256Canonical,
  type ReturnReviewDecision,
} from '@taxsuite/application';
import { insertAuditEvent, withTenant } from '@taxsuite/database';
import type { UUID } from '@taxsuite/domain';
import { ROLE_PERMISSIONS, type SensitiveFieldProtector } from '@taxsuite/security';
import {
  BusinessRuleSet,
  CANDIDATE_ITR1_SCHEMA_V1_1,
  Draft04StructuralValidator,
  PRODUCTION_BUSINESS_RULES,
  type ValidationIssue,
} from '@taxsuite/validation';
import type { Pool, PoolClient } from 'pg';
import { PG_POOL, SENSITIVE_FIELD_PROTECTOR } from '../persistence/persistence.module.js';
import {
  mayViewIdentity,
  resolveSchemaDir,
  type DraftActor,
} from './return-drafts.service.js';

export type LifecycleActor = DraftActor & { mfaSatisfied?: boolean };

export type PackageValidationStatus = 'NOT_RUN' | 'PASSED' | 'PASSED_WITH_WARNINGS' | 'FAILED';
export type PackageApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
export type ManualFilingStatus =
  | 'SUBMITTED'
  | 'VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'PROCESSED'
  | 'DEFECTIVE'
  | 'REJECTED'
  | 'UNKNOWN';

export interface LifecycleGate {
  id: 'RUN' | 'PACKAGE_KIND' | 'SCHEMA_AND_ADAPTER' | 'VALIDATION' | 'VERSION' | 'FILING_APPROVAL';
  label: string;
  /** UNVERIFIED never blocks approval or export; it is shown as an UNVERIFIED marker. */
  status: 'OPEN' | 'PASSED' | 'UNVERIFIED';
  detail: string;
}

export interface ReturnPackageLifecycleView {
  id: UUID;
  caseId: UUID;
  runId: UUID;
  formCode: string;
  packageVersion: number;
  kind: 'REVIEW_DRAFT' | 'FILING_PACKAGE';
  resultStatus: 'STATUTORY' | 'NOT_A_TAX_RESULT';
  schemaApprovalStatus: 'CANDIDATE' | 'APPROVED';
  schemaVersion: string;
  payloadSha256: string;
  validationStatus: PackageValidationStatus;
  approvalStatus: PackageApprovalStatus;
  isLocked: boolean;
  downloadUrl: string | null;
  current: boolean;
  superseded: boolean;
  exportable: boolean;
  gates: LifecycleGate[];
  createdAt: string;
}

export interface NormalizedValidationIssue {
  code: string;
  path: string;
  message: string;
  severity: 'ERROR' | 'WARNING';
  source: string;
}

export interface ValidationReportView {
  status: 'PASSED' | 'PASSED_WITH_WARNINGS' | 'FAILED';
  errors: NormalizedValidationIssue[];
  warnings: NormalizedValidationIssue[];
}

export interface ApproveReturnPackageInput {
  decision: 'APPROVE' | 'REJECT';
  note?: string;
  payloadSha256?: string;
}

export interface CreateFilingRecordInput {
  filingMode: 'MANUAL_PORTAL' | 'MANUAL_JSON';
  filingStatus: ManualFilingStatus;
  acknowledgementNumber?: string;
  submittedAt?: string;
  verifiedAt?: string;
  acknowledgementObjectKey?: string;
  verificationMethod?: string;
  evidenceDocumentId?: UUID;
  note?: string;
}

export interface FilingRecordView {
  id: UUID;
  returnPackageId: UUID;
  filingMode: 'MANUAL_PORTAL';
  filingStatus: ManualFilingStatus;
  acknowledgementNumber?: string;
  submittedAt?: string;
  verifiedAt?: string;
  acknowledgementObjectKey?: string;
  verificationMethod?: string;
  evidenceDocumentId?: UUID;
  note?: string;
  createdAt: string;
}

interface PackageContextRow {
  id: string;
  tax_case_id: string;
  calculation_run_id: string;
  form_schema_release_id: string | null;
  adapter_release_id: string | null;
  package_version: number;
  package_kind: 'REVIEW_DRAFT' | 'FILING_PACKAGE';
  form_code: string;
  adapter_version: string;
  schema_pin_id: string;
  schema_version: string;
  schema_sha256: string;
  schema_approval_status: 'CANDIDATE' | 'APPROVED';
  calculation_output_sha256: string;
  result_status: 'STATUTORY' | 'NOT_A_TAX_RESULT';
  payload_sha256: string;
  payload_ciphertext: string | null;
  key_id: string | null;
  package_validation_status: PackageValidationStatus;
  package_approval_status: PackageApprovalStatus;
  is_locked: boolean;
  validation_issue_count: number;
  identity_included: boolean;
  created_by: string | null;
  created_at: Date;
  case_status: string;
  assessment_year_label: string | null;
  tax_year_label: string | null;
  period_code: string;
  latest_version: number;
  schema_row_approved: boolean | null;
  /** NULL when the owner has not yet verified the release row (migration 019). */
  schema_row_approved_by: string | null;
  adapter_row_status: string | null;
}

interface ValidationRunRow {
  id: string;
  validation_status: PackageValidationStatus;
  created_at: Date;
}

interface ApprovalRow {
  id: string;
  reviewer_id: string;
  approval_status: ReturnReviewDecision;
  approval_kind: 'REVIEW_ACKNOWLEDGEMENT' | 'FILING_APPROVAL';
  decision_note: string;
  payload_sha256: string;
  decided_at: Date;
}

interface FilingRecordRow {
  id: string;
  return_package_id: string;
  filing_mode: 'MANUAL_PORTAL' | 'ERI_API';
  filing_status: ManualFilingStatus;
  portal_acknowledgement_number: string | null;
  submitted_at: Date | null;
  verified_at: Date | null;
  acknowledgement_object_key: string | null;
  portal_response_json: Record<string, unknown> | null;
  created_at: Date;
}

interface PackageContext {
  pkg: PackageContextRow;
  latestValidation: ValidationRunRow | null;
  filingApprovals: ApprovalRow[];
  effectiveValidationStatus: PackageValidationStatus;
  current: boolean;
  approvalStatus: PackageApprovalStatus;
  hasApprovedFilingApproval: boolean;
  gates: LifecycleGate[];
  preApprovalOpenGates: string[];
  allOpenGates: string[];
}

function hasPermission(actor: DraftActor, permission: string): boolean {
  return actor.roles.some((role) =>
    (ROLE_PERMISSIONS[role] ?? []).includes(permission as never),
  );
}

function normalizeIssue(issue: ValidationIssue, fallbackSource: string): NormalizedValidationIssue {
  return {
    code: issue.code,
    path: issue.path && issue.path.length > 0 ? issue.path : '/',
    message: issue.message,
    severity: issue.severity,
    source: issue.source ?? fallbackSource,
  };
}

function guardFailure(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /cannot review|superseded|already has an approval|does not match|accepts only|requires a/.test(
      message,
    )
  ) {
    throw new ServiceError('CONFLICT', message);
  }
  throw error;
}

function mapFilingRecord(row: FilingRecordRow): FilingRecordView {
  const meta = row.portal_response_json ?? {};
  const note = typeof meta.note === 'string' && meta.note.length > 0 ? meta.note : undefined;
  const verificationMethod =
    typeof meta.verificationMethod === 'string' && meta.verificationMethod.length > 0
      ? meta.verificationMethod
      : undefined;
  const evidenceDocumentId =
    typeof meta.evidenceDocumentId === 'string' && meta.evidenceDocumentId.length > 0
      ? meta.evidenceDocumentId
      : undefined;

  return {
    id: row.id,
    returnPackageId: row.return_package_id,
    filingMode: 'MANUAL_PORTAL',
    filingStatus: row.filing_status,
    ...(row.portal_acknowledgement_number
      ? { acknowledgementNumber: row.portal_acknowledgement_number }
      : {}),
    ...(row.submitted_at ? { submittedAt: row.submitted_at.toISOString() } : {}),
    ...(row.verified_at ? { verifiedAt: row.verified_at.toISOString() } : {}),
    ...(row.acknowledgement_object_key
      ? { acknowledgementObjectKey: row.acknowledgement_object_key }
      : {}),
    ...(verificationMethod ? { verificationMethod } : {}),
    ...(evidenceDocumentId ? { evidenceDocumentId } : {}),
    ...(note ? { note } : {}),
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class FilingRecordsService {
  private readonly structuralValidators = new Map<string, Draft04StructuralValidator>();

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SENSITIVE_FIELD_PROTECTOR) private readonly protector: SensitiveFieldProtector,
  ) {}

  private structuralValidatorFor(
    schemaSha256: string,
    schemaApprovalStatus: 'CANDIDATE' | 'APPROVED',
  ): Draft04StructuralValidator {
    if (schemaSha256 !== CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256) {
      throw new ServiceError(
        'CONFLICT',
        `No pinned local schema artifact matches schemaSha256 ${schemaSha256}`,
      );
    }
    const cacheKey = `${schemaSha256}:${schemaApprovalStatus}`;
    const cached = this.structuralValidators.get(cacheKey);
    if (cached) return cached;

    const bytes = readFileSync(
      path.join(resolveSchemaDir(), CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName),
    );
    const validator = new Draft04StructuralValidator(
      {
        pin: { ...CANDIDATE_ITR1_SCHEMA_V1_1, approvalStatus: schemaApprovalStatus },
        schemaBytes: bytes,
      },
      { allowCandidate: schemaApprovalStatus !== 'APPROVED' },
    );
    this.structuralValidators.set(cacheKey, validator);
    return validator;
  }

  private async loadPackageContext(
    client: PoolClient,
    firmId: UUID,
    packageId: UUID,
  ): Promise<PackageContext | null> {
    const pkgResult = await client.query<PackageContextRow>(
      `SELECT
         p.id, p.tax_case_id, p.calculation_run_id, p.form_schema_release_id, p.adapter_release_id,
         p.package_version, p.package_kind, p.form_code, p.adapter_version,
         p.schema_pin_id, p.schema_version, p.schema_sha256, p.schema_approval_status,
         p.calculation_output_sha256, p.result_status, p.payload_sha256, p.payload_ciphertext,
         p.key_id, p.validation_status::text AS package_validation_status,
         p.approval_status::text AS package_approval_status,
         p.is_locked, p.validation_issue_count, p.identity_included, p.created_by, p.created_at,
         c.status::text AS case_status,
         tp.assessment_year_label, tp.tax_year_label, tp.period_code,
         (SELECT max(n.package_version) FROM return_packages n WHERE n.tax_case_id = p.tax_case_id) AS latest_version,
         fsr.is_approved AS schema_row_approved,
         fsr.approved_by AS schema_row_approved_by,
         ar.status AS adapter_row_status
       FROM return_packages p
       JOIN tax_cases c ON c.id = p.tax_case_id
       JOIN tax_periods tp ON tp.id = c.tax_period_id
       LEFT JOIN form_schema_releases fsr ON fsr.id = p.form_schema_release_id
       LEFT JOIN adapter_releases ar ON ar.id = p.adapter_release_id
       WHERE c.firm_id = $1 AND p.id = $2`,
      [firmId, packageId],
    );
    const pkg = pkgResult.rows[0];
    if (!pkg) return null;

    const validationResult = await client.query<ValidationRunRow>(
      `SELECT id, validation_status::text AS validation_status, created_at
         FROM return_validation_runs
        WHERE return_package_id = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [packageId],
    );
    const latestValidation = validationResult.rows[0] ?? null;

    const approvalsResult = await client.query<ApprovalRow>(
      `SELECT id, reviewer_id, approval_status::text AS approval_status, approval_kind,
              decision_note, payload_sha256, decided_at
         FROM return_approvals
        WHERE return_package_id = $1 AND approval_kind = 'FILING_APPROVAL'
        ORDER BY decided_at DESC`,
      [packageId],
    );
    const filingApprovals = approvalsResult.rows;

    const effectiveValidationStatus: PackageValidationStatus =
      latestValidation?.validation_status ?? pkg.package_validation_status;
    const current = pkg.package_version === pkg.latest_version;
    const matchingApproval = filingApprovals.find((a) => a.payload_sha256 === pkg.payload_sha256);

    let approvalStatus: PackageApprovalStatus = 'PENDING';
    if (!current && filingApprovals.some((a) => a.approval_status === 'APPROVED')) {
      approvalStatus = 'REVOKED';
    } else if (matchingApproval?.approval_status === 'APPROVED') {
      approvalStatus = 'APPROVED';
    } else if (matchingApproval?.approval_status === 'REJECTED') {
      approvalStatus = 'REJECTED';
    }

    const hasApprovedFilingApproval = Boolean(
      current && matchingApproval && matchingApproval.approval_status === 'APPROVED',
    );

    const schemaAndAdapterPassed =
      pkg.schema_approval_status === 'APPROVED' &&
      pkg.form_schema_release_id !== null &&
      pkg.adapter_release_id !== null &&
      pkg.schema_row_approved === true &&
      pkg.schema_row_approved_by !== null &&
      pkg.adapter_row_status === 'APPROVED';

    const validationPassed =
      effectiveValidationStatus === 'PASSED' ||
      effectiveValidationStatus === 'PASSED_WITH_WARNINGS';

    const gates: LifecycleGate[] = [
      {
        id: 'RUN',
        label: 'Computation basis (STATUTORY result)',
        status: pkg.result_status === 'STATUTORY' ? 'PASSED' : 'OPEN',
        detail:
          pkg.result_status === 'STATUTORY'
            ? 'Statutory FINAL computation result.'
            : 'Computation result is NOT_A_TAX_RESULT; a STATUTORY FINAL run is required.',
      },
      {
        id: 'PACKAGE_KIND',
        label: 'Package kind (FILING_PACKAGE)',
        status: pkg.package_kind === 'FILING_PACKAGE' ? 'PASSED' : 'OPEN',
        detail:
          pkg.package_kind === 'FILING_PACKAGE'
            ? 'Package is a FILING_PACKAGE.'
            : 'Package kind is REVIEW_DRAFT; only a FILING_PACKAGE can be approved or exported.',
      },
      {
        id: 'SCHEMA_AND_ADAPTER',
        label: 'Schema & adapter release verification',
        status: schemaAndAdapterPassed ? 'PASSED' : 'UNVERIFIED',
        detail: schemaAndAdapterPassed
          ? `Schema ${pkg.schema_version} and adapter ${pkg.adapter_version} are APPROVED.`
          : `Schema ${pkg.schema_version} is ${pkg.schema_approval_status}; the owner has not yet verified the schema and adapter releases.`,
      },
      {
        id: 'VALIDATION',
        label: 'Structural & business validation',
        status: validationPassed ? 'PASSED' : 'OPEN',
        detail: validationPassed
          ? `Validation status is ${effectiveValidationStatus}.`
          : effectiveValidationStatus === 'NOT_RUN'
            ? 'Package validation has not been run yet.'
            : 'Package validation FAILED; all errors must be resolved before approval or export.',
      },
      {
        id: 'VERSION',
        label: 'Current package version',
        status: current ? 'PASSED' : 'OPEN',
        detail: current
          ? `Version ${pkg.package_version} is current.`
          : `Version ${pkg.package_version} is superseded by version ${pkg.latest_version}.`,
      },
      {
        id: 'FILING_APPROVAL',
        label: 'Reviewer hash-bound FILING_APPROVAL',
        status: hasApprovedFilingApproval ? 'PASSED' : 'OPEN',
        detail: hasApprovedFilingApproval
          ? 'Valid FILING_APPROVAL matches payloadSha256.'
          : 'No valid FILING_APPROVAL matching payloadSha256 exists in return_approvals.',
      },
    ];

    const preApprovalOpenGates = gates
      .filter((g) => g.id !== 'FILING_APPROVAL' && g.status === 'OPEN')
      .map((g) => `${g.label}: ${g.detail}`);
    const allOpenGates = gates
      .filter((g) => g.status === 'OPEN')
      .map((g) => `${g.label}: ${g.detail}`);

    return {
      pkg,
      latestValidation,
      filingApprovals,
      effectiveValidationStatus,
      current,
      approvalStatus,
      hasApprovedFilingApproval,
      gates,
      preApprovalOpenGates,
      allOpenGates,
    };
  }

  private toPackageView(ctx: PackageContext): ReturnPackageLifecycleView {
    const exportable = ctx.allOpenGates.length === 0;
    return {
      id: ctx.pkg.id,
      caseId: ctx.pkg.tax_case_id,
      runId: ctx.pkg.calculation_run_id,
      formCode: ctx.pkg.form_code,
      packageVersion: ctx.pkg.package_version,
      kind: ctx.pkg.package_kind,
      resultStatus: ctx.pkg.result_status,
      schemaApprovalStatus: ctx.pkg.schema_approval_status,
      schemaVersion: ctx.pkg.schema_version,
      payloadSha256: ctx.pkg.payload_sha256,
      validationStatus: ctx.effectiveValidationStatus,
      approvalStatus: ctx.approvalStatus,
      isLocked: ctx.pkg.is_locked || ctx.hasApprovedFilingApproval,
      downloadUrl: exportable ? `/api/v1/return-packages/${ctx.pkg.id}/download` : null,
      current: ctx.current,
      superseded: !ctx.current,
      exportable,
      gates: ctx.gates,
      createdAt: ctx.pkg.created_at.toISOString(),
    };
  }

  private async recordCommittedAudit(
    firmId: UUID,
    actorId: UUID,
    caseId: UUID,
    entityId: UUID,
    actionCode: string,
    after: unknown,
    reason?: string,
  ): Promise<void> {
    await withTenant(this.pool, firmId, async (client) => {
      await insertAuditEvent(client, {
        firmId,
        actorId,
        caseId,
        entityType: 'return_package',
        entityId,
        actionCode,
        reason,
        after,
      });
    });
  }

  async getPackage(actor: LifecycleActor, packageId: UUID): Promise<ReturnPackageLifecycleView> {
    const ctx = await withTenant(this.pool, actor.firmId, (client) =>
      this.loadPackageContext(client, actor.firmId, packageId),
    );
    if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');
    return this.toPackageView(ctx);
  }

  async validatePackage(actor: LifecycleActor, packageId: UUID): Promise<ValidationReportView> {
    if (!hasPermission(actor, 'package:download') || !mayViewIdentity(actor.roles)) {
      throw new ServiceError(
        'FORBIDDEN',
        'Validating a return package requires permission to inspect return payloads',
      );
    }

    return withTenant(this.pool, actor.firmId, async (client) => {
      const ctx = await this.loadPackageContext(client, actor.firmId, packageId);
      if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');

      if (!ctx.pkg.payload_ciphertext) {
        throw new ServiceError('CONFLICT', 'Return package has no stored encrypted payload');
      }

      // Check pinned schema availability before decrypting payload.
      const structuralValidator = this.structuralValidatorFor(
        ctx.pkg.schema_sha256,
        ctx.pkg.schema_approval_status,
      );

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'return_package',
        entityId: ctx.pkg.id,
        actionCode: AUDIT_ACTIONS.PACKAGE_PAYLOAD_REVEALED,
        reason: 'PACKAGE_VALIDATION',
        after: {
          version: ctx.pkg.package_version,
          keyId: ctx.pkg.key_id,
          payloadSha256: ctx.pkg.payload_sha256,
        },
      });

      const rawPayload = JSON.parse(this.protector.reveal(ctx.pkg.payload_ciphertext)) as Record<
        string,
        unknown
      >;
      if (sha256Canonical(rawPayload) !== ctx.pkg.payload_sha256) {
        throw new ServiceError('CONFLICT', 'Stored return package payload hash mismatch');
      }

      const structuralResult = structuralValidator.validate(rawPayload);
      const assessmentYear =
        ctx.pkg.assessment_year_label?.replace(/^AY\s+/i, '') ??
        ctx.pkg.tax_year_label?.replace(/^TY\s+/i, '') ??
        ctx.pkg.period_code;

      const businessRules = new BusinessRuleSet(PRODUCTION_BUSINESS_RULES);
      const businessResult = businessRules.run(rawPayload, {
        formCode: ctx.pkg.form_code,
        assessmentYear,
        schemaReleaseId: ctx.pkg.schema_pin_id,
      });

      const schemaErrors: NormalizedValidationIssue[] = [];
      const businessErrors: NormalizedValidationIssue[] = [];
      const warnings: NormalizedValidationIssue[] = [];

      for (const issue of structuralResult.issues) {
        const normalized = normalizeIssue(issue, 'JSON_SCHEMA_DRAFT_04');
        if (normalized.severity === 'WARNING') warnings.push(normalized);
        else schemaErrors.push(normalized);
      }

      for (const issue of businessResult.issues) {
        const normalized = normalizeIssue(issue, 'BUSINESS_RULE');
        if (normalized.severity === 'WARNING') warnings.push(normalized);
        else businessErrors.push(normalized);
      }

      const status: ValidationReportView['status'] =
        schemaErrors.length > 0 || businessErrors.length > 0
          ? 'FAILED'
          : warnings.length > 0
            ? 'PASSED_WITH_WARNINGS'
            : 'PASSED';

      const insertedRun = await client.query<{ id: string }>(
        `INSERT INTO return_validation_runs (
           return_package_id, validator_name, validator_version, validation_status,
           schema_errors, business_errors, warnings
         ) VALUES ($1, $2, $3, $4::validation_status, $5::jsonb, $6::jsonb, $7::jsonb)
         RETURNING id`,
        [
          ctx.pkg.id,
          'Draft04StructuralValidator+BusinessRuleSet',
          ctx.pkg.schema_version,
          status,
          JSON.stringify(schemaErrors),
          JSON.stringify(businessErrors),
          JSON.stringify(warnings),
        ],
      );

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'return_package',
        entityId: ctx.pkg.id,
        actionCode: 'PACKAGE_VALIDATED',
        after: {
          validationRunId: insertedRun.rows[0]?.id ?? null,
          version: ctx.pkg.package_version,
          validationStatus: status,
          errorCount: schemaErrors.length + businessErrors.length,
          warningCount: warnings.length,
        },
      });

      return {
        status,
        errors: [...schemaErrors, ...businessErrors],
        warnings,
      };
    });
  }

  async approvePackage(
    actor: LifecycleActor,
    packageId: UUID,
    input: ApproveReturnPackageInput,
  ): Promise<ReturnPackageLifecycleView> {
    if (!hasPermission(actor, 'package:approve')) {
      throw new ServiceError('FORBIDDEN', 'Approving a return package needs approval authority');
    }
    if (!actor.mfaSatisfied) {
      throw new ServiceError(
        'FORBIDDEN',
        'Multi-factor authentication is required to approve a return package',
      );
    }

    const ctx = await withTenant(this.pool, actor.firmId, (client) =>
      this.loadPackageContext(client, actor.firmId, packageId),
    );
    if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');

    if (ctx.pkg.created_by !== null && ctx.pkg.created_by === actor.userId) {
      await this.recordCommittedAudit(
        actor.firmId,
        actor.userId,
        ctx.pkg.tax_case_id,
        ctx.pkg.id,
        AUDIT_ACTIONS.PACKAGE_FILING_APPROVAL_REFUSED,
        { version: ctx.pkg.package_version, reason: 'SELF_APPROVAL' },
        'SELF_APPROVAL',
      );
      throw new ServiceError('CONFLICT', 'The preparer of a return package cannot approve it');
    }

    if (input.payloadSha256 !== undefined && input.payloadSha256 !== ctx.pkg.payload_sha256) {
      await this.recordCommittedAudit(
        actor.firmId,
        actor.userId,
        ctx.pkg.tax_case_id,
        ctx.pkg.id,
        AUDIT_ACTIONS.PACKAGE_FILING_APPROVAL_REFUSED,
        { version: ctx.pkg.package_version, reason: 'PAYLOAD_SHA256_MISMATCH' },
        'PAYLOAD_SHA256_MISMATCH',
      );
      throw new ServiceError(
        'CONFLICT',
        'The payload hash does not match this return package; reload and review again',
      );
    }

    if (ctx.preApprovalOpenGates.length > 0) {
      await this.recordCommittedAudit(
        actor.firmId,
        actor.userId,
        ctx.pkg.tax_case_id,
        ctx.pkg.id,
        AUDIT_ACTIONS.PACKAGE_FILING_APPROVAL_REFUSED,
        {
          version: ctx.pkg.package_version,
          openGateCount: ctx.preApprovalOpenGates.length,
          openGates: ctx.preApprovalOpenGates,
        },
        'OPEN_RELEASE_GATES',
      );
      throw new ServiceError(
        'CONFLICT',
        `Filing approval refused. Open gates: ${ctx.preApprovalOpenGates.join('; ')}`,
      );
    }

    const approvalStatus: ReturnReviewDecision =
      input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const decisionNote =
      input.note && input.note.trim().length >= 5
        ? input.note.trim()
        : input.decision === 'APPROVE'
          ? 'Approved for filing'
          : 'Rejected for filing';

    return withTenant(this.pool, actor.firmId, async (client) => {
      let approvalId: string;
      try {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO return_approvals (
             return_package_id, reviewer_id, approval_status, approval_kind,
             decision_note, payload_sha256
           ) VALUES ($1, $2, $3::approval_status, 'FILING_APPROVAL', $4, $5)
           RETURNING id`,
          [ctx.pkg.id, actor.userId, approvalStatus, decisionNote, ctx.pkg.payload_sha256],
        );
        approvalId = inserted.rows[0]?.id as string;
      } catch (error) {
        return guardFailure(error);
      }

      if (
        approvalStatus === 'APPROVED' &&
        ['READY_FOR_REVIEW', 'UNDER_REVIEW'].includes(ctx.pkg.case_status)
      ) {
        await client.query(
          `UPDATE tax_cases
              SET status = 'APPROVED',
                  approved_at = now(),
                  version = version + 1,
                  updated_at = now()
            WHERE id = $1 AND firm_id = $2`,
          [ctx.pkg.tax_case_id, actor.firmId],
        );
      }

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'return_package',
        entityId: ctx.pkg.id,
        actionCode: AUDIT_ACTIONS.PACKAGE_REVIEWED,
        after: {
          approvalId,
          decision: approvalStatus,
          approvalKind: 'FILING_APPROVAL',
          payloadSha256: ctx.pkg.payload_sha256,
        },
      });

      const refreshed = await this.loadPackageContext(client, actor.firmId, packageId);
      if (!refreshed) throw new ServiceError('NOT_FOUND', 'Return package not found');
      return this.toPackageView(refreshed);
    });
  }

  async downloadPackage(
    actor: LifecycleActor,
    packageId: UUID,
  ): Promise<{
    payload: Record<string, unknown>;
    formCode: string;
    packageVersion: number;
    payloadSha256: string;
  }> {
    if (!hasPermission(actor, 'package:download') || !mayViewIdentity(actor.roles)) {
      throw new ServiceError(
        'FORBIDDEN',
        'Downloading a return package requires package:download permission and identity access',
      );
    }

    const ctx = await withTenant(this.pool, actor.firmId, (client) =>
      this.loadPackageContext(client, actor.firmId, packageId),
    );
    if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');

    if (ctx.allOpenGates.length > 0) {
      await this.recordCommittedAudit(
        actor.firmId,
        actor.userId,
        ctx.pkg.tax_case_id,
        ctx.pkg.id,
        'PACKAGE_DOWNLOAD_REFUSED',
        {
          version: ctx.pkg.package_version,
          openGateCount: ctx.allOpenGates.length,
          openGates: ctx.allOpenGates,
        },
        'OPEN_RELEASE_GATES',
      );
      throw new ServiceError(
        'CONFLICT',
        `Return package download refused. Open gates: ${ctx.allOpenGates.join('; ')}`,
      );
    }

    if (!ctx.pkg.payload_ciphertext) {
      throw new ServiceError('CONFLICT', 'Return package has no stored encrypted payload');
    }

    return withTenant(this.pool, actor.firmId, async (client) => {
      const rawPayload = JSON.parse(this.protector.reveal(ctx.pkg.payload_ciphertext!)) as Record<
        string,
        unknown
      >;
      if (sha256Canonical(rawPayload) !== ctx.pkg.payload_sha256) {
        throw new ServiceError('CONFLICT', 'Stored return package payload hash mismatch');
      }

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'return_package',
        entityId: ctx.pkg.id,
        actionCode: AUDIT_ACTIONS.PACKAGE_PAYLOAD_REVEALED,
        reason: 'PACKAGE_DOWNLOAD',
        after: {
          version: ctx.pkg.package_version,
          keyId: ctx.pkg.key_id,
          payloadSha256: ctx.pkg.payload_sha256,
        },
      });

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'return_package',
        entityId: ctx.pkg.id,
        actionCode: 'PACKAGE_DOWNLOADED',
        after: {
          version: ctx.pkg.package_version,
          formCode: ctx.pkg.form_code,
          payloadSha256: ctx.pkg.payload_sha256,
        },
      });

      return {
        payload: rawPayload,
        formCode: ctx.pkg.form_code,
        packageVersion: ctx.pkg.package_version,
        payloadSha256: ctx.pkg.payload_sha256,
      };
    });
  }

  async createFilingRecord(
    actor: LifecycleActor,
    packageId: UUID,
    input: CreateFilingRecordInput,
  ): Promise<FilingRecordView> {
    if (!hasPermission(actor, 'filing:record')) {
      throw new ServiceError(
        'FORBIDDEN',
        'Recording manual filing details requires filing:record permission',
      );
    }

    const ctx = await withTenant(this.pool, actor.firmId, (client) =>
      this.loadPackageContext(client, actor.firmId, packageId),
    );
    if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');

    if (ctx.allOpenGates.length > 0) {
      throw new ServiceError(
        'CONFLICT',
        `Cannot record filing while release or approval gates are open: ${ctx.allOpenGates.join('; ')}`,
      );
    }

    if (ctx.pkg.case_status === 'CANCELLED') {
      throw new ServiceError('CONFLICT', 'Cannot record a filing for a cancelled tax case');
    }

    return withTenant(this.pool, actor.firmId, async (client) => {
      if (input.evidenceDocumentId) {
        const doc = await client.query(
          `SELECT 1 FROM source_documents
            WHERE id = $1 AND firm_id = $2 AND tax_case_id = $3`,
          [input.evidenceDocumentId, actor.firmId, ctx.pkg.tax_case_id],
        );
        if ((doc.rowCount ?? 0) === 0) {
          throw new ServiceError('NOT_FOUND', 'Evidence document not found in this tax case');
        }
      }

      const metadata: Record<string, unknown> = {};
      if (input.note) metadata.note = input.note;
      if (input.verificationMethod) metadata.verificationMethod = input.verificationMethod;
      if (input.evidenceDocumentId) metadata.evidenceDocumentId = input.evidenceDocumentId;
      if (input.filingMode === 'MANUAL_JSON') metadata.manualArtifactFormat = 'MANUAL_JSON';

      const inserted = await client.query<FilingRecordRow>(
        `INSERT INTO filing_records (
           return_package_id, filing_mode, filing_status, portal_acknowledgement_number,
           submitted_at, verified_at, acknowledgement_object_key, portal_response_json, recorded_by
         ) VALUES (
           $1, 'MANUAL_PORTAL'::filing_mode, $2::filing_status, $3,
           $4::timestamptz, $5::timestamptz, $6, $7::jsonb, $8
         )
         RETURNING id, return_package_id, filing_mode::text AS filing_mode,
                   filing_status::text AS filing_status, portal_acknowledgement_number,
                   submitted_at, verified_at, acknowledgement_object_key,
                   portal_response_json, created_at`,
        [
          ctx.pkg.id,
          input.filingStatus,
          input.acknowledgementNumber ?? null,
          input.submittedAt ?? null,
          input.verifiedAt ?? null,
          input.acknowledgementObjectKey ?? null,
          JSON.stringify(metadata),
          actor.userId,
        ],
      );
      const record = mapFilingRecord(inserted.rows[0] as FilingRecordRow);

      let caseStatusAfter = ctx.pkg.case_status;
      if (
        ['SUBMITTED', 'VERIFICATION_PENDING', 'VERIFIED', 'PROCESSED'].includes(
          input.filingStatus,
        ) &&
        ['READY_FOR_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'RETURN_PREPARED'].includes(
          ctx.pkg.case_status,
        )
      ) {
        await client.query(
          `UPDATE tax_cases
              SET status = 'FILED',
                  version = version + 1,
                  updated_at = now()
            WHERE id = $1 AND firm_id = $2`,
          [ctx.pkg.tax_case_id, actor.firmId],
        );
        caseStatusAfter = 'FILED';
      }

      await insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId: ctx.pkg.tax_case_id,
        entityType: 'filing_record',
        entityId: record.id,
        actionCode: 'FILING_RECORD_CREATED',
        after: {
          returnPackageId: ctx.pkg.id,
          packageVersion: ctx.pkg.package_version,
          filingMode: record.filingMode,
          filingStatus: record.filingStatus,
          acknowledgementNumberPresent: Boolean(record.acknowledgementNumber),
          verificationMethod: input.verificationMethod ?? null,
          evidenceDocumentId: input.evidenceDocumentId ?? null,
          caseStatusBefore: ctx.pkg.case_status,
          caseStatusAfter,
        },
      });

      return record;
    });
  }

  async listFilingRecords(actor: LifecycleActor, packageId: UUID): Promise<FilingRecordView[]> {
    return withTenant(this.pool, actor.firmId, async (client) => {
      const ctx = await this.loadPackageContext(client, actor.firmId, packageId);
      if (!ctx) throw new ServiceError('NOT_FOUND', 'Return package not found');

      const { rows } = await client.query<FilingRecordRow>(
        `SELECT id, return_package_id, filing_mode::text AS filing_mode,
                filing_status::text AS filing_status, portal_acknowledgement_number,
                submitted_at, verified_at, acknowledgement_object_key,
                portal_response_json, created_at
           FROM filing_records
          WHERE return_package_id = $1
          ORDER BY created_at DESC`,
        [packageId],
      );
      return rows.map(mapFilingRecord);
    });
  }
}

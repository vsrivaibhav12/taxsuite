import type { UUID } from '@taxsuite/domain';

/**
 * A frozen ITR draft. While the schema release is a candidate and the run is not
 * a statutory result, only REVIEW_DRAFT packages exist and nothing is exportable.
 * The payload is stored encrypted because it contains identity data.
 */
export type ReturnPackageKind = 'REVIEW_DRAFT' | 'FILING_PACKAGE';
export type ReturnReviewKind = 'REVIEW_ACKNOWLEDGEMENT' | 'FILING_APPROVAL';
export type ReturnReviewDecision = 'APPROVED' | 'REJECTED';

export interface ReturnPackageRecord {
  id: UUID;
  caseId: UUID;
  calculationRunId: UUID;
  packageVersion: number;
  packageKind: ReturnPackageKind;
  formCode: string;
  adapterVersion: string;
  schemaPinId: string;
  schemaVersion: string;
  schemaSha256: string;
  schemaApprovalStatus: 'CANDIDATE' | 'APPROVED';
  calculationOutputSha256: string;
  resultStatus: 'STATUTORY' | 'NOT_A_TAX_RESULT';
  payloadSha256: string;
  payloadCiphertext: string;
  keyId: string;
  /** Mapping entries hold paths, statuses and sources only, never values. */
  mapping: unknown;
  validationIssueCount: number;
  identityIncluded: boolean;
  createdBy: UUID | null;
  createdAt: string;
  /** Highest version stored for the case when this row was read. */
  latestVersion: number;
}

export interface NewReturnPackage {
  firmId: UUID;
  caseId: UUID;
  calculationRunId: UUID;
  packageKind: ReturnPackageKind;
  formCode: string;
  adapterVersion: string;
  schemaPinId: string;
  schemaVersion: string;
  schemaSha256: string;
  schemaApprovalStatus: 'CANDIDATE' | 'APPROVED';
  calculationOutputSha256: string;
  resultStatus: 'STATUTORY' | 'NOT_A_TAX_RESULT';
  payloadSha256: string;
  payloadCiphertext: string;
  keyId: string;
  mapping: unknown;
  validationIssueCount: number;
  identityIncluded: boolean;
  createdBy: UUID;
  /** Both set only for a FILING_PACKAGE (migration 012 requires them). */
  formSchemaReleaseId?: UUID | null;
  adapterReleaseId?: UUID | null;
}

export interface ReturnReviewRecord {
  id: UUID;
  packageId: UUID;
  reviewerId: UUID;
  decision: ReturnReviewDecision;
  approvalKind: ReturnReviewKind;
  note: string;
  payloadSha256: string;
  decidedAt: string;
}

export interface NewReturnReview {
  firmId: UUID;
  caseId: UUID;
  packageId: UUID;
  reviewerId: UUID;
  decision: ReturnReviewDecision;
  approvalKind: ReturnReviewKind;
  note: string;
  payloadSha256: string;
}

/** Persistence port. Implementations must scope every statement to `firmId`. */
export interface ReturnPackageRepository {
  /** Stores a new version, or returns the existing row when the same payload was frozen from the same run. */
  insert(input: NewReturnPackage): Promise<{ record: ReturnPackageRecord; created: boolean }>;
  /** Release rows a FILING_PACKAGE for this form and adapter must reference, or null when absent. */
  findReleaseRows(query: {
    framework: string;
    periodCode: string;
    formCode: string;
    schemaVersion: string;
    adapterVersion: string;
  }): Promise<{ formSchemaReleaseId: UUID; adapterReleaseId: UUID } | null>;
  find(firmId: UUID, caseId: UUID, packageId: UUID): Promise<ReturnPackageRecord | null>;
  list(firmId: UUID, caseId: UUID): Promise<ReturnPackageRecord[]>;
  listReviews(firmId: UUID, caseId: UUID, packageId: UUID): Promise<ReturnReviewRecord[]>;
  insertReview(input: NewReturnReview): Promise<ReturnReviewRecord>;
}

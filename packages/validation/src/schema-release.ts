import { createHash } from 'node:crypto';

export type SchemaApprovalStatus = 'CANDIDATE' | 'APPROVED';

/**
 * A pinned official schema release. Schema releases and department validation
 * documents are versioned independently (ADR-027), so both carry their own
 * version and date.
 */
export interface SchemaReleasePin {
  schemaReleaseId: string;
  formCode: string;
  assessmentYear: string;
  utilityVersion: string;
  schemaFileName: string;
  schemaVersion: string;
  releaseDate: string;
  schemaSha256: string;
  sourceUrl: string;
  retrievedOn: string;
  approvalStatus: SchemaApprovalStatus;
}

export type SchemaReleaseErrorCode =
  | 'INVALID_PIN'
  | 'SCHEMA_NOT_DRAFT_04'
  | 'SCHEMA_HASH_MISMATCH'
  | 'SCHEMA_NOT_APPROVED'
  | 'SCHEMA_INVALID_JSON'
  | 'RELEASE_NOT_FOUND';

export class SchemaReleaseError extends Error {
  constructor(
    readonly code: SchemaReleaseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SchemaReleaseError';
  }
}

const SHA256 = /^[0-9a-f]{64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function assertValidPin(pin: SchemaReleasePin): void {
  if (
    !pin.schemaReleaseId ||
    !pin.formCode ||
    !/^\d{4}-\d{2}$/.test(pin.assessmentYear) ||
    !pin.schemaFileName ||
    !pin.schemaVersion ||
    !pin.releaseDate ||
    !pin.retrievedOn ||
    !pin.sourceUrl.startsWith('https://') ||
    !SHA256.test(pin.schemaSha256)
  ) {
    throw new SchemaReleaseError('INVALID_PIN', 'Schema release pin is incomplete or malformed');
  }
  if (!ISO_DATE.test(pin.releaseDate) || !ISO_DATE.test(pin.retrievedOn)) {
    throw new SchemaReleaseError('INVALID_PIN', 'Schema release dates must be ISO YYYY-MM-DD');
  }
  if (pin.approvalStatus !== 'CANDIDATE' && pin.approvalStatus !== 'APPROVED') {
    throw new SchemaReleaseError('INVALID_PIN', 'Schema approval status is unknown');
  }
}

/**
 * Compiled from the archived official file on 2026-11-15. It remains a
 * candidate: no CA reviewer has approved the release combination (LSR-ITR1-08).
 */
export const CANDIDATE_ITR1_SCHEMA_V1_1: SchemaReleasePin = Object.freeze({
  schemaReleaseId: 'c1d0f0a0-0000-4000-8000-000000000001',
  formCode: 'ITR-1',
  assessmentYear: '2026-27',
  utilityVersion: '1.2.5',
  schemaFileName: 'ITR-1_2026_Main_V1.1.json',
  schemaVersion: 'V1.1',
  releaseDate: '2026-06-30',
  schemaSha256: '6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-06/ITR-1_2026_Main_V1.1.json',
  retrievedOn: '2026-11-15',
  approvalStatus: 'CANDIDATE',
});

/** Populated only after the CA reviewer approves an exact release combination. */
export const PINNED_SCHEMA_RELEASES: readonly SchemaReleasePin[] = Object.freeze([]);

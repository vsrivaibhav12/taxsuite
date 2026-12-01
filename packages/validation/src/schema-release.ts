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

/**
 * ITR-4 V1.1 for AY 2026-27, archived locally. Owner-unverified like the ITR-1 pin. The
 * retrieval date is the knowledge-base archive date; the portal's own utility version for the
 * JSON schema is not stated in the archive, so the Excel utility version (1.2) is recorded.
 */
export const CANDIDATE_ITR4_SCHEMA_V1_1: SchemaReleasePin = Object.freeze({
  schemaReleaseId: 'c1d0f0a0-0000-4000-8000-000000000011',
  formCode: 'ITR-4',
  assessmentYear: '2026-27',
  utilityVersion: '1.2',
  schemaFileName: 'ITR-4_2026_Main_V1.1.json',
  schemaVersion: 'V1.1',
  releaseDate: '2026-06-30',
  schemaSha256: '5e9af50083ad92faa684a02ae51693189b43df16b92c1da5a184026fc5cdc2ac',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-07/ITR-4_2026_Main_V1.1.json',
  retrievedOn: '2026-11-15',
  approvalStatus: 'CANDIDATE',
});

/** ITR-2 V1.2 for AY 2026-27, archived locally. Owner-unverified. */
export const CANDIDATE_ITR2_SCHEMA_V1_2: SchemaReleasePin = Object.freeze({
  schemaReleaseId: 'c1d0f0a0-0000-4000-8000-000000000021',
  formCode: 'ITR-2',
  assessmentYear: '2026-27',
  utilityVersion: '1.5',
  schemaFileName: 'ITR-2_2026_Main_V1.2.json',
  schemaVersion: 'V1.2',
  releaseDate: '2026-08-13',
  schemaSha256: '4e34389cb1cb1a0d9261fc6db8594d9bdfaf761f13d4af6b84c1862510e2aeeb',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-08/ITR-2_2026_Main_V1.2.json',
  retrievedOn: '2026-11-15',
  approvalStatus: 'CANDIDATE',
});

/**
 * ITR-3 V1.1 for AY 2026-27, archived locally (source URL from the download log of 2026-11-15; the
 * Excel utility is v1.4 per the schema catalogue). Owner-unverified like the other pins.
 */
export const CANDIDATE_ITR3_SCHEMA_V1_1: SchemaReleasePin = Object.freeze({
  schemaReleaseId: 'c1d0f0a0-0000-4000-8000-000000000031',
  formCode: 'ITR-3',
  assessmentYear: '2026-27',
  utilityVersion: '1.4',
  schemaFileName: 'ITR-3_2026_Main_V1.1.json',
  schemaVersion: 'V1.1',
  releaseDate: '2026-06-30',
  schemaSha256: '66f4bd705e0e0788fdacb37eb297ace56749d791b84f2f170f4da84236c25e8b',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-07/ITR-3_2026_Main_V1.1.json',
  retrievedOn: '2026-11-15',
  approvalStatus: 'CANDIDATE',
});

/**
 * ITR-5 V1.1 for AY 2026-27, archived locally; source URL from source_manifest.json (ITR5-SCHEMA-AY2026-27),
 * release verified 5 Aug 2026 on the portal snapshot. The retrieval date is the archive date shared with the
 * other pins; the Excel utility is v1.6 per the schema catalogue. Owner-unverified.
 */
export const CANDIDATE_ITR5_SCHEMA_V1_1: SchemaReleasePin = Object.freeze({
  schemaReleaseId: 'c1d0f0a0-0000-4000-8000-000000000051',
  formCode: 'ITR-5',
  assessmentYear: '2026-27',
  utilityVersion: '1.6',
  schemaFileName: 'ITR-5_2026_Main_V1.1.json',
  schemaVersion: 'V1.1',
  releaseDate: '2026-08-05',
  schemaSha256: '3bb5f158f63556c3b91706de2901dba7e4c71039e12ec7a181c4dfc96fead6a9',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-08/ITR-5_2026_Main_V1.1.json',
  retrievedOn: '2026-11-15',
  approvalStatus: 'CANDIDATE',
});

/** Candidate schema pins by form and by file hash; the application looks a pin up here. */
export const CANDIDATE_SCHEMA_PINS: readonly SchemaReleasePin[] = Object.freeze([
  CANDIDATE_ITR1_SCHEMA_V1_1,
  CANDIDATE_ITR4_SCHEMA_V1_1,
  CANDIDATE_ITR2_SCHEMA_V1_2,
  CANDIDATE_ITR3_SCHEMA_V1_1,
  CANDIDATE_ITR5_SCHEMA_V1_1,
]);

export function candidatePinForForm(formCode: string): SchemaReleasePin | undefined {
  return CANDIDATE_SCHEMA_PINS.find((pin) => pin.formCode === formCode);
}

export function candidatePinForSha(sha256: string): SchemaReleasePin | undefined {
  return CANDIDATE_SCHEMA_PINS.find((pin) => pin.schemaSha256 === sha256);
}

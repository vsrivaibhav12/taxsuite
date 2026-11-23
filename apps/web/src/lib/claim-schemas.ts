import type { components } from '@taxsuite/api-client';

type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxCredit = components['schemas']['TaxCredit'];

type EvidenceStatus = DeductionClaim['evidenceStatus'];
type CreditType = TaxCredit['creditType'];

/** Mirrors the application enum; the API remains authoritative. */
export const EVIDENCE_STATUS_VALUES = [
  'NOT_REVIEWED',
  'SUPPORTED',
  'PARTIAL',
  'UNSUPPORTED',
  'NOT_REQUIRED',
] as const satisfies readonly EvidenceStatus[];

export const EVIDENCE_STATUS_LABELS: Readonly<Record<EvidenceStatus, string>> = Object.freeze({
  NOT_REVIEWED: 'Not reviewed',
  SUPPORTED: 'Supported by evidence',
  PARTIAL: 'Partly supported',
  UNSUPPORTED: 'Not supported',
  NOT_REQUIRED: 'Evidence not required',
});

/** Mirrors the application enum; the API remains authoritative. */
export const CREDIT_TYPE_VALUES = [
  'TDS',
  'TCS',
  'ADVANCE_TAX',
  'SELF_ASSESSMENT_TAX',
  'FOREIGN_TAX_CREDIT',
  'OTHER',
] as const satisfies readonly CreditType[];

export const CREDIT_TYPE_LABELS: Readonly<Record<CreditType, string>> = Object.freeze({
  TDS: 'TDS',
  TCS: 'TCS',
  ADVANCE_TAX: 'Advance tax',
  SELF_ASSESSMENT_TAX: 'Self-assessment tax',
  FOREIGN_TAX_CREDIT: 'Foreign tax credit',
  OTHER: 'Other',
});

import { z } from 'zod';
import type { components } from '@taxsuite/api-client';
import { requiredAmount } from './decimal-amount';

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

const PROVISION_CODE = /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const sourceReference = z
  .string()
  .trim()
  .max(300, { message: 'Keep the source reference to 300 characters or fewer.' });

export const deductionFormSchema = z.object({
  provisionCode: z.string().trim().regex(PROVISION_CODE, {
    message:
      'Start with a letter and use 2–64 letters, digits, dots, dashes or underscores, for example SEC_80C.',
  }),
  claimedAmount: requiredAmount(
    'Enter the claimed amount as a number with up to two decimals, for example 150000.00.',
  ),
  evidenceStatus: z.enum(EVIDENCE_STATUS_VALUES),
  sourceReference,
});

export type DeductionFormValues = z.infer<typeof deductionFormSchema>;

export const creditFormSchema = z.object({
  creditType: z.enum(CREDIT_TYPE_VALUES),
  amountClaimed: requiredAmount(
    'Enter the claimed amount as a number with up to two decimals, for example 50000.00.',
  ),
  deductorOrBank: z
    .string()
    .trim()
    .max(300, { message: 'Keep the deductor or bank to 300 characters or fewer.' }),
  challanOrReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the challan or reference to 300 characters or fewer.' }),
  paymentDate: z
    .string()
    .trim()
    .refine((value) => value === '' || ISO_DATE.test(value), {
      message: 'Use a date in YYYY-MM-DD form, or leave it empty.',
    }),
  sourceReference,
});

export type CreditFormValues = z.infer<typeof creditFormSchema>;

export interface DeductionClaimPayload {
  provisionCode?: string;
  claimedAmount: string;
  evidenceStatus: EvidenceStatus;
  sourceReference: string | null;
}

export interface TaxCreditPayload {
  creditType?: CreditType;
  amountClaimed: string;
  deductorOrBank: string | null;
  challanOrReference: string | null;
  paymentDate: string | null;
  sourceReference: string | null;
}

const textOrNull = (value: string): string | null => (value === '' ? null : value);

/** Records what the preparer states. It never sets eligible or approved amounts. */
export function buildDeductionPayload(values: DeductionFormValues): DeductionClaimPayload {
  return {
    provisionCode: values.provisionCode,
    claimedAmount: values.claimedAmount,
    evidenceStatus: values.evidenceStatus,
    sourceReference: textOrNull(values.sourceReference),
  };
}

/** Updates never resend the provision code, which the merge-patch contract does not accept. */
export function buildDeductionPatch(values: DeductionFormValues): DeductionClaimPayload {
  return {
    claimedAmount: values.claimedAmount,
    evidenceStatus: values.evidenceStatus,
    sourceReference: textOrNull(values.sourceReference),
  };
}

/** Records the claim only; matched amounts come from reconciliation, not this form. */
export function buildCreditPayload(values: CreditFormValues): TaxCreditPayload {
  return {
    creditType: values.creditType,
    amountClaimed: values.amountClaimed,
    deductorOrBank: textOrNull(values.deductorOrBank),
    challanOrReference: textOrNull(values.challanOrReference),
    paymentDate: textOrNull(values.paymentDate),
    sourceReference: textOrNull(values.sourceReference),
  };
}

/** Updates never resend the credit type, which the merge-patch contract does not accept. */
export function buildCreditPatch(values: CreditFormValues): TaxCreditPayload {
  return {
    amountClaimed: values.amountClaimed,
    deductorOrBank: textOrNull(values.deductorOrBank),
    challanOrReference: textOrNull(values.challanOrReference),
    paymentDate: textOrNull(values.paymentDate),
    sourceReference: textOrNull(values.sourceReference),
  };
}

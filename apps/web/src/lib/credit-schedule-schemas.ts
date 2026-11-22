import { z } from 'zod';
import { requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

/**
 * The four credit kinds the schedule records. Each keeps the payer or deductor,
 * the amount, the date and the reference that a later reconciliation against
 * Form 16, Form 26AS or AIS can match on. The labels are wording only: they
 * assert no rate, eligibility or timing rule.
 */
export const CREDIT_KINDS = [
  {
    code: 'TDS',
    label: 'TDS',
    payerLabel: 'Deductor',
    referenceLabel: 'TDS certificate or Form 16/16A reference',
    dateLabel: 'Date of deduction or credit (optional)',
  },
  {
    code: 'TCS',
    label: 'TCS',
    payerLabel: 'Collector',
    referenceLabel: 'TCS certificate reference',
    dateLabel: 'Date of collection or credit (optional)',
  },
  {
    code: 'ADVANCE_TAX',
    label: 'Advance tax',
    payerLabel: 'Bank where paid',
    referenceLabel: 'Challan reference (BSR code and serial number)',
    dateLabel: 'Date of payment',
  },
  {
    code: 'SELF_ASSESSMENT_TAX',
    label: 'Self-assessment tax',
    payerLabel: 'Bank where paid',
    referenceLabel: 'Challan reference (BSR code and serial number)',
    dateLabel: 'Date of payment',
  },
] as const;

export type CreditKindCode = (typeof CREDIT_KINDS)[number]['code'];

const KIND_CODES = CREDIT_KINDS.map((kind) => kind.code) as [CreditKindCode, ...CreditKindCode[]];

export function creditKind(code: string): (typeof CREDIT_KINDS)[number] | undefined {
  return CREDIT_KINDS.find((kind) => kind.code === code);
}

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const creditScheduleSchema = z.object({
  creditType: z.enum(KIND_CODES, { message: 'Choose the kind of tax credit.' }),
  amountClaimed: requiredAmount(
    'Enter the amount as a number with up to two decimals, for example 50000.00.',
  ),
  deductorOrBank: z
    .string()
    .trim()
    .max(300, { message: 'Keep the name to 300 characters or fewer.' }),
  challanOrReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the reference to 300 characters or fewer.' }),
  paymentDate: z
    .string()
    .trim()
    .refine((value) => value === '' || isCalendarDate(value), {
      message: 'Use a real calendar date in YYYY-MM-DD form, or leave it empty.',
    }),
  sourceDocumentId: z
    .string()
    .trim()
    .refine((value) => value === '' || UUID.test(value), {
      message: 'Choose a source document for this case, or leave it empty.',
    }),
  sourceReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the source reference to 300 characters or fewer.' }),
});

export type CreditScheduleValues = z.infer<typeof creditScheduleSchema>;

const textOrNull = (value: string): string | null => (value === '' ? null : value);

export interface CreditSchedulePayload {
  creditType?: CreditKindCode;
  amountClaimed: string;
  deductorOrBank: string | null;
  challanOrReference: string | null;
  paymentDate: string | null;
  sourceDocumentId: string | null;
  sourceReference: string;
}

/**
 * Records the claim only. The matched amount belongs to reconciliation (REC-002)
 * and is never set here, so a later import can match without changing this model.
 */
export function buildCreditSchedulePayload(values: CreditScheduleValues): CreditSchedulePayload {
  return {
    creditType: values.creditType,
    amountClaimed: values.amountClaimed,
    deductorOrBank: textOrNull(values.deductorOrBank),
    challanOrReference: textOrNull(values.challanOrReference),
    paymentDate: textOrNull(values.paymentDate),
    sourceDocumentId: textOrNull(values.sourceDocumentId),
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
  };
}

/** The credit type is fixed after creation; autosave sends only changed fields. */
export function creditSchedulePatchForChanges(
  previous: CreditScheduleValues,
  next: CreditScheduleValues,
): Partial<Omit<CreditSchedulePayload, 'creditType'>> | null {
  const patch: Partial<Omit<CreditSchedulePayload, 'creditType'>> = {};
  if (next.amountClaimed !== previous.amountClaimed) patch.amountClaimed = next.amountClaimed;
  if (next.deductorOrBank !== previous.deductorOrBank) {
    patch.deductorOrBank = textOrNull(next.deductorOrBank);
  }
  if (next.challanOrReference !== previous.challanOrReference) {
    patch.challanOrReference = textOrNull(next.challanOrReference);
  }
  if (next.paymentDate !== previous.paymentDate) patch.paymentDate = textOrNull(next.paymentDate);
  if (next.sourceDocumentId !== previous.sourceDocumentId) {
    patch.sourceDocumentId = textOrNull(next.sourceDocumentId);
  }
  if (next.sourceReference !== previous.sourceReference) {
    patch.sourceReference =
      next.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : next.sourceReference;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Totals in integer paise so no floating point is involved. */
export function sumPaise(amounts: readonly string[]): bigint {
  return amounts.reduce((total, amount) => {
    const [whole = '0', fraction = ''] = amount.split('.');
    return total + BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  }, 0n);
}

export function formatPaise(paise: bigint): string {
  return `${paise / 100n}.${(paise % 100n).toString().padStart(2, '0')}`;
}

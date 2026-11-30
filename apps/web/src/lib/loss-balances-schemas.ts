import { z } from 'zod';
import { DECIMAL_TWO_PLACES, requiredAmount } from './decimal-amount';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Income-year code the engine and ITR adapters read, e.g. FY2023-24. */
const PERIOD_CODE = /^(?:FY|TY)\d{4}-\d{2}$/;

export const MANUAL_ENTRY_REFERENCE = 'Manual entry';
export const ZERO_AMOUNT = '0.00';

export const LOSS_HEAD_OPTIONS = [
  { code: 'HOUSE_PROPERTY', label: 'House property loss (s.71B)' },
  {
    code: 'BUSINESS_NON_SPECULATIVE',
    label: 'Business / profession — non-speculative (s.72)',
  },
  { code: 'BUSINESS_SPECULATIVE', label: 'Speculative business (s.73)' },
  { code: 'SPECIFIED_BUSINESS_35AD', label: 'Specified business u/s 35AD (s.73A)' },
  { code: 'CAPITAL_GAINS_STCL', label: 'Short-term capital loss (s.74)' },
  { code: 'CAPITAL_GAINS_LTCL', label: 'Long-term capital loss (s.74)' },
  { code: 'OWNING_MAINTAINING_RACE_HORSES', label: 'Owning & maintaining race horses (s.74A)' },
  { code: 'UNABSORBED_DEPRECIATION', label: 'Unabsorbed depreciation (s.32(2))' },
] as const;

export type LossHeadCode = (typeof LOSS_HEAD_OPTIONS)[number]['code'];

const LOSS_HEAD_CODES = LOSS_HEAD_OPTIONS.map((entry) => entry.code) as [
  LossHeadCode,
  ...LossHeadCode[],
];

export const LOSS_TYPE_OPTIONS = [
  { code: 'BROUGHT_FORWARD', label: 'Brought-forward loss' },
  { code: 'CURRENT_YEAR', label: 'Current-year loss' },
] as const;

export type LossTypeCode = (typeof LOSS_TYPE_OPTIONS)[number]['code'];

const LOSS_TYPE_CODES = LOSS_TYPE_OPTIONS.map((entry) => entry.code) as [
  LossTypeCode,
  ...LossTypeCode[],
];

export const SECTION_139_1_STATUSES = [
  { code: 'FILED_WITHIN_DUE_DATE', label: 'Filed u/s 139(1) within due date' },
  { code: 'BELATED_139_4', label: 'Belated u/s 139(4) (s.80 restriction flag)' },
  { code: 'NOT_VERIFIED', label: 'Original filing timeliness not verified' },
] as const;

export type Section139_1StatusCode = (typeof SECTION_139_1_STATUSES)[number]['code'];

const FILING_TIMELINESS_CODES = SECTION_139_1_STATUSES.map((entry) => entry.code) as [
  Section139_1StatusCode,
  ...Section139_1StatusCode[],
];

export const ROLL_FORWARD_STATUSES = [
  { code: 'PENDING_CONFIRMATION', label: 'Pending prior-year roll-forward confirmation' },
  { code: 'CONFIRMED_FROM_PRIOR_ITR', label: 'Confirmed against prior-year ITR / Schedule CFL' },
  { code: 'MANUAL_ENTRY', label: 'Manual entry (prior ITR not attached)' },
] as const;

export type RollForwardStatusCode = (typeof ROLL_FORWARD_STATUSES)[number]['code'];

const ROLL_FORWARD_CODES = ROLL_FORWARD_STATUSES.map((entry) => entry.code) as [
  RollForwardStatusCode,
  ...RollForwardStatusCode[],
];

export const VERIFIED_STATUSES = ['UNVERIFIED', 'VERIFIED', 'DISPUTED'] as const;
export type VerifiedStatusCode = (typeof VERIFIED_STATUSES)[number];

export const VERIFIED_STATUS_LABELS: Readonly<Record<VerifiedStatusCode, string>> = Object.freeze({
  UNVERIFIED: 'Unverified',
  VERIFIED: 'Verified',
  DISPUTED: 'Disputed',
});

export function lossHeadLabel(code: string | null | undefined): string {
  return LOSS_HEAD_OPTIONS.find((entry) => entry.code === code)?.label ?? code ?? '—';
}

export function lossTypeLabel(code: string | null | undefined): string {
  return LOSS_TYPE_OPTIONS.find((entry) => entry.code === code)?.label ?? code ?? '—';
}

export function section139_1Label(code: unknown): string {
  if (typeof code !== 'string') return 'Not specified';
  return SECTION_139_1_STATUSES.find((entry) => entry.code === code)?.label ?? code;
}

export function rollForwardLabel(code: unknown): string {
  if (typeof code !== 'string') return 'Pending confirmation';
  return ROLL_FORWARD_STATUSES.find((entry) => entry.code === code)?.label ?? code;
}

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const lossBalanceFormSchema = z.object({
  lossHeadCode: z.enum(LOSS_HEAD_CODES, { message: 'Choose the loss head.' }),
  lossTypeCode: z.enum(LOSS_TYPE_CODES, { message: 'Choose the loss type.' }),
  originPeriodCode: z.string().trim().regex(PERIOD_CODE, {
    message: 'Enter the income year the loss arose in, as FY2023-24.',
  }),
  section139_1Status: z.enum(FILING_TIMELINESS_CODES, {
    message: 'Select original return filing timeliness u/s 139(1).',
  }),
  openingAmount: requiredAmount(
    'Enter opening loss balance as a number with up to two decimals, for example 150000.00.',
  ),
  carryForwardExpiryDate: z
    .string()
    .trim()
    .refine((value) => value === '' || isCalendarDate(value), {
      message: 'Use a valid calendar date in YYYY-MM-DD form, or leave it empty.',
    }),
  verifiedStatus: z.enum(VERIFIED_STATUSES, { message: 'Choose verification status.' }),
  rollForwardStatus: z.enum(ROLL_FORWARD_CODES, {
    message: 'Choose prior-year roll-forward confirmation status.',
  }),
  priorReturnAckNumber: z
    .string()
    .trim()
    .max(40, { message: 'Keep the acknowledgement number to 40 characters or fewer.' }),
  priorReturnFilingDate: z
    .string()
    .trim()
    .refine((value) => value === '' || isCalendarDate(value), {
      message: 'Use a valid calendar date in YYYY-MM-DD form, or leave it empty.',
    }),
  sourceReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the source reference to 300 characters or fewer.' }),
  note: z.string().trim().max(500, { message: 'Keep the note to 500 characters or fewer.' }),
});

export type LossBalanceFormValues = z.infer<typeof lossBalanceFormSchema>;

export interface LossBalancePayload {
  lossHeadCode?: LossHeadCode;
  lossTypeCode?: LossTypeCode;
  originPeriodCode?: string;
  openingAmount: string;
  utilisedAmount?: string;
  closingAmount?: string;
  carryForwardExpiryDate?: string | null;
  verifiedStatus: VerifiedStatusCode;
  sourceReference: string;
  details: Record<string, unknown>;
}

export type LossBalancePatchBody = Partial<
  Omit<
    LossBalancePayload,
    'lossHeadCode' | 'lossTypeCode' | 'originPeriodCode' | 'utilisedAmount' | 'closingAmount'
  >
>;

function buildDetails(values: LossBalanceFormValues): Record<string, unknown> {
  const details: Record<string, unknown> = {
    section139_1Status: values.section139_1Status,
    rollForwardStatus: values.rollForwardStatus,
  };
  if (values.priorReturnAckNumber !== '') {
    details.priorReturnAckNumber = values.priorReturnAckNumber;
  }
  if (values.priorReturnFilingDate !== '') {
    details.priorReturnFilingDate = values.priorReturnFilingDate;
  }
  if (values.note !== '') {
    details.note = values.note;
  }
  return details;
}

/**
 * On creation, `utilisedAmount` starts at `0.00` and `closingAmount` starts equal
 * to `openingAmount`; both remain server/rule-owned and are never recomputed or
 * mutated by browser edits.
 */
export function buildLossBalancePayload(values: LossBalanceFormValues): LossBalancePayload {
  return {
    lossHeadCode: values.lossHeadCode,
    lossTypeCode: values.lossTypeCode,
    originPeriodCode: values.originPeriodCode,
    openingAmount: values.openingAmount,
    utilisedAmount: ZERO_AMOUNT,
    closingAmount: values.openingAmount,
    ...(values.carryForwardExpiryDate !== ''
      ? { carryForwardExpiryDate: values.carryForwardExpiryDate }
      : {}),
    verifiedStatus: values.verifiedStatus,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

/**
 * Loss head, loss type, and origin period are fixed after creation; utilised and
 * closing amounts are server/rule-owned and never patched from the browser.
 */
export function lossBalancePatchForChanges(
  previous: LossBalanceFormValues,
  next: LossBalanceFormValues,
): LossBalancePatchBody | null {
  const patch: LossBalancePatchBody = {};
  if (next.openingAmount !== previous.openingAmount) patch.openingAmount = next.openingAmount;
  if (next.carryForwardExpiryDate !== previous.carryForwardExpiryDate) {
    patch.carryForwardExpiryDate =
      next.carryForwardExpiryDate === '' ? null : next.carryForwardExpiryDate;
  }
  if (next.verifiedStatus !== previous.verifiedStatus) {
    patch.verifiedStatus = next.verifiedStatus;
  }
  if (next.sourceReference !== previous.sourceReference) {
    patch.sourceReference =
      next.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : next.sourceReference;
  }
  if (
    next.section139_1Status !== previous.section139_1Status ||
    next.rollForwardStatus !== previous.rollForwardStatus ||
    next.priorReturnAckNumber !== previous.priorReturnAckNumber ||
    next.priorReturnFilingDate !== previous.priorReturnFilingDate ||
    next.note !== previous.note
  ) {
    patch.details = buildDetails(next);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

function toPaise(value: string): bigint {
  if (!DECIMAL_TWO_PLACES.test(value.trim())) return 0n;
  const [whole = '0', fraction = ''] = value.trim().split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function sumAmountPaise(amounts: ReadonlyArray<string | null | undefined>): bigint {
  return amounts.reduce((total, amount) => {
    if (typeof amount !== 'string' || amount.trim() === '') return total;
    return total + toPaise(amount);
  }, 0n);
}

export function formatPaise(paise: bigint): string {
  const whole = paise / 100n;
  const fraction = (paise % 100n).toString().padStart(2, '0');
  return `${whole}.${fraction}`;
}

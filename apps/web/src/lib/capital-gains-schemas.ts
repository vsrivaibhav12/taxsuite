import { z } from 'zod';
import { DECIMAL_TWO_PLACES, optionalAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const QUANTITY_DECIMAL = /^\d+(\.\d{1,8})?$/;

export const MANUAL_ENTRY_REFERENCE = 'Manual entry';
export const ZERO_AMOUNT = '0.00';

/**
 * Asset categories supported by CapitalGainsSchedule. No holding-period
 * classification, s.55(2)(ac) grandfathering computation, s.111A/112A rate or
 * exemption, or s.115BBH computation is performed in the browser (R2, R7).
 */
export const CAPITAL_ASSET_CATEGORIES = [
  {
    code: 'LISTED_EQUITY',
    label: 'Listed equity shares',
    supportsGrandfatheringFmv: true,
    supportsStt: true,
  },
  {
    code: 'EQUITY_MF',
    label: 'Equity-oriented mutual fund / ETF',
    supportsGrandfatheringFmv: true,
    supportsStt: true,
  },
  {
    code: 'DEBT_OTHER_MF',
    label: 'Debt / other mutual fund',
    supportsGrandfatheringFmv: false,
    supportsStt: false,
  },
  {
    code: 'IMMOVABLE_PROPERTY',
    label: 'Immovable property (land / building)',
    supportsGrandfatheringFmv: false,
    supportsStt: false,
  },
  {
    code: 'UNLISTED_SHARES',
    label: 'Unlisted shares / securities',
    supportsGrandfatheringFmv: false,
    supportsStt: false,
  },
  {
    code: 'VDA_CRYPTO',
    label: 'Virtual digital asset (s.115BBH)',
    supportsGrandfatheringFmv: false,
    supportsStt: false,
  },
] as const;

export type CapitalAssetCategoryCode = (typeof CAPITAL_ASSET_CATEGORIES)[number]['code'];

const CATEGORY_CODES = CAPITAL_ASSET_CATEGORIES.map((entry) => entry.code) as [
  CapitalAssetCategoryCode,
  ...CapitalAssetCategoryCode[],
];

export const CAPITAL_TRANSACTION_TYPES = [
  { code: 'TRANSFER', label: 'Transfer / Sale' },
  { code: 'ACQUISITION', label: 'Acquisition / Purchase' },
  { code: 'CORPORATE_ACTION', label: 'Corporate action' },
  { code: 'OTHER', label: 'Other' },
] as const;

export type CapitalTransactionTypeCode = (typeof CAPITAL_TRANSACTION_TYPES)[number]['code'];

const TRANSACTION_TYPE_CODES = CAPITAL_TRANSACTION_TYPES.map((entry) => entry.code) as [
  CapitalTransactionTypeCode,
  ...CapitalTransactionTypeCode[],
];

export function assetCategoryOf(
  code: string | null | undefined,
): (typeof CAPITAL_ASSET_CATEGORIES)[number] | undefined {
  return CAPITAL_ASSET_CATEGORIES.find((entry) => entry.code === code);
}

export function transactionTypeLabel(code: string | null | undefined): string {
  return CAPITAL_TRANSACTION_TYPES.find((entry) => entry.code === code)?.label ?? code ?? '—';
}

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const capitalTransactionFormSchema = z
  .object({
    assetClass: z.enum(CATEGORY_CODES, { message: 'Choose the asset category.' }),
    transactionType: z.enum(TRANSACTION_TYPE_CODES, { message: 'Choose the transaction type.' }),
    assetDescription: z
      .string()
      .trim()
      .min(1, { message: 'Enter an asset description (security, fund, or property).' })
      .max(200, { message: 'Keep the asset description to 200 characters or fewer.' }),
    assetIdentifier: z
      .string()
      .trim()
      .max(120, { message: 'Keep the ISIN / asset identifier to 120 characters or fewer.' }),
    acquisitionDate: z
      .string()
      .trim()
      .refine((value) => value === '' || isCalendarDate(value), {
        message: 'Use a valid calendar date in YYYY-MM-DD form, or leave it empty.',
      }),
    transferDate: z
      .string()
      .trim()
      .refine((value) => value === '' || isCalendarDate(value), {
        message: 'Use a valid calendar date in YYYY-MM-DD form, or leave it empty.',
      }),
    quantity: z
      .string()
      .trim()
      .refine((value) => value === '' || QUANTITY_DECIMAL.test(value), {
        message: 'Enter quantity as a non-negative decimal with up to 8 decimal places.',
      }),
    grossConsideration: optionalAmount(
      'Enter full value of consideration as a decimal string with up to two places.',
    ),
    acquisitionCost: optionalAmount(
      'Enter cost of acquisition as a decimal string with up to two places.',
    ),
    improvementCost: optionalAmount(
      'Enter cost of improvement as a decimal string with up to two places.',
    ),
    transferExpenses: optionalAmount(
      'Enter transfer expenses as a decimal string with up to two places.',
    ),
    sttAmount: optionalAmount('Enter STT paid as a decimal string with up to two places.'),
    fmv31Jan2018: optionalAmount(
      'Enter FMV on 31-Jan-2018 as a decimal string with up to two places.',
    ),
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
    note: z.string().trim().max(500, { message: 'Keep the note to 500 characters or fewer.' }),
  })
  .superRefine((values, ctx) => {
    if (
      values.acquisitionDate !== '' &&
      values.transferDate !== '' &&
      values.transferDate < values.acquisitionDate
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['transferDate'],
        message: 'Transfer date cannot be earlier than acquisition date.',
      });
    }
    if (values.transactionType === 'TRANSFER' && values.grossConsideration === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['grossConsideration'],
        message: 'Enter full value of consideration for a transfer transaction.',
      });
    }
  });

export type CapitalTransactionFormValues = z.infer<typeof capitalTransactionFormSchema>;

export interface CapitalTransactionPayload {
  assetClass: CapitalAssetCategoryCode;
  assetIdentifier?: string | null;
  transactionType: CapitalTransactionTypeCode;
  acquisitionDate?: string | null;
  transferDate?: string | null;
  quantity?: string | null;
  grossConsideration?: string | null;
  transferExpenses: string;
  acquisitionCost?: string | null;
  improvementCost: string;
  sttAmount: string;
  sourceDocumentId: string | null;
  sourceReference: string;
  details: Record<string, unknown>;
}

export type CapitalTransactionPatchBody = Partial<CapitalTransactionPayload>;

const amountOrZero = (value: string): string => (value === '' ? ZERO_AMOUNT : value);
const textOrNull = (value: string): string | null => (value === '' ? null : value);

function buildDetails(values: CapitalTransactionFormValues): Record<string, unknown> {
  const category = assetCategoryOf(values.assetClass);
  const details: Record<string, unknown> = {
    assetDescription: values.assetDescription,
  };
  if (category?.supportsGrandfatheringFmv && values.fmv31Jan2018 !== '') {
    details.fmv31Jan2018 = values.fmv31Jan2018;
  }
  if (values.note !== '') {
    details.note = values.note;
  }
  return details;
}

export function buildCapitalTransactionPayload(
  values: CapitalTransactionFormValues,
): CapitalTransactionPayload {
  return {
    assetClass: values.assetClass,
    ...(values.assetIdentifier !== '' ? { assetIdentifier: values.assetIdentifier } : {}),
    transactionType: values.transactionType,
    ...(values.acquisitionDate !== '' ? { acquisitionDate: values.acquisitionDate } : {}),
    ...(values.transferDate !== '' ? { transferDate: values.transferDate } : {}),
    ...(values.quantity !== '' ? { quantity: values.quantity } : {}),
    ...(values.grossConsideration !== '' ? { grossConsideration: values.grossConsideration } : {}),
    transferExpenses: amountOrZero(values.transferExpenses),
    ...(values.acquisitionCost !== '' ? { acquisitionCost: values.acquisitionCost } : {}),
    improvementCost: amountOrZero(values.improvementCost),
    sttAmount: amountOrZero(values.sttAmount),
    sourceDocumentId: textOrNull(values.sourceDocumentId),
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

export function capitalTransactionPatchForChanges(
  previous: CapitalTransactionFormValues,
  next: CapitalTransactionFormValues,
): CapitalTransactionPatchBody | null {
  const patch: CapitalTransactionPatchBody = {};
  if (next.assetClass !== previous.assetClass) patch.assetClass = next.assetClass;
  if (next.assetIdentifier !== previous.assetIdentifier) {
    patch.assetIdentifier = textOrNull(next.assetIdentifier);
  }
  if (next.transactionType !== previous.transactionType) {
    patch.transactionType = next.transactionType;
  }
  if (next.acquisitionDate !== previous.acquisitionDate) {
    patch.acquisitionDate = textOrNull(next.acquisitionDate);
  }
  if (next.transferDate !== previous.transferDate) {
    patch.transferDate = textOrNull(next.transferDate);
  }
  if (next.quantity !== previous.quantity) patch.quantity = textOrNull(next.quantity);
  if (next.grossConsideration !== previous.grossConsideration) {
    patch.grossConsideration = textOrNull(next.grossConsideration);
  }
  if (next.transferExpenses !== previous.transferExpenses) {
    patch.transferExpenses = amountOrZero(next.transferExpenses);
  }
  if (next.acquisitionCost !== previous.acquisitionCost) {
    patch.acquisitionCost = textOrNull(next.acquisitionCost);
  }
  if (next.improvementCost !== previous.improvementCost) {
    patch.improvementCost = amountOrZero(next.improvementCost);
  }
  if (next.sttAmount !== previous.sttAmount) {
    patch.sttAmount = amountOrZero(next.sttAmount);
  }
  if (next.sourceDocumentId !== previous.sourceDocumentId) {
    patch.sourceDocumentId = textOrNull(next.sourceDocumentId);
  }
  if (next.sourceReference !== previous.sourceReference) {
    patch.sourceReference =
      next.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : next.sourceReference;
  }
  if (
    next.assetClass !== previous.assetClass ||
    next.assetDescription !== previous.assetDescription ||
    next.fmv31Jan2018 !== previous.fmv31Jan2018 ||
    next.note !== previous.note
  ) {
    patch.details = buildDetails(next);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export function capitalTransactionProvenance(item: {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}): string {
  if (item.sourceDocumentId) return item.sourceReference ?? 'Linked source document';
  return item.sourceReference ?? MANUAL_ENTRY_REFERENCE;
}

function toPaise(value: string): bigint {
  if (!DECIMAL_TWO_PLACES.test(value.trim())) return 0n;
  const [whole = '0', fraction = ''] = value.trim().split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function sumOptionalAmountPaise(amounts: ReadonlyArray<string | null | undefined>): bigint {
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

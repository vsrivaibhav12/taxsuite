import { z } from 'zod';
import { requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The three agreed Other Sources categories. `subheadCode` is the only value the
 * engine reads (`other-sources.ts` treats the exact subhead `BANK_INTEREST` as the
 * bank-interest component that the 80TTA base uses). The catalogue therefore
 * maps each category to the subhead it must carry and nothing else:
 *
 * - savings account interest -> `BANK_INTEREST` (the engine's existing bank-interest component)
 * - fixed deposit interest   -> `FIXED_DEPOSIT_INTEREST` (not part of the bank-interest component)
 * - dividends                -> `DIVIDEND`
 *
 * No category here asserts a tax rate, exemption, deduction eligibility or TDS
 * treatment; whether fixed deposit interest should join any deduction base is a
 * legal question left to the CA specification.
 */
export const OTHER_SOURCE_CATEGORIES = [
  {
    code: 'SAVINGS_ACCOUNT_INTEREST',
    subheadCode: 'BANK_INTEREST',
    label: 'Savings account interest',
    sourceLabel: 'Bank or institution',
  },
  {
    code: 'FIXED_DEPOSIT_INTEREST',
    subheadCode: 'FIXED_DEPOSIT_INTEREST',
    label: 'Fixed deposit interest',
    sourceLabel: 'Bank or institution',
  },
  {
    code: 'DIVIDEND',
    subheadCode: 'DIVIDEND',
    label: 'Dividends',
    sourceLabel: 'Company, fund or payer',
  },
] as const;

export type OtherSourceCategoryCode = (typeof OTHER_SOURCE_CATEGORIES)[number]['code'];

const CATEGORY_CODES = OTHER_SOURCE_CATEGORIES.map((category) => category.code) as [
  OtherSourceCategoryCode,
  ...OtherSourceCategoryCode[],
];

/** Other-source income is recorded as entered; the form never asserts an exemption. */
export const OTHER_SOURCE_EXEMPT_AMOUNT = '0.00';
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

export const otherSourceFormSchema = z.object({
  category: z.enum(CATEGORY_CODES, { message: 'Choose the category of this income.' }),
  sourceName: z
    .string()
    .trim()
    .min(1, { message: 'Enter the bank, institution or payer for this income.' })
    .max(120, { message: 'Keep the name to 120 characters or fewer.' }),
  grossAmount: requiredAmount(
    'Enter the amount as a number with up to two decimals, for example 12500.00.',
  ),
  /** Optional masked identifier, never a full account number. */
  accountReference: z
    .string()
    .trim()
    .max(40, { message: 'Keep the account reference to 40 characters or fewer.' })
    .refine((value) => !/\d{9,}/.test(value.replace(/[\s-]/g, '')), {
      message: 'Use a masked reference such as XXXX1234; do not enter a full account number.',
    }),
  /** Date a dividend arose; the s.234C proviso for dividends needs it (A-258). */
  accrualDate: z
    .string()
    .trim()
    .refine((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value), {
      message: 'Enter the date as day, month and year.',
    })
    .optional(),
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
  description: z.string().trim().max(500, { message: 'Keep the note to 500 characters or fewer.' }),
});

export type OtherSourceFormValues = z.infer<typeof otherSourceFormSchema>;

export function categoryOf(code: string): (typeof OTHER_SOURCE_CATEGORIES)[number] | undefined {
  return OTHER_SOURCE_CATEGORIES.find((category) => category.code === code);
}

/** Resolves a stored item back to a category from its details, then its subhead. */
export function categoryForItem(item: {
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
}): OtherSourceCategoryCode | null {
  const declared = item.details?.['sourceCategory'];
  if (typeof declared === 'string' && categoryOf(declared)) {
    return declared as OtherSourceCategoryCode;
  }
  return (
    OTHER_SOURCE_CATEGORIES.find((category) => category.subheadCode === item.subheadCode)?.code ??
    null
  );
}

export interface OtherSourcePayload {
  headCode?: 'OTHER_SOURCES';
  subheadCode: string;
  sourceName: string;
  grossAmount: string;
  exemptAmount: string;
  description?: string;
  sourceDocumentId: string | null;
  sourceReference: string;
  details: Record<string, string>;
}

export type OtherSourcePatch = Omit<OtherSourcePayload, 'headCode' | 'description'> & {
  description: string | null;
};

function buildDetails(values: OtherSourceFormValues): Record<string, string> {
  const details: Record<string, string> = { sourceCategory: values.category };
  if (values.accountReference !== '') details.accountReference = values.accountReference;
  if (values.category === 'DIVIDEND' && (values.accrualDate ?? '') !== '') {
    details.accrualDate = values.accrualDate as string;
  }
  return details;
}

function subheadFor(code: OtherSourceCategoryCode): string {
  return (categoryOf(code) as (typeof OTHER_SOURCE_CATEGORIES)[number]).subheadCode;
}

export function buildOtherSourcePayload(values: OtherSourceFormValues): OtherSourcePayload {
  return {
    headCode: 'OTHER_SOURCES',
    subheadCode: subheadFor(values.category),
    sourceName: values.sourceName,
    grossAmount: values.grossAmount,
    exemptAmount: OTHER_SOURCE_EXEMPT_AMOUNT,
    ...(values.description !== '' ? { description: values.description } : {}),
    sourceDocumentId: values.sourceDocumentId === '' ? null : values.sourceDocumentId,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

export type OtherSourcePatchBody = Partial<OtherSourcePatch>;

/**
 * Autosave sends only what changed. The category and the account reference share
 * the `details` object, so either change resends the complete object; a category
 * change also carries its subhead so the engine reads the right component.
 */
export function otherSourcePatchForChanges(
  previous: OtherSourceFormValues,
  next: OtherSourceFormValues,
): OtherSourcePatchBody | null {
  const patch: OtherSourcePatchBody = {};
  if (next.sourceName !== previous.sourceName) patch.sourceName = next.sourceName;
  if (next.grossAmount !== previous.grossAmount) patch.grossAmount = next.grossAmount;
  if (next.sourceReference !== previous.sourceReference) {
    patch.sourceReference =
      next.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : next.sourceReference;
  }
  if (next.sourceDocumentId !== previous.sourceDocumentId) {
    patch.sourceDocumentId = next.sourceDocumentId === '' ? null : next.sourceDocumentId;
  }
  if (next.description !== previous.description) {
    patch.description = next.description === '' ? null : next.description;
  }
  if (next.category !== previous.category) patch.subheadCode = subheadFor(next.category);
  if (
    next.category !== previous.category ||
    next.accountReference !== previous.accountReference ||
    (next.accrualDate ?? '') !== (previous.accrualDate ?? '')
  ) {
    patch.details = buildDetails(next);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export function otherSourceProvenance(item: {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}): string {
  return item.sourceReference ?? MANUAL_ENTRY_REFERENCE;
}

/** Sum of recorded gross amounts as integer paise, so no floating point is involved. */
export function sumGrossPaise(items: ReadonlyArray<{ grossAmount: string }>): bigint {
  return items.reduce((total, item) => total + toPaise(item.grossAmount), 0n);
}

function toPaise(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function formatPaise(paise: bigint): string {
  const whole = paise / 100n;
  const fraction = (paise % 100n).toString().padStart(2, '0');
  return `${whole}.${fraction}`;
}

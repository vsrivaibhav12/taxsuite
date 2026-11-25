import { z } from 'zod';
import { DECIMAL_TWO_PLACES, optionalAmount, requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * House Property subheads (occupancy types) stored on `IncomeItem.subheadCode`.
 * No s.23 annual-value formula, s.24(a) 30% standard deduction, or s.24(b)
 * interest cap is computed here or asserted by this schedule (R2, R7).
 */
export const HOUSE_PROPERTY_SUBHEADS = [
  {
    code: 'SELF_OCCUPIED',
    label: 'Self-occupied',
    grossLabel: 'Annual value (s.23(2), typically 0.00)',
  },
  {
    code: 'LET_OUT',
    label: 'Let-out',
    grossLabel: 'Gross annual rent received / receivable',
  },
  {
    code: 'DEEMED_LET_OUT',
    label: 'Deemed let-out',
    grossLabel: 'Expected annual rent / annual value',
  },
] as const;

export type HousePropertySubheadCode = (typeof HOUSE_PROPERTY_SUBHEADS)[number]['code'];

const SUBHEAD_CODES = HOUSE_PROPERTY_SUBHEADS.map((entry) => entry.code) as [
  HousePropertySubheadCode,
  ...HousePropertySubheadCode[],
];

/** House property entries record gross values; exemptions are never asserted here. */
export const HOUSE_PROPERTY_EXEMPT_AMOUNT = '0.00';
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

/** Converts a non-negative decimal string (up to 2 places) into integer hundredths (paise/bps). */
export function toPaise(value: string): bigint {
  if (!DECIMAL_TWO_PLACES.test(value.trim())) return 0n;
  const [whole = '0', fraction = ''] = value.trim().split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function formatPaise(paise: bigint): string {
  const whole = paise / 100n;
  const fraction = (paise % 100n).toString().padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function isValidCoOwnerPercent(value: string): boolean {
  const trimmed = value.trim();
  if (!DECIMAL_TWO_PLACES.test(trimmed)) return false;
  const bps = toPaise(trimmed);
  return bps > 0n && bps <= 10000n;
}

export const housePropertyFormSchema = z.object({
  subheadCode: z.enum(SUBHEAD_CODES, { message: 'Choose the property occupancy type.' }),
  propertyName: z
    .string()
    .trim()
    .min(1, { message: 'Enter a property name, address or short label.' })
    .max(120, { message: 'Keep the property label to 120 characters or fewer.' }),
  coOwnerSharePercent: z
    .string()
    .trim()
    .min(1, { message: 'Enter co-owner share percentage (e.g. 100.00 or 50.00).' })
    .refine(isValidCoOwnerPercent, {
      message: 'Co-owner share must be greater than 0 and at most 100.00 (up to 2 decimals).',
    }),
  grossAmount: requiredAmount(
    'Enter gross rent or annual value as a number with up to two decimals (0.00 for self-occupied).',
  ),
  municipalTaxesPaid: optionalAmount(
    'Enter municipal taxes paid as a number with up to two decimals, or leave it empty.',
  ),
  housingLoanInterest: optionalAmount(
    'Enter housing loan interest as a number with up to two decimals, or leave it empty.',
  ),
  lenderReference: z
    .string()
    .trim()
    .max(120, { message: 'Keep the lender reference to 120 characters or fewer.' }),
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

export type HousePropertyFormValues = z.infer<typeof housePropertyFormSchema>;

export function subheadOf(
  code: string | null | undefined,
): (typeof HOUSE_PROPERTY_SUBHEADS)[number] | undefined {
  return HOUSE_PROPERTY_SUBHEADS.find((entry) => entry.code === code);
}

export function subheadForItem(item: {
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
}): HousePropertySubheadCode | null {
  const fromSubhead = subheadOf(item.subheadCode);
  if (fromSubhead) return fromSubhead.code;
  const fromDetails = item.details?.['occupancyType'];
  if (typeof fromDetails === 'string') {
    const matched = subheadOf(fromDetails);
    if (matched) return matched.code;
  }
  return null;
}

export interface HousePropertyPayload {
  headCode?: 'HOUSE_PROPERTY';
  subheadCode: HousePropertySubheadCode;
  sourceName: string;
  grossAmount: string;
  exemptAmount: string;
  description?: string;
  sourceDocumentId: string | null;
  sourceReference: string;
  details: Record<string, string>;
}

export type HousePropertyPatch = Omit<HousePropertyPayload, 'headCode' | 'description'> & {
  description: string | null;
};

function buildDetails(values: HousePropertyFormValues): Record<string, string> {
  const details: Record<string, string> = {
    propertyName: values.propertyName,
    occupancyType: values.subheadCode,
    coOwnerSharePercent: values.coOwnerSharePercent,
  };
  if (values.municipalTaxesPaid !== '') details.municipalTaxesPaid = values.municipalTaxesPaid;
  if (values.housingLoanInterest !== '') details.housingLoanInterest = values.housingLoanInterest;
  if (values.lenderReference !== '') details.lenderReference = values.lenderReference;
  return details;
}

export function buildHousePropertyPayload(values: HousePropertyFormValues): HousePropertyPayload {
  return {
    headCode: 'HOUSE_PROPERTY',
    subheadCode: values.subheadCode,
    sourceName: values.propertyName,
    grossAmount: values.grossAmount,
    exemptAmount: HOUSE_PROPERTY_EXEMPT_AMOUNT,
    ...(values.description !== '' ? { description: values.description } : {}),
    sourceDocumentId: values.sourceDocumentId === '' ? null : values.sourceDocumentId,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

export type HousePropertyPatchBody = Partial<HousePropertyPatch>;

/**
 * Autosave sends only changed fields. Property label, occupancy, co-owner share,
 * municipal taxes, loan interest and lender reference share `details`, so any
 * change among them resends the complete `details` object.
 */
export function housePropertyPatchForChanges(
  previous: HousePropertyFormValues,
  next: HousePropertyFormValues,
): HousePropertyPatchBody | null {
  const patch: HousePropertyPatchBody = {};
  if (next.subheadCode !== previous.subheadCode) patch.subheadCode = next.subheadCode;
  if (next.propertyName !== previous.propertyName) patch.sourceName = next.propertyName;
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
  if (
    next.subheadCode !== previous.subheadCode ||
    next.propertyName !== previous.propertyName ||
    next.coOwnerSharePercent !== previous.coOwnerSharePercent ||
    next.municipalTaxesPaid !== previous.municipalTaxesPaid ||
    next.housingLoanInterest !== previous.housingLoanInterest ||
    next.lenderReference !== previous.lenderReference
  ) {
    patch.details = buildDetails(next);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export function housePropertyProvenance(item: {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}): string {
  if (item.sourceDocumentId) return item.sourceReference ?? 'Linked source document';
  return item.sourceReference ?? MANUAL_ENTRY_REFERENCE;
}

export function sumGrossPaise(items: ReadonlyArray<{ grossAmount: string }>): bigint {
  return items.reduce((total, item) => total + toPaise(item.grossAmount), 0n);
}

export function sumDetailAmountPaise(
  items: ReadonlyArray<{ details?: Record<string, unknown> | null }>,
  key: string,
): bigint {
  return items.reduce((total, item) => {
    const raw = item.details?.[key];
    return typeof raw === 'string' ? total + toPaise(raw) : total;
  }, 0n);
}

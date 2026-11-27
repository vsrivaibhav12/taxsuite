import { z } from 'zod';
import { DECIMAL_TWO_PLACES, optionalAmount, requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * House Property subheads (occupancy types) stored on `IncomeItem.subheadCode`.
 * This schedule only records figures. The s.23 annual value, the s.24(a) 30% deduction and the
 * s.24(b) interest caps are computed by the engine from the released rule parameters (R2, R7).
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
  rentNotRealized: optionalAmount(
    'Enter unrealised rent as a number with up to two decimals, or leave it empty.',
  ),
  arrearsRentReceived: optionalAmount(
    'Enter arrears of rent received as a number with up to two decimals, or leave it empty.',
  ),
  tenantName: z.string().trim().max(125, { message: 'Keep the tenant name to 125 characters.' }),
  tenantPan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value), {
      message: 'Enter a 10-character PAN such as ABCDE1234F, or leave it empty.',
    }),
  addrDetail: z.string().trim().max(150, { message: 'Keep the address to 150 characters.' }),
  addrCity: z.string().trim().max(50, { message: 'Keep the city to 50 characters.' }),
  addrStateCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^\d{1,2}$/.test(value), {
      message: 'Enter the portal state code, such as 27.',
    }),
  addrCountryCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^\d{1,3}$/.test(value), {
      message: 'Enter the country code, 91 for India.',
    }),
  addrPinCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^[1-9]\d{5}$/.test(value), {
      message: 'Enter a 6-digit PIN code, or leave it empty.',
    }),
  loanLender: z.enum(['', 'B', 'I'], { message: 'Choose Bank or Institution, or leave it empty.' }),
  loanLenderName: z
    .string()
    .trim()
    .max(125, { message: 'Keep the lender name to 125 characters.' }),
  loanAccountNo: z
    .string()
    .trim()
    .max(50, { message: 'Keep the account number to 50 characters.' }),
  loanDate: z
    .string()
    .trim()
    .refine((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value), {
      message: 'Enter the loan date as YYYY-MM-DD, or leave it empty.',
    }),
  loanTotalAmount: optionalAmount(
    'Enter the loan amount as a number with up to two decimals, or leave it empty.',
  ),
  loanOutstandingAmount: optionalAmount(
    'Enter the outstanding amount as a number with up to two decimals, or leave it empty.',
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
  details: Record<string, DetailValue>;
}

export type HousePropertyPatch = Omit<HousePropertyPayload, 'headCode' | 'description'> & {
  description: string | null;
};

type DetailValue = string | Record<string, string>;

/** A nested block with only the entries that were filled in; undefined when none were. */
function block(entries: Record<string, string>): Record<string, string> | undefined {
  const filled = Object.entries(entries).filter(([, value]) => value !== '');
  return filled.length > 0 ? Object.fromEntries(filled) : undefined;
}

function buildDetails(values: HousePropertyFormValues): Record<string, DetailValue> {
  const details: Record<string, DetailValue> = {
    propertyName: values.propertyName,
    occupancyType: values.subheadCode,
    coOwnerSharePercent: values.coOwnerSharePercent,
  };
  const optional: Array<[string, string]> = [
    ['municipalTaxesPaid', values.municipalTaxesPaid],
    ['housingLoanInterest', values.housingLoanInterest],
    ['lenderReference', values.lenderReference],
    ['rentNotRealized', values.rentNotRealized],
    ['arrearsRentReceived', values.arrearsRentReceived],
    ['tenantName', values.tenantName],
    ['tenantPan', values.tenantPan],
  ];
  for (const [key, value] of optional) {
    if (value !== '') details[key] = value;
  }
  const address = block({
    addrDetail: values.addrDetail,
    cityOrTownOrDistrict: values.addrCity,
    stateCode: values.addrStateCode,
    countryCode: values.addrCountryCode,
    pinCode: values.addrPinCode,
  });
  // The country code defaults to 91; on its own it is not an address.
  if (address && Object.keys(address).some((key) => key !== 'countryCode')) {
    details.address = address;
  }
  const loan = block({
    lender: values.loanLender,
    lenderName: values.loanLenderName,
    accountNo: values.loanAccountNo,
    loanDate: values.loanDate,
    totalLoanAmount: values.loanTotalAmount,
    outstandingAmount: values.loanOutstandingAmount,
  });
  if (loan) details.loan = loan;
  return details;
}

/** Form values for the fields kept in `details`, read back from a saved item. */
export function housePropertyDetailDefaults(
  details: Record<string, unknown> | null | undefined,
): Pick<HousePropertyFormValues, (typeof DETAIL_FIELDS)[number]> {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const address = (details?.['address'] ?? {}) as Record<string, unknown>;
  const loan = (details?.['loan'] ?? {}) as Record<string, unknown>;
  const lender = text(loan['lender']);
  return {
    rentNotRealized: text(details?.['rentNotRealized']),
    arrearsRentReceived: text(details?.['arrearsRentReceived']),
    tenantName: text(details?.['tenantName']),
    tenantPan: text(details?.['tenantPan']),
    addrDetail: text(address['addrDetail']),
    addrCity: text(address['cityOrTownOrDistrict']),
    addrStateCode: text(address['stateCode']),
    addrCountryCode: text(address['countryCode']) || '91',
    addrPinCode: text(address['pinCode']),
    loanLender: lender === 'B' || lender === 'I' ? lender : '',
    loanLenderName: text(loan['lenderName']),
    loanAccountNo: text(loan['accountNo']),
    loanDate: text(loan['loanDate']),
    loanTotalAmount: text(loan['totalLoanAmount']),
    loanOutstandingAmount: text(loan['outstandingAmount']),
  };
}

export const DETAIL_FIELDS = [
  'rentNotRealized',
  'arrearsRentReceived',
  'tenantName',
  'tenantPan',
  'addrDetail',
  'addrCity',
  'addrStateCode',
  'addrCountryCode',
  'addrPinCode',
  'loanLender',
  'loanLenderName',
  'loanAccountNo',
  'loanDate',
  'loanTotalAmount',
  'loanOutstandingAmount',
] as const;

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
    next.lenderReference !== previous.lenderReference ||
    DETAIL_FIELDS.some((key) => next[key] !== previous[key])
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

import { z } from 'zod';
import { DECIMAL_TWO_PLACES, optionalAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Presumptive business and professional income entered on the canvas. This schedule only records
 * figures; the deemed profit, the receipt limits and the rates come from the engine's released rule
 * parameters (ss.44AD, 44ADA, 44AE). Regular books of account are not supported (R2, R7).
 */
export const BUSINESS_SCHEMES = [
  {
    code: 'S44AD',
    label: 's.44AD - business turnover',
    receiptsLabel: 'Turnover',
    natureHint: 'Business code, such as 09028',
  },
  {
    code: 'S44ADA',
    label: 's.44ADA - profession',
    receiptsLabel: 'Gross receipts',
    natureHint: 'Profession code, such as 16003',
  },
  {
    code: 'S44AE',
    label: 's.44AE - goods carriages',
    receiptsLabel: '',
    natureHint: 'Transport code, such as 11008',
  },
] as const;

export type BusinessSchemeCode = (typeof BUSINESS_SCHEMES)[number]['code'];

const SCHEME_CODES = BUSINESS_SCHEMES.map((entry) => entry.code) as [
  BusinessSchemeCode,
  ...BusinessSchemeCode[],
];

export const BUSINESS_EXEMPT_AMOUNT = '0.00';
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

/** Financial particulars of the business as on 31 March; the portal needs the first four (rule 139). */
export const FINANCIAL_FIELDS = [
  { key: 'partnerMemberOwnCapital', label: "Owner's capital", side: 'liability', required: false },
  { key: 'securedLoans', label: 'Secured loans', side: 'liability', required: false },
  { key: 'unsecuredLoans', label: 'Unsecured loans', side: 'liability', required: false },
  { key: 'advances', label: 'Advances received', side: 'liability', required: false },
  { key: 'sundryCreditors', label: 'Sundry creditors', side: 'liability', required: true },
  { key: 'othrCurrLiab', label: 'Other liabilities', side: 'liability', required: false },
  { key: 'fixedAssets', label: 'Fixed assets', side: 'asset', required: false },
  { key: 'investments', label: 'Investments', side: 'asset', required: false },
  { key: 'inventories', label: 'Inventories (stock)', side: 'asset', required: true },
  { key: 'sundryDebtors', label: 'Sundry debtors', side: 'asset', required: true },
  { key: 'balWithBanks', label: 'Balance with banks', side: 'asset', required: false },
  { key: 'cashInHand', label: 'Cash in hand', side: 'asset', required: true },
  { key: 'loansAndAdvances', label: 'Loans and advances given', side: 'asset', required: false },
  { key: 'otherAssets', label: 'Other assets', side: 'asset', required: false },
] as const;

export type FinancialKey = (typeof FINANCIAL_FIELDS)[number]['key'];

export const OWNERSHIP_OPTIONS = [
  { code: 'OWN', label: 'Owned' },
  { code: 'LEASE', label: 'Leased' },
  { code: 'HIRED', label: 'Hired' },
] as const;

const vehicleSchema = z.object({
  registrationNo: z
    .string()
    .trim()
    .min(1, { message: 'Enter the registration number.' })
    .max(11, { message: 'The portal takes at most 11 characters.' }),
  ownership: z.enum(['OWN', 'LEASE', 'HIRED'], { message: 'Choose owned, leased or hired.' }),
  grossWeightKg: z
    .string()
    .trim()
    .refine((value) => DECIMAL_TWO_PLACES.test(value) && Number(value) > 0, {
      message: 'Enter the gross vehicle weight in kg, such as 16000.',
    }),
  months: z
    .string()
    .trim()
    .refine((value) => /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 12, {
      message: 'Enter whole months from 1 to 12 (a part month counts as a month).',
    }),
});

export type BusinessVehicleValues = z.infer<typeof vehicleSchema>;

export const businessFormSchema = z
  .object({
    scheme: z.enum(SCHEME_CODES, { message: 'Choose the presumptive scheme.' }),
    businessName: z
      .string()
      .trim()
      .min(1, { message: 'Enter the business or profession name.' })
      .max(75, { message: 'The portal takes at most 75 characters.' }),
    natureOfBusiness: z
      .string()
      .trim()
      .refine((value) => /^\d{5}$/.test(value), {
        message: 'Enter the 5-digit business or profession code from the return form.',
      }),
    receiptsDigital: optionalAmount(
      'Enter receipts by account payee cheque, draft or electronic mode with up to two decimals.',
    ),
    receiptsOther: optionalAmount(
      'Enter other receipts, such as cash, with up to two decimals, or leave it empty.',
    ),
    declaredIncome: optionalAmount(
      'Enter a higher declared income with up to two decimals, or leave it empty.',
    ),
    financials: z.object(
      Object.fromEntries(
        FINANCIAL_FIELDS.map((field) => [
          field.key,
          optionalAmount('Enter an amount with up to two decimals, or leave it empty.'),
        ]),
      ) as Record<FinancialKey, ReturnType<typeof optionalAmount>>,
    ),
    vehicles: z.array(vehicleSchema),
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
    description: z
      .string()
      .trim()
      .max(500, { message: 'Keep the note to 500 characters or fewer.' }),
  })
  .superRefine((values, context) => {
    if (values.scheme === 'S44AE') {
      if (values.vehicles.length === 0) {
        context.addIssue({
          code: 'custom',
          path: ['vehicles'],
          message: 'Add at least one goods carriage.',
        });
      }
      if (values.vehicles.length > 10) {
        context.addIssue({
          code: 'custom',
          path: ['vehicles'],
          message: 's.44AE allows at most ten goods carriages.',
        });
      }
    } else if (values.receiptsDigital === '' && values.receiptsOther === '') {
      context.addIssue({
        code: 'custom',
        path: ['receiptsDigital'],
        message: 'Enter the turnover or receipts, in the digital or the other box.',
      });
    }
  });

export type BusinessFormValues = z.infer<typeof businessFormSchema>;

export function schemeOf(code: string | null | undefined) {
  return BUSINESS_SCHEMES.find((entry) => entry.code === code);
}

export function schemeForItem(item: {
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
}): BusinessSchemeCode | null {
  const fromSubhead = schemeOf(item.subheadCode);
  if (fromSubhead) return fromSubhead.code;
  const fromDetails = item.details?.['scheme'];
  return typeof fromDetails === 'string' ? (schemeOf(fromDetails)?.code ?? null) : null;
}

type DetailValue =
  string | number | Array<Record<string, string | number>> | Record<string, string>;

function addCents(a: string, b: string): string {
  const cents = (value: string): bigint => {
    if (!DECIMAL_TWO_PLACES.test(value.trim())) return 0n;
    const [whole = '0', fraction = ''] = value.trim().split('.');
    return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  };
  const total = cents(a) + cents(b);
  return `${total / 100n}.${(total % 100n).toString().padStart(2, '0')}`;
}

function buildDetails(values: BusinessFormValues): Record<string, DetailValue> {
  const details: Record<string, DetailValue> = {
    scheme: values.scheme,
    natureOfBusiness: values.natureOfBusiness,
  };
  if (values.scheme === 'S44AE') {
    details.vehicles = values.vehicles.map((vehicle) => ({
      registrationNo: vehicle.registrationNo,
      ownership: vehicle.ownership,
      grossWeightKg: vehicle.grossWeightKg,
      months: Number(vehicle.months),
    }));
  } else {
    if (values.receiptsDigital !== '') details.receiptsDigital = values.receiptsDigital;
    if (values.receiptsOther !== '') details.receiptsOther = values.receiptsOther;
  }
  if (values.declaredIncome !== '') details.declaredIncome = values.declaredIncome;
  if (values.scheme !== 'S44AE') {
    const filled = Object.entries(values.financials).filter(([, amount]) => amount !== '');
    if (filled.length > 0) details.financials = Object.fromEntries(filled);
  }
  return details;
}

/** Turnover or receipts shown in the item's gross column; the engine reads the figures in details. */
export function grossFor(values: BusinessFormValues): string {
  return values.scheme === 'S44AE'
    ? '0.00'
    : addCents(values.receiptsDigital || '0.00', values.receiptsOther || '0.00');
}

export interface BusinessPayload {
  headCode: 'BUSINESS_PROFESSION';
  subheadCode: BusinessSchemeCode;
  sourceName: string;
  grossAmount: string;
  exemptAmount: string;
  description?: string;
  sourceDocumentId: string | null;
  sourceReference: string;
  details: Record<string, DetailValue>;
}

export function buildBusinessPayload(values: BusinessFormValues): BusinessPayload {
  return {
    headCode: 'BUSINESS_PROFESSION',
    subheadCode: values.scheme,
    sourceName: values.businessName,
    grossAmount: grossFor(values),
    exemptAmount: BUSINESS_EXEMPT_AMOUNT,
    ...(values.description !== '' ? { description: values.description } : {}),
    sourceDocumentId: values.sourceDocumentId === '' ? null : values.sourceDocumentId,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

export type BusinessPatchBody = Partial<
  Omit<BusinessPayload, 'headCode' | 'description'> & { description: string | null }
>;

/** Autosave sends only what changed; any change to a figure resends the whole details object. */
export function businessPatchForChanges(
  previous: BusinessFormValues,
  next: BusinessFormValues,
): BusinessPatchBody | null {
  const patch: BusinessPatchBody = {};
  if (next.scheme !== previous.scheme) patch.subheadCode = next.scheme;
  if (next.businessName !== previous.businessName) patch.sourceName = next.businessName;
  if (grossFor(next) !== grossFor(previous)) patch.grossAmount = grossFor(next);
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
  const detailsChanged =
    JSON.stringify(buildDetails(previous)) !== JSON.stringify(buildDetails(next));
  if (detailsChanged) patch.details = buildDetails(next);
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Form values read back from a saved item. */
export function businessDefaults(item: {
  sourceName?: string | null;
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
  description?: string | null;
}): BusinessFormValues {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const details = item.details ?? {};
  const rawVehicles = Array.isArray(details['vehicles']) ? details['vehicles'] : [];
  const scheme = schemeForItem(item) ?? 'S44AD';
  return {
    scheme,
    businessName: item.sourceName ?? '',
    natureOfBusiness: text(details['natureOfBusiness']),
    receiptsDigital: text(details['receiptsDigital']),
    receiptsOther: text(details['receiptsOther']),
    declaredIncome: text(details['declaredIncome']),
    financials: Object.fromEntries(
      FINANCIAL_FIELDS.map((field) => [
        field.key,
        text(((details['financials'] ?? {}) as Record<string, unknown>)[field.key]),
      ]),
    ) as Record<FinancialKey, string>,
    vehicles: rawVehicles.map((raw) => {
      const record = (raw ?? {}) as Record<string, unknown>;
      const ownership = text(record['ownership']);
      return {
        registrationNo: text(record['registrationNo']),
        ownership: ownership === 'LEASE' || ownership === 'HIRED' ? ownership : 'OWN',
        grossWeightKg: text(record['grossWeightKg']),
        months: String(record['months'] ?? ''),
      };
    }),
    sourceDocumentId: item.sourceDocumentId ?? '',
    sourceReference: item.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    description: item.description ?? '',
  };
}

export function businessProvenance(item: {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}): string {
  if (item.sourceDocumentId) return item.sourceReference ?? 'Linked source document';
  return item.sourceReference ?? MANUAL_ENTRY_REFERENCE;
}

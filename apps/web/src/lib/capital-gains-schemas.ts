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

export const EXEMPTION_SECTIONS = [
  { code: '', label: 'No reinvestment exemption' },
  { code: '54', label: 's.54 — new residential house (gain on a residential house)' },
  { code: '54F', label: 's.54F — new residential house (gain on any other long-term asset)' },
  { code: '54EC', label: 's.54EC — specified bonds (gain on land or building)' },
  { code: '54B', label: 's.54B — new agricultural land (gain on agricultural land)' },
  { code: '54D', label: 's.54D — new industrial land or building (compulsory acquisition)' },
  { code: '54G', label: 's.54G — new assets after shifting an industrial undertaking' },
] as const;

const optionalDate = z
  .string()
  .trim()
  .refine((value) => value === '' || isCalendarDate(value), {
    message: 'Use a valid calendar date in YYYY-MM-DD form, or leave it empty.',
  });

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
    buyerName: z
      .string()
      .trim()
      .max(120, { message: 'Keep the buyer name to 120 characters or fewer.' }),
    buyerPan: z
      .string()
      .trim()
      .toUpperCase()
      .refine((value) => value === '' || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value), {
        message: 'Enter the buyer PAN in the form ABCDE1234F, or leave it empty.',
      }),
    buyerSharePercent: z
      .string()
      .trim()
      .refine((value) => value === '' || /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/.test(value), {
        message: 'Enter the buyer share as a percentage up to 100, or leave it empty.',
      }),
    buyerAddress: z
      .string()
      .trim()
      .max(300, { message: 'Keep the property address to 300 characters or fewer.' }),
    buyerPin: z
      .string()
      .trim()
      .refine((value) => value === '' || /^\d{6}$/.test(value), {
        message: 'Enter a six-digit PIN code, or leave it empty.',
      }),
    buyerStateCode: z
      .string()
      .trim()
      .refine((value) => value === '' || /^\d{2}$/.test(value), {
        message: 'Enter the two-digit state code, or leave it empty.',
      }),
    buyerCountryCode: z
      .string()
      .trim()
      .refine((value) => value === '' || /^\d{1,4}$/.test(value), {
        message: 'Enter the numeric country code (91 for India), or leave it empty.',
      }),
    stampDutyValue: optionalAmount(
      'Enter the stamp-duty value as a decimal string with up to two places.',
    ),
    fmv50CA: optionalAmount(
      'Enter the fair market value under s.50CA as a decimal string with up to two places.',
    ),
    cgasDepositDate: optionalDate,
    cgasAccountNo: z
      .string()
      .trim()
      .max(30, { message: 'Keep the account number to 30 characters or fewer.' }),
    cgasIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .refine((value) => value === '' || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value), {
        message: 'Enter the IFSC in the form ABCD0123456, or leave it empty.',
      }),
    exemptionSection: z.enum(['', '54', '54F', '54EC', '54B', '54D', '54G'], {
      message: 'Choose the exemption.',
    }),
    propertyKind: z.enum(
      ['', 'RESIDENTIAL_HOUSE', 'AGRICULTURAL_LAND', 'INDUSTRIAL_UNDERTAKING', 'OTHER'],
      { message: 'Choose the property kind.' },
    ),
    usedForAgriculture: z.enum(['', 'true', 'false'], { message: 'Answer yes or no.' }),
    compulsoryAcquisition: z.enum(['', 'true', 'false'], { message: 'Answer yes or no.' }),
    usedForIndustry: z.enum(['', 'true', 'false'], { message: 'Answer yes or no.' }),
    shiftedFromUrbanArea: z.enum(['', 'true', 'false'], { message: 'Answer yes or no.' }),
    shiftingExpenses: optionalAmount(
      'Enter the shifting expenses as a decimal string with up to two places.',
    ),
    newAssetCost: optionalAmount(
      'Enter the cost of the new house or bonds as a decimal string with up to two places.',
    ),
    newAssetDate: optionalDate,
    newAssetKind: z.enum(['PURCHASE', 'CONSTRUCTION'], {
      message: 'Choose purchase or construction.',
    }),
    cgasDeposit: optionalAmount(
      'Enter the Capital Gains Account deposit as a decimal string with up to two places.',
    ),
    ownsOtherHouse: z.enum(['', 'true', 'false'], { message: 'Answer yes or no.' }),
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
    if (values.exemptionSection !== '') {
      if (values.exemptionSection === '54F' && values.ownsOtherHouse === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['ownsOtherHouse'],
          message: 'State whether the taxpayer owns more than one other residential house.',
        });
      }
      if (values.newAssetCost !== '' && values.newAssetDate === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['newAssetDate'],
          message: 'Enter the date the new house or bonds were bought or completed.',
        });
      }
      const section = values.exemptionSection;
      const needs: Array<[boolean, keyof CapitalTransactionFormValues, string]> = [
        [
          section === '54B' && values.propertyKind !== 'AGRICULTURAL_LAND',
          'propertyKind',
          's.54B applies to agricultural land; mark the property accordingly.',
        ],
        [
          (section === '54D' || section === '54G') &&
            values.propertyKind !== 'INDUSTRIAL_UNDERTAKING',
          'propertyKind',
          `s.${section} applies to an industrial undertaking; mark the property accordingly.`,
        ],
        [
          section === '54B' && values.usedForAgriculture === '',
          'usedForAgriculture',
          'State whether the land was used for agriculture in the two years before the sale.',
        ],
        [
          section === '54D' && values.compulsoryAcquisition === '',
          'compulsoryAcquisition',
          'State whether the land or building was compulsorily acquired.',
        ],
        [
          section === '54D' && values.usedForIndustry === '',
          'usedForIndustry',
          'State whether the undertaking used it in the two years before the transfer.',
        ],
        [
          section === '54G' && values.shiftedFromUrbanArea === '',
          'shiftedFromUrbanArea',
          'State whether the undertaking is being shifted out of an urban area.',
        ],
      ];
      for (const [failed, path, message] of needs) {
        if (failed) ctx.addIssue({ code: 'custom', path: [path], message });
      }
      if (values.exemptionSection === '54' && values.propertyKind !== 'RESIDENTIAL_HOUSE') {
        ctx.addIssue({
          code: 'custom',
          path: ['propertyKind'],
          message: 's.54 applies to a residential house; mark the property accordingly.',
        });
      }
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
  if (values.assetClass === 'IMMOVABLE_PROPERTY' && values.propertyKind !== '') {
    details.propertyKind = values.propertyKind;
  }
  if (values.assetClass === 'IMMOVABLE_PROPERTY') {
    // Transferee details the ITR-2 land-and-building schedule asks for (not computed on).
    if (values.buyerName !== '') details.buyerName = values.buyerName;
    if (values.buyerPan !== '') details.buyerPan = values.buyerPan;
    if (values.buyerSharePercent !== '') details.buyerSharePercent = values.buyerSharePercent;
    if (values.buyerAddress !== '') details.buyerAddress = values.buyerAddress;
    if (values.buyerPin !== '') details.buyerPin = values.buyerPin;
    if (values.buyerStateCode !== '') details.buyerStateCode = values.buyerStateCode;
    if (values.buyerCountryCode !== '') details.buyerCountryCode = values.buyerCountryCode;
    if (values.stampDutyValue !== '') details.stampDutyValue = values.stampDutyValue;
  }
  if (values.assetClass === 'UNLISTED_SHARES' && values.fmv50CA !== '') {
    details.fmv50CA = values.fmv50CA;
  }
  if (values.exemptionSection !== '') {
    details.exemptionSection = values.exemptionSection;
    if (values.newAssetCost !== '') details.newAssetCost = values.newAssetCost;
    if (values.newAssetDate !== '') details.newAssetDate = values.newAssetDate;
    if (values.exemptionSection === '54' || values.exemptionSection === '54F') {
      details.newAssetKind = values.newAssetKind;
    }
    if (values.exemptionSection !== '54EC' && values.cgasDeposit !== '') {
      details.cgasDeposit = values.cgasDeposit;
      if (values.cgasDepositDate !== '') details.cgasDepositDate = values.cgasDepositDate;
      if (values.cgasAccountNo !== '') details.cgasAccountNo = values.cgasAccountNo;
      if (values.cgasIfsc !== '') details.cgasIfsc = values.cgasIfsc;
    }
    if (values.exemptionSection === '54B' && values.usedForAgriculture !== '') {
      details.usedForAgriculture = values.usedForAgriculture;
    }
    if (values.exemptionSection === '54D') {
      if (values.compulsoryAcquisition !== '') {
        details.compulsoryAcquisition = values.compulsoryAcquisition;
      }
      if (values.usedForIndustry !== '') details.usedForIndustry = values.usedForIndustry;
    }
    if (values.exemptionSection === '54G') {
      if (values.shiftedFromUrbanArea !== '') {
        details.shiftedFromUrbanArea = values.shiftedFromUrbanArea;
      }
      if (values.shiftingExpenses !== '') details.shiftingExpenses = values.shiftingExpenses;
    }
    if (values.exemptionSection === '54F' && values.ownsOtherHouse !== '') {
      details.ownsOtherHouse = values.ownsOtherHouse;
    }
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
    next.note !== previous.note ||
    next.buyerName !== previous.buyerName ||
    next.buyerPan !== previous.buyerPan ||
    next.buyerSharePercent !== previous.buyerSharePercent ||
    next.buyerAddress !== previous.buyerAddress ||
    next.buyerPin !== previous.buyerPin ||
    next.buyerStateCode !== previous.buyerStateCode ||
    next.buyerCountryCode !== previous.buyerCountryCode ||
    next.stampDutyValue !== previous.stampDutyValue ||
    next.fmv50CA !== previous.fmv50CA ||
    next.cgasDepositDate !== previous.cgasDepositDate ||
    next.cgasAccountNo !== previous.cgasAccountNo ||
    next.cgasIfsc !== previous.cgasIfsc ||
    next.exemptionSection !== previous.exemptionSection ||
    next.propertyKind !== previous.propertyKind ||
    next.newAssetCost !== previous.newAssetCost ||
    next.newAssetDate !== previous.newAssetDate ||
    next.newAssetKind !== previous.newAssetKind ||
    next.cgasDeposit !== previous.cgasDeposit ||
    next.ownsOtherHouse !== previous.ownsOtherHouse ||
    next.usedForAgriculture !== previous.usedForAgriculture ||
    next.compulsoryAcquisition !== previous.compulsoryAcquisition ||
    next.usedForIndustry !== previous.usedForIndustry ||
    next.shiftedFromUrbanArea !== previous.shiftedFromUrbanArea ||
    next.shiftingExpenses !== previous.shiftingExpenses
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

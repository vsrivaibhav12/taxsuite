import { z } from 'zod';
import { DEDUCTION_CODE_CATALOGUE, findDeductionCode } from '@taxsuite/domain';
import { requiredAmount } from './decimal-amount';
import { EVIDENCE_STATUS_VALUES } from './claim-schemas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

/**
 * The extra facts the engine reads for a provision: the 80D self/family, parents and preventive
 * split, the 80G donation category and cash part, the 80CCD(2) Basic + DA, and the 80E loan period.
 * Without them the engine can only apply the plain cap. Values are stored as the preparer states
 * them; the limits themselves come from the rule release.
 */
export interface DetailField {
  key: string;
  label: string;
  kind: 'money' | 'text' | 'check' | 'select' | 'years';
  options?: ReadonlyArray<{ value: string; label: string }>;
  help?: string;
}

export const DETAIL_FIELDS: Readonly<Record<string, readonly DetailField[]>> = Object.freeze({
  SEC_80D: [
    { key: 'selfFamilyPremium', label: 'Premium for self and family', kind: 'money' },
    { key: 'selfFamilySenior', label: 'Self or spouse is a senior citizen', kind: 'check' },
    { key: 'parentsPremium', label: 'Premium for parents', kind: 'money' },
    { key: 'parentsSenior', label: 'A parent is a senior citizen', kind: 'check' },
    {
      key: 'preventiveCheckup',
      label: 'Preventive health check-up',
      kind: 'money',
      help: 'Counted inside the limits above, up to its own cap.',
    },
  ],
  SEC_80CCD_2: [
    {
      key: 'basicAndDaAmount',
      label: 'Basic salary plus dearness allowance',
      kind: 'money',
      help: 'The employer-NPS limit is a share of this.',
    },
    {
      key: 'employerType',
      label: 'Employer',
      kind: 'select',
      options: [
        { value: '', label: 'Not stated' },
        { value: 'GOVT', label: 'Central or state government' },
        { value: 'OTHER', label: 'Any other employer' },
      ],
    },
  ],
  SEC_80G: [
    {
      key: 'category',
      label: 'Donation category',
      kind: 'select',
      options: [
        { value: '', label: 'Choose a category' },
        { value: '100_NOP', label: '100% without a qualifying limit' },
        { value: '50_NOP', label: '50% without a qualifying limit' },
        { value: '100_QL', label: '100% subject to the 10% limit' },
        { value: '50_QL', label: '50% subject to the 10% limit' },
      ],
    },
    { key: 'doneeName', label: 'Donee name', kind: 'text' },
    {
      key: 'cashAmount',
      label: 'Part paid in cash',
      kind: 'money',
      help: 'A cash donation above the statutory limit is not allowed at all.',
    },
  ],
  SEC_80E: [
    { key: 'loanPeriodYears', label: 'Years since the loan repayment began', kind: 'years' },
  ],
});

export function detailFieldsFor(provisionCode: string): readonly DetailField[] {
  return DETAIL_FIELDS[provisionCode] ?? [];
}

const MONEY_TEXT = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

/**
 * The details to store: only the fields this provision defines, empty ones left out, money kept as
 * decimal text, check boxes stored only when ticked and years as a whole number.
 */
export function cleanDetails(
  provisionCode: string,
  raw: Record<string, unknown> | undefined,
): Record<string, string | boolean | number> {
  const result: Record<string, string | boolean | number> = {};
  for (const field of detailFieldsFor(provisionCode)) {
    const value = raw?.[field.key];
    if (field.kind === 'check') {
      if (value === true) result[field.key] = true;
    } else if (typeof value === 'string' && value.trim() !== '') {
      result[field.key] = field.kind === 'years' ? Number(value.trim()) : value.trim();
    }
  }
  return result;
}

/** The first problem with the stated details, or null. */
export function detailsProblem(
  provisionCode: string,
  raw: Record<string, unknown> | undefined,
): { key: string; message: string } | null {
  for (const field of detailFieldsFor(provisionCode)) {
    const value = raw?.[field.key];
    if (typeof value !== 'string' || value.trim() === '') continue;
    if (field.kind === 'money' && !MONEY_TEXT.test(value.trim())) {
      return {
        key: field.key,
        message: `Enter ${field.label.toLowerCase()} as an amount with up to two decimals.`,
      };
    }
    if (field.kind === 'years' && !/^\d{1,2}$/.test(value.trim())) {
      return { key: field.key, message: 'Enter a whole number of years.' };
    }
  }
  return null;
}

/** Form values for the stored details: strings for inputs, booleans for check boxes. */
export function detailsToForm(
  provisionCode: string,
  stored: Record<string, unknown> | null | undefined,
): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  for (const field of detailFieldsFor(provisionCode)) {
    const value = stored?.[field.key];
    result[field.key] =
      field.kind === 'check'
        ? value === true
        : value === undefined || value === null
          ? ''
          : String(value);
  }
  return result;
}

const CODES = DEDUCTION_CODE_CATALOGUE.map((item) => item.internalCode) as [string, ...string[]];

/**
 * A deduction claim records what the preparer states: the catalogue provision,
 * the amount claimed, the state of the evidence and where it came from. The
 * approved amount is recorded by a reviewer and the allowed amount comes only
 * from an approved rule release, so neither is a field here.
 */
export const deductionScheduleSchema = z
  .object({
    provisionCode: z.enum(CODES, { message: 'Choose a provision from the catalogue.' }),
    claimedAmount: requiredAmount(
      'Enter the claimed amount as a number with up to two decimals, for example 150000.00.',
    ),
    evidenceStatus: z.enum(EVIDENCE_STATUS_VALUES),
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
    details: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
  })
  .superRefine((values, context) => {
    const problem = detailsProblem(values.provisionCode, values.details);
    if (problem) {
      context.addIssue({
        code: 'custom',
        path: ['details', problem.key],
        message: problem.message,
      });
    }
  });

export type DeductionScheduleValues = z.infer<typeof deductionScheduleSchema>;

export function provisionLabel(internalCode: string): string {
  return findDeductionCode(internalCode)?.label ?? internalCode;
}

export function isCatalogueCode(internalCode: string): boolean {
  return findDeductionCode(internalCode) !== undefined;
}

export interface DeductionSchedulePayload {
  provisionCode?: string;
  claimedAmount: string;
  evidenceStatus: (typeof EVIDENCE_STATUS_VALUES)[number];
  sourceDocumentId: string | null;
  sourceReference: string;
  details?: Record<string, string | boolean | number>;
}

export function buildDeductionSchedulePayload(
  values: DeductionScheduleValues,
): DeductionSchedulePayload {
  return {
    provisionCode: values.provisionCode,
    claimedAmount: values.claimedAmount,
    evidenceStatus: values.evidenceStatus,
    sourceDocumentId: values.sourceDocumentId === '' ? null : values.sourceDocumentId,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: cleanDetails(values.provisionCode, values.details),
  };
}

/** The provision is fixed after creation; autosave sends only changed fields. */
export function deductionSchedulePatchForChanges(
  previous: DeductionScheduleValues,
  next: DeductionScheduleValues,
): Partial<Omit<DeductionSchedulePayload, 'provisionCode'>> | null {
  const patch: Partial<Omit<DeductionSchedulePayload, 'provisionCode'>> = {};
  if (next.claimedAmount !== previous.claimedAmount) patch.claimedAmount = next.claimedAmount;
  if (next.evidenceStatus !== previous.evidenceStatus) patch.evidenceStatus = next.evidenceStatus;
  if (next.sourceDocumentId !== previous.sourceDocumentId) {
    patch.sourceDocumentId = next.sourceDocumentId === '' ? null : next.sourceDocumentId;
  }
  if (next.sourceReference !== previous.sourceReference) {
    patch.sourceReference =
      next.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : next.sourceReference;
  }
  const nextDetails = cleanDetails(next.provisionCode, next.details);
  if (
    JSON.stringify(nextDetails) !==
    JSON.stringify(cleanDetails(previous.provisionCode, previous.details))
  ) {
    patch.details = nextDetails;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Wording for the allowed-amount column; the allowed amount is never computed in the browser. */
export const ALLOWED_AMOUNT_NOTE =
  'Not determined until a calculation run applies the statutory limits; an amount here is only what was claimed.';

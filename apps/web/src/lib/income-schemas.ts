import { z } from 'zod';

/** Two decimal places, no separators; tax amounts are decimal strings, never numbers. */
const DECIMAL_TWO_PLACES = /^\d+(\.\d{1,2})?$/;

const requiredAmount = (message: string) =>
  z.string().trim().min(1, { message }).regex(DECIMAL_TWO_PLACES, { message });

const optionalAmount = (message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || DECIMAL_TWO_PLACES.test(value), { message });

export const incomeItemFormSchema = z.object({
  sourceName: z
    .string()
    .trim()
    .min(1, { message: 'Enter a name for this income source.' })
    .max(120, { message: 'Keep the source name to 120 characters or fewer.' }),
  grossAmount: requiredAmount(
    'Enter the gross amount as a number with up to two decimals, for example 1200000.00.',
  ),
  exemptAmount: requiredAmount('Enter the exempt amount, or 0.00 when nothing is exempt.'),
  employerName: z
    .string()
    .trim()
    .max(120, { message: 'Keep the employer name to 120 characters or fewer.' }),
  professionalTax: optionalAmount(
    'Enter professional tax as a number with up to two decimals, or leave it empty.',
  ),
  description: z.string().trim().max(500, { message: 'Keep the note to 500 characters or fewer.' }),
  sourceReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the source reference to 300 characters or fewer.' }),
});

export type IncomeItemFormValues = z.infer<typeof incomeItemFormSchema>;

export type EditableIncomeHead = 'SALARY' | 'OTHER_SOURCES';

export interface IncomeItemPayload {
  headCode?: EditableIncomeHead;
  sourceName: string;
  grossAmount: string;
  exemptAmount: string;
  description?: string;
  sourceReference: string | null;
  details: Record<string, string>;
}

/**
 * Builds the API payload. The form records amounts and provenance only; it never
 * derives a taxable amount or asserts a tax treatment.
 */
export function buildIncomeItemPayload(
  values: IncomeItemFormValues,
  headCode: EditableIncomeHead,
): IncomeItemPayload {
  const details: Record<string, string> = {};
  if (headCode === 'SALARY') {
    if (values.employerName !== '') details.employerName = values.employerName;
    if (values.professionalTax !== '') details.professionalTax = values.professionalTax;
  }
  return {
    headCode,
    sourceName: values.sourceName,
    grossAmount: values.grossAmount,
    exemptAmount: values.exemptAmount,
    ...(values.description !== '' ? { description: values.description } : {}),
    sourceReference: values.sourceReference === '' ? null : values.sourceReference,
    details,
  };
}

/** Update payloads never resend the head, which the merge-patch contract does not accept. */
export function buildIncomeItemPatch(values: IncomeItemFormValues, headCode: EditableIncomeHead) {
  const payload = buildIncomeItemPayload(values, headCode);
  return {
    sourceName: payload.sourceName,
    grossAmount: payload.grossAmount,
    exemptAmount: payload.exemptAmount,
    description: payload.description ?? null,
    sourceReference: payload.sourceReference,
    details: payload.details,
  };
}

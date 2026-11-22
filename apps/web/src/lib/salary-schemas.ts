import { z } from 'zod';
import { optionalAmount, requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The salary schedule records exactly what the internal salary model consumes:
 * one employer, one gross salary figure, an optional recorded professional-tax
 * amount and provenance. It never asserts a taxable amount or a treatment.
 */
export const salaryItemFormSchema = z.object({
  employerName: z
    .string()
    .trim()
    .min(1, { message: 'Enter the employer name for this salary.' })
    .max(120, { message: 'Keep the employer name to 120 characters or fewer.' }),
  grossAmount: requiredAmount(
    'Enter the gross salary as a number with up to two decimals, for example 1200000.00.',
  ),
  professionalTax: optionalAmount(
    'Enter professional tax as a number with up to two decimals, or leave it empty.',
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

export type SalaryItemFormValues = z.infer<typeof salaryItemFormSchema>;

export interface SalaryItemPayload {
  headCode?: 'SALARY';
  sourceName: string;
  grossAmount: string;
  exemptAmount: string;
  description?: string;
  sourceDocumentId: string | null;
  sourceReference: string;
  details: Record<string, string>;
}

export type SalaryItemPatch = Omit<SalaryItemPayload, 'headCode' | 'description'> & {
  description: string | null;
};

/**
 * Salary exemptions are not modelled by the engine: any non-zero exempt amount
 * makes the preview raise SALARY_EXEMPTION_UNSUPPORTED, so the schedule fixes it
 * at zero and sends the same value on every write.
 */
export const SALARY_EXEMPT_AMOUNT = '0.00';

/** Manual entry is the provenance of record when no document is linked. */
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

function buildDetails(values: SalaryItemFormValues): Record<string, string> {
  const details: Record<string, string> = { employerName: values.employerName };
  if (values.professionalTax !== '') details.professionalTax = values.professionalTax;
  return details;
}

export function buildSalaryPayload(values: SalaryItemFormValues): SalaryItemPayload {
  return {
    headCode: 'SALARY',
    sourceName: values.employerName,
    grossAmount: values.grossAmount,
    exemptAmount: SALARY_EXEMPT_AMOUNT,
    ...(values.description !== '' ? { description: values.description } : {}),
    sourceDocumentId: values.sourceDocumentId === '' ? null : values.sourceDocumentId,
    sourceReference:
      values.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : values.sourceReference,
    details: buildDetails(values),
  };
}

/** Updates never resend the head, which the merge-patch contract does not accept. */
export function buildSalaryPatch(values: SalaryItemFormValues): SalaryItemPatch {
  const payload = buildSalaryPayload(values);
  return {
    sourceName: payload.sourceName,
    grossAmount: payload.grossAmount,
    exemptAmount: payload.exemptAmount,
    description: payload.description ?? null,
    sourceDocumentId: payload.sourceDocumentId,
    sourceReference: payload.sourceReference,
    details: payload.details,
  };
}

export type SalaryItemPatchBody = Partial<SalaryItemPatch>;

/**
 * Autosave only sends what the preparer changed. The employer and professional
 * tax share one `details` object, so either change resends the complete object
 * rather than relying on a server-side merge.
 */
export function salaryPatchForChanges(
  previous: SalaryItemFormValues,
  next: SalaryItemFormValues,
): SalaryItemPatchBody | null {
  const patch: SalaryItemPatchBody = {};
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
    next.employerName !== previous.employerName ||
    next.professionalTax !== previous.professionalTax
  ) {
    patch.sourceName = next.employerName;
    patch.details = buildDetails(next);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

export function salaryProvenance(item: {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}): string {
  if (item.sourceDocumentId) return item.sourceReference ?? 'Linked source document';
  return item.sourceReference ?? MANUAL_ENTRY_REFERENCE;
}

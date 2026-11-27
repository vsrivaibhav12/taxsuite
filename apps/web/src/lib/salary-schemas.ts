import { z } from 'zod';
import { optionalAmount, requiredAmount } from './decimal-amount';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The salary schedule records exactly what the internal salary model consumes:
 * one employer, one gross salary figure, an optional recorded professional-tax
 * amount and provenance. It never asserts a taxable amount or a treatment.
 */
/**
 * A salary exemption the preparer states. It is stored for the record only: no
 * approved rule supports any salary exemption, so the claim never reduces taxable
 * salary, is marked RECORD_ONLY / NOT_COMPUTED, and makes a preview raise a
 * blocker rather than be silently applied or ignored.
 */
export const exemptionClaimSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, { message: 'Describe the exemption as the document states it.' })
    .max(120, { message: 'Keep the description to 120 characters or fewer.' }),
  claimedAmount: requiredAmount(
    'Enter the claimed exemption as a number with up to two decimals, for example 120000.00.',
  ),
  sourceReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the source reference to 300 characters or fewer.' }),
});

export type ExemptionClaimValues = z.infer<typeof exemptionClaimSchema>;

export const EXEMPTION_TREATMENT = 'RECORD_ONLY';
export const EXEMPTION_COMPUTATION = 'NOT_COMPUTED';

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
  employerTan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || /^[A-Z]{4}[0-9]{5}[A-Z]$/.test(value), {
      message: 'Enter the 10-character TAN such as ABCD12345E, or leave it empty.',
    }),
  employerAddress: z.string().trim().max(150, { message: 'Keep the address to 150 characters.' }),
  employerCity: z.string().trim().max(50, { message: 'Keep the city to 50 characters.' }),
  employerStateCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^\d{1,2}$/.test(value), {
      message: 'Enter the portal state code, such as 27.',
    }),
  employerPinCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^[1-9]\d{5}$/.test(value), {
      message: 'Enter a 6-digit PIN code, or leave it empty.',
    }),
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
  exemptionClaims: z
    .array(exemptionClaimSchema)
    .max(10, { message: 'Record at most ten exemption claims for one employer.' }),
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
  details: Record<string, unknown>;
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

function buildDetails(values: SalaryItemFormValues): Record<string, unknown> {
  const details: Record<string, unknown> = { employerName: values.employerName };
  if (values.professionalTax !== '') details.professionalTax = values.professionalTax;
  if (values.employerTan !== '') details.employerTan = values.employerTan;
  const address = Object.fromEntries(
    [
      ['addrDetail', values.employerAddress],
      ['cityOrTownOrDistrict', values.employerCity],
      ['stateCode', values.employerStateCode],
      ['pinCode', values.employerPinCode],
    ].filter(([, value]) => value !== ''),
  );
  if (Object.keys(address).length > 0) details.employerAddress = address;
  if (values.exemptionClaims.length > 0) {
    details.exemptionClaims = values.exemptionClaims.map((claim) => ({
      label: claim.label,
      claimedAmount: claim.claimedAmount,
      sourceReference:
        claim.sourceReference === '' ? MANUAL_ENTRY_REFERENCE : claim.sourceReference,
      treatment: EXEMPTION_TREATMENT,
      computation: EXEMPTION_COMPUTATION,
    }));
  }
  return details;
}

/** Reads stored claims back into form values; anything malformed is dropped, never invented. */
export function exemptionClaimsFromDetails(raw: unknown): ExemptionClaimValues[] {
  if (!Array.isArray(raw)) return [];
  const claims: ExemptionClaimValues[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record['label'] !== 'string' || typeof record['claimedAmount'] !== 'string')
      continue;
    claims.push({
      label: record['label'],
      claimedAmount: record['claimedAmount'],
      sourceReference:
        typeof record['sourceReference'] === 'string' ? record['sourceReference'] : '',
    });
  }
  return claims;
}

/** Total of non-zero recorded claims in integer paise. */
export function exemptionClaimTotalPaise(raw: unknown): bigint {
  return exemptionClaimsFromDetails(raw).reduce((total, claim) => {
    if (!/^\d+(\.\d{1,2})?$/.test(claim.claimedAmount)) return total;
    const [whole = '0', fraction = ''] = claim.claimedAmount.split('.');
    return total + BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  }, 0n);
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
    next.professionalTax !== previous.professionalTax ||
    next.employerTan !== previous.employerTan ||
    next.employerAddress !== previous.employerAddress ||
    next.employerCity !== previous.employerCity ||
    next.employerStateCode !== previous.employerStateCode ||
    next.employerPinCode !== previous.employerPinCode ||
    JSON.stringify(next.exemptionClaims) !== JSON.stringify(previous.exemptionClaims)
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

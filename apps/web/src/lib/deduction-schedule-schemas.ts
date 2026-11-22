import { z } from 'zod';
import { DEDUCTION_CODE_CATALOGUE, findDeductionCode } from '@taxsuite/domain';
import { requiredAmount } from './decimal-amount';
import { EVIDENCE_STATUS_VALUES } from './claim-schemas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MANUAL_ENTRY_REFERENCE = 'Manual entry';

const CODES = DEDUCTION_CODE_CATALOGUE.map((item) => item.internalCode) as [string, ...string[]];

/**
 * A deduction claim records what the preparer states: the catalogue provision,
 * the amount claimed, the state of the evidence and where it came from. The
 * approved amount is recorded by a reviewer and the allowed amount comes only
 * from an approved rule release, so neither is a field here.
 */
export const deductionScheduleSchema = z.object({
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
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Wording for the allowed-amount column; the allowed amount is never computed in the browser. */
export const ALLOWED_AMOUNT_NOTE =
  'Not determined: no approved statutory rule release exists. The engineering preview applies synthetic limits and is not an allowed amount.';

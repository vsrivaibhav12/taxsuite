import { z } from 'zod';
import type { components } from '@taxsuite/api-client';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const electionFormSchema = z.object({
  selectedValue: z
    .string()
    .trim()
    .min(1, { message: 'Choose or enter the value recorded for this election.' })
    .max(100, { message: 'Keep the selected value to 100 characters or fewer.' }),
  effectiveFrom: z
    .string()
    .trim()
    .refine((value) => value === '' || ISO_DATE.test(value), {
      message: 'Use a date in YYYY-MM-DD form, or leave it empty.',
    }),
  sourceReference: z
    .string()
    .trim()
    .max(300, { message: 'Keep the source reference to 300 characters or fewer.' }),
});

export type ElectionFormValues = z.infer<typeof electionFormSchema>;

export interface ElectionPayload {
  electionCode?: string;
  selectedValue: string;
  effectiveFrom: string | null;
  sourceReference: string | null;
}

const textOrNull = (value: string): string | null => (value === '' ? null : value);

/** Records the declared election; the regime itself is resolved by the release, not here. */
export function buildElectionPayload(
  electionCode: string,
  values: ElectionFormValues,
): ElectionPayload {
  return {
    electionCode,
    selectedValue: values.selectedValue,
    effectiveFrom: textOrNull(values.effectiveFrom),
    sourceReference: textOrNull(values.sourceReference),
  };
}

/** Updates never resend the election code, which the merge-patch contract does not accept. */
export function buildElectionPatch(values: ElectionFormValues): ElectionPayload {
  return {
    selectedValue: values.selectedValue,
    effectiveFrom: textOrNull(values.effectiveFrom),
    sourceReference: textOrNull(values.sourceReference),
  };
}

export type ElectionValueOption = ElectionDefinition['values'][number];

export type ElectionDefinition = components['schemas']['RuleReleaseSummary']['elections'][number];

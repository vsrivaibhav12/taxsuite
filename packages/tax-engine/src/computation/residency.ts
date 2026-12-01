import type { TaxCaseInput } from '@taxsuite/domain';

/**
 * True when the case holds a confirmed residential status of non-resident. Resident-but-not-
 * ordinarily-resident is still a resident for sections 87A and 207(2). An unconfirmed or missing
 * status is not treated as non-resident.
 */
export function isNonResident(input: TaxCaseInput): boolean {
  const fact = input.facts.find(
    (candidate) =>
      (candidate.factCode === 'RESIDENTIAL_STATUS' ||
        candidate.factCode === 'PREFILL.RESIDENTIAL_STATUS') &&
      candidate.status === 'CONFIRMED',
  );
  const code =
    typeof fact?.value === 'string' ? fact.value.toUpperCase().replace(/[^A-Z]/g, '') : '';
  return ['NR', 'NRI', 'NONRESIDENT'].includes(code);
}

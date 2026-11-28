import type { TaxCaseInput } from '@taxsuite/domain';
import { parseIsoDate } from '../routing';

export type AgeCategory = 'GENERAL' | 'SENIOR' | 'SUPER_SENIOR';

const DOB_FACT_CODES = ['TAXPAYER.DOB', 'PREFILL.DOB'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return undefined;
  try {
    parseIsoDate(value);
    return value;
  } catch {
    return undefined;
  }
}

function readDob(input: TaxCaseInput): string | undefined {
  for (const code of DOB_FACT_CODES) {
    const facts = input.facts.filter((fact) => fact.factCode === code);
    const fact = facts.find((candidate) => candidate.status === 'CONFIRMED') ?? facts[0];
    if (fact) {
      const date = validDate(fact.value);
      if (date) return date;
    }
  }
  return undefined;
}

function ageAsOf(dob: string, asOf: string): number {
  const birth = parseIsoDate(dob);
  const reference = parseIsoDate(asOf);
  let years = reference.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = reference.getUTCMonth() - birth.getUTCMonth();
  const dayDiff = reference.getUTCDate() - birth.getUTCDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    years -= 1;
  }
  return years;
}

/**
 * Returns the taxpayer's age category for the case period.
 *
 * - SENIOR: 60 or above but below 80 as of the period end.
 * - SUPER_SENIOR: 80 or above as of the period end.
 * - GENERAL: everything else, including when no confirmed DOB is present.
 */
export function resolveAgeCategory(
  input: TaxCaseInput,
  options: { asOf?: string } = {},
): AgeCategory {
  const asOf = options.asOf ?? input.case.taxPeriod.periodEnd;
  const dob = readDob(input);
  if (!dob) return 'GENERAL';

  const years = ageAsOf(dob, asOf);
  if (years >= 80) return 'SUPER_SENIOR';
  if (years >= 60) return 'SENIOR';
  return 'GENERAL';
}

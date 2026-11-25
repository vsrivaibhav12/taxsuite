/**
 * Maps an ITR-1 JSON pointer from the return draft (validation issues and the
 * coverage mapping) to the sheet section that holds the facts behind it. The
 * adapter maps computed totals, not individual inputs, so the honest target is a
 * section, never an invented input field. A pointer with no entry returns null and
 * the Portal JSON drawer says "no sheet field" instead of guessing.
 */
const ROOT = '/ITR/ITR1/';

interface TargetRule {
  prefix: string;
  sectionId: string;
}

// Longest prefixes first so a specific path wins over its parent.
const RULES: readonly TargetRule[] = [
  { prefix: 'ITR1_IncomeDeductions/DeductUndChapVIA', sectionId: 'deductions' },
  { prefix: 'ITR1_IncomeDeductions/IncomeOthSrc', sectionId: 'other-sources' },
  { prefix: 'ITR1_IncomeDeductions/GrossSalary', sectionId: 'salary' },
  { prefix: 'ITR1_IncomeDeductions/IncomeFromSal', sectionId: 'salary' },
  { prefix: 'ITR1_IncomeDeductions/NetSalary', sectionId: 'salary' },
  { prefix: 'ITR1_IncomeDeductions/DeductionUs16', sectionId: 'salary' },
  { prefix: 'TaxPaid/TaxesPaid', sectionId: 'taxes-credits' },
  { prefix: 'FilingStatus/OptOutNewTaxRegime', sectionId: 'elections' },
  { prefix: 'FilingStatus/ItrFilingDueDate', sectionId: 'assessee' },
  { prefix: 'FilingStatus/ReturnFileSec', sectionId: 'assessee' },
  { prefix: 'PersonalInfo', sectionId: 'assessee' },
].sort((a, b) => b.prefix.length - a.prefix.length);

export function sheetSectionForPath(pointer: string): string | null {
  if (!pointer.startsWith(ROOT)) return null;
  const relative = pointer.slice(ROOT.length);
  for (const rule of RULES) {
    if (relative === rule.prefix || relative.startsWith(`${rule.prefix}/`)) return rule.sectionId;
  }
  return null;
}

/** Focus key understood by the canvas: a whole section card. */
export function sectionFocusKey(sectionId: string): string {
  return `section:${sectionId}`;
}

/**
 * Maps an ITR JSON pointer from the return draft (validation issues and the
 * coverage mapping) to the sheet section that holds the facts behind it. The
 * adapter maps computed totals, not individual inputs, so the honest target is a
 * section, never an invented input field. A pointer with no entry returns null and
 * the Portal JSON drawer says "no sheet field" instead of guessing.
 */
/** `/ITR/ITR1/`, `/ITR/ITR2/`, `/ITR/ITR3/` or `/ITR/ITR4/`. */
const ROOT_PATTERN = /^\/ITR\/ITR[1-4]\//;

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
  // ITR-4 keeps its totals directly under IncomeDeductions.
  { prefix: 'IncomeDeductions/DeductUndChapVIA', sectionId: 'deductions' },
  { prefix: 'IncomeDeductions/IncomeOthSrc', sectionId: 'other-sources' },
  { prefix: 'IncomeDeductions/GrossSalary', sectionId: 'salary' },
  { prefix: 'IncomeDeductions/IncomeFromSal', sectionId: 'salary' },
  { prefix: 'IncomeDeductions/NetSalary', sectionId: 'salary' },
  { prefix: 'IncomeDeductions/DeductionUs16', sectionId: 'salary' },
  // Schedules shared by ITR-2 and ITR-3.
  { prefix: 'ScheduleS', sectionId: 'salary' },
  { prefix: 'ScheduleHP', sectionId: 'house-property' },
  { prefix: 'ScheduleCGFor23', sectionId: 'capital-gains' },
  { prefix: 'ScheduleCG', sectionId: 'capital-gains' },
  { prefix: 'ScheduleOS', sectionId: 'other-sources' },
  { prefix: 'ScheduleVIA', sectionId: 'deductions' },
  { prefix: 'ScheduleVia', sectionId: 'deductions' },
  { prefix: 'ScheduleBP', sectionId: 'business' },
  { prefix: 'ScheduleBp', sectionId: 'business' },
  { prefix: 'PARTA_BS', sectionId: 'business' },
  { prefix: 'ScheduleCYLA', sectionId: 'losses' },
  { prefix: 'ScheduleBFLA', sectionId: 'losses' },
  { prefix: 'ScheduleCFL', sectionId: 'losses' },
  { prefix: 'ScheduleTDS1', sectionId: 'taxes-credits' },
  { prefix: 'ScheduleTDS2', sectionId: 'taxes-credits' },
  { prefix: 'ScheduleTCS', sectionId: 'taxes-credits' },
  { prefix: 'ScheduleIT', sectionId: 'taxes-credits' },
  { prefix: 'TaxPaid/TaxesPaid', sectionId: 'taxes-credits' },
  { prefix: 'FilingStatus/OptOutNewTaxRegime', sectionId: 'elections' },
  { prefix: 'FilingStatus/ItrFilingDueDate', sectionId: 'assessee' },
  { prefix: 'FilingStatus/ReturnFileSec', sectionId: 'assessee' },
  { prefix: 'PersonalInfo', sectionId: 'assessee' },
].sort((a, b) => b.prefix.length - a.prefix.length);

export function sheetSectionForPath(pointer: string): string | null {
  const root = ROOT_PATTERN.exec(pointer);
  if (!root) return null;
  const relative = pointer.slice(root[0].length);
  for (const rule of RULES) {
    if (relative === rule.prefix || relative.startsWith(`${rule.prefix}/`)) return rule.sectionId;
  }
  return null;
}

/** Focus key understood by the canvas: a whole section card. */
export function sectionFocusKey(sectionId: string): string {
  return `section:${sectionId}`;
}

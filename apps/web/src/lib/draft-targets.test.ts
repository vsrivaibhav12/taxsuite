import { describe, expect, it } from 'vitest';
import { sectionFocusKey, sheetSectionForPath } from './draft-targets';

describe('sheetSectionForPath', () => {
  it('maps adapter paths to the sheet section that holds the facts', () => {
    expect(sheetSectionForPath('/ITR/ITR1/ITR1_IncomeDeductions/DeductUndChapVIA/Section80C')).toBe(
      'deductions',
    );
    expect(sheetSectionForPath('/ITR/ITR1/ITR1_IncomeDeductions/IncomeOthSrc')).toBe(
      'other-sources',
    );
    expect(sheetSectionForPath('/ITR/ITR1/ITR1_IncomeDeductions/GrossSalary')).toBe('salary');
    expect(sheetSectionForPath('/ITR/ITR1/TaxPaid/TaxesPaid/TotalTaxesPaid')).toBe('taxes-credits');
    expect(sheetSectionForPath('/ITR/ITR1/PersonalInfo/AssesseeName/SurNameOrOrgName')).toBe(
      'assessee',
    );
    expect(sheetSectionForPath('/ITR/ITR1/FilingStatus/OptOutNewTaxRegime')).toBe('elections');
  });
  it('never guesses a field for computed or unknown paths', () => {
    expect(sheetSectionForPath('/ITR/ITR1/ITR1_TaxComputation/TotalTaxPayable')).toBeNull();
    expect(sheetSectionForPath('/ITR/ITR1/TaxPaid/BalTaxPayable')).toBeNull();
    expect(sheetSectionForPath('/Other/Root')).toBeNull();
    // A sibling that merely shares a text prefix is not the same node.
    expect(sheetSectionForPath('/ITR/ITR1/PersonalInfoExtra')).toBeNull();
  });
  it('builds a section focus key', () => {
    expect(sectionFocusKey('deductions')).toBe('section:deductions');
  });
  it('maps ITR-2, ITR-3 and ITR-4 pointers, not only ITR-1', () => {
    expect(sheetSectionForPath('/ITR/ITR2/ScheduleS/Salaries')).toBe('salary');
    expect(sheetSectionForPath('/ITR/ITR2/ScheduleCGFor23/CurrYrLosses')).toBe('capital-gains');
    expect(sheetSectionForPath('/ITR/ITR3/ScheduleOS/IncOthThanOwnRaceHorse')).toBe(
      'other-sources',
    );
    expect(sheetSectionForPath('/ITR/ITR3/ScheduleCFL/TotalOfBFLossesEarlierYrs')).toBe('losses');
    expect(sheetSectionForPath('/ITR/ITR4/IncomeDeductions/GrossSalary')).toBe('salary');
    expect(sheetSectionForPath('/ITR/ITR4/PersonalInfo/AssesseeName')).toBe('assessee');
  });
});

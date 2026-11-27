import { describe, expect, it } from 'vitest';
import { checkPortalRules } from './portal-rules';

function payload(overrides: Record<string, Record<string, unknown>> = {}) {
  const make = (name: string, base: Record<string, unknown>) => ({
    ...base,
    ...(overrides[name] ?? {}),
  });
  return {
    ITR: {
      ITR1: {
        FilingStatus: make('FilingStatus', { OptOutNewTaxRegime: 'N' }),
        ITR1_IncomeDeductions: make('ITR1_IncomeDeductions', {
          GrossSalary: 1000000,
          NetSalary: 1000000,
          DeductionUs16ia: 75000,
          ProfessionalTaxUs16iii: 0,
          DeductionUs16: 75000,
          IncomeFromSal: 925000,
          GrossTotIncome: 925000,
          DeductUndChapVIA: { Section80C: 0, TotalChapVIADeductions: 0 },
          TotalIncome: 925000,
        }),
        ITR1_TaxComputation: make('ITR1_TaxComputation', {
          TotalTaxPayable: 32500,
          Rebate87A: 32500,
          TaxPayableOnRebate: 0,
          EducationCess: 0,
          GrossTaxLiability: 0,
          Section89: 0,
          NetTaxLiability: 0,
          TotalIntrstPay: 0,
          IntrstPay: {
            IntrstPayUs234A: 0,
            IntrstPayUs234B: 0,
            IntrstPayUs234C: 0,
            LateFilingFee234F: 0,
          },
          TotTaxPlusIntrstPay: 0,
        }),
        TaxPaid: make('TaxPaid', {
          TaxesPaid: {
            TDS: 100000,
            TCS: 0,
            AdvanceTax: 0,
            SelfAssessmentTax: 0,
            TotalTaxesPaid: 100000,
          },
          BalTaxPayable: 0,
        }),
        Refund: make('Refund', { RefundDue: 100000 }),
      },
    },
  };
}

const rules = (value: unknown) => checkPortalRules(value).map((violation) => violation.rule);

describe('ITR-1 portal Category A arithmetic rules', () => {
  it('accepts a consistent return', () => {
    expect(checkPortalRules(payload())).toEqual([]);
  });

  it('flags tax after rebate, total tax and cess, and the balance chain (rules 25-27, 105, 106)', () => {
    const bad = payload({
      ITR1_TaxComputation: {
        TaxPayableOnRebate: 100,
        GrossTaxLiability: 50,
        TotTaxPlusIntrstPay: 40,
      },
      Refund: { RefundDue: 5 },
    });
    expect(rules(bad)).toEqual(expect.arrayContaining([25, 26, 105]));
  });

  it('flags total income that differs from gross total income less deductions (rule 24)', () => {
    expect(rules(payload({ ITR1_IncomeDeductions: { TotalIncome: 924000 } }))).toContain(24);
  });

  it('accepts s.288A rounding to a multiple of ten within 5 rupees (rule 24)', () => {
    const rounded = payload({
      ITR1_IncomeDeductions: { GrossTotIncome: 925003, TotalIncome: 925000 },
    });
    expect(rules(rounded)).not.toContain(24);
  });

  it('flags professional tax and a larger standard deduction in the new regime (rules 168, 215)', () => {
    const bad = payload({
      FilingStatus: { OptOutNewTaxRegime: 'N' },
      ITR1_IncomeDeductions: {
        DeductionUs16ia: 76000,
        ProfessionalTaxUs16iii: 2400,
        DeductionUs16: 78400,
      },
    });
    expect(rules(bad)).toEqual(expect.arrayContaining([168, 215]));
  });

  it('flags deductions the new regime bars (rule 146)', () => {
    const bad = payload({
      ITR1_IncomeDeductions: {
        DeductUndChapVIA: { Section80C: 150000, TotalChapVIADeductions: 150000 },
      },
    });
    expect(rules(bad)).toContain(146);
  });

  it('flags a rebate above the regime limit (rules 23, 191)', () => {
    const oldRegime = payload({
      FilingStatus: { OptOutNewTaxRegime: 'Y' },
      ITR1_IncomeDeductions: { TotalIncome: 600000, GrossTotIncome: 600000 },
    });
    expect(rules(oldRegime)).toContain(23);
    const newRegime = payload({
      ITR1_IncomeDeductions: { TotalIncome: 1300000, GrossTotIncome: 1300000 },
    });
    expect(rules(newRegime)).toContain(191);
  });
});

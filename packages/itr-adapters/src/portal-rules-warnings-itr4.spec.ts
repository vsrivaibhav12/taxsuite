import { describe, expect, it } from 'vitest';
import { checkCategoryBDItr4, ITR4_CATEGORY_BD_BUSINESS_RULES } from './portal-rules-warnings-itr4';
import { ITR4_VALIDATION_CATALOGUE } from './validation-catalogue';

const clean = {
  PersonalInfo: { AadhaarCardNo: '123456789012' },
  IncomeDeductions: {
    IncomeFromBusinessProf: 160000,
    GrossSalary: 0,
    TotalIncome: 160000,
    DeductUndChapVIA: { Section80GG: 0 },
  },
  ScheduleBP: { PersumptiveInc44AD: { TotPersumptiveInc44AD: 160000 } },
  TaxComputation: { Section89: 0 },
  TDSonSalaries: { TotalTDSonSalaries: 0 },
};
const wrap = (itr4: Record<string, unknown>) => ({ ITR: { ITR4: { ...clean, ...itr4 } } });

describe('ITR-4 Category B and D warnings', () => {
  it('reports nothing for a clean payload', () => {
    expect(checkCategoryBDItr4(wrap({}))).toEqual([]);
  });

  it('flags the checkable Category B rules', () => {
    const findings = checkCategoryBDItr4(
      wrap({
        PersonalInfo: {},
        IncomeDeductions: {
          ...clean.IncomeDeductions,
          IncomeFromBusinessProf: 100000,
          TotalIncome: 0,
        },
        TDSonSalaries: { TotalTDSonSalaries: 5000 },
        TDSonOthThanSals: {
          TDSonOthThanSalDtls: [{ TDSSection: '194IA' }, { TDSSection: '195' }],
        },
        ScheduleTDS3Dtls: { TDS3Details: [{ TDSSection: '194R' }, { TDSSection: '196A' }] },
      }),
    );
    expect(findings.map((f) => `${f.category}${f.serial}`).sort()).toEqual(
      ['B1', 'B2', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9'].sort(),
    );
  });

  it('does not treat 194R as special-rate income in the first TDS schedule', () => {
    const findings = checkCategoryBDItr4(
      wrap({ TDSonOthThanSals: { TDSonOthThanSalDtls: [{ TDSSection: '194R' }] } }),
    );
    expect(findings).toEqual([]);
  });

  it('flags Category D: relief under s.89 and s.80GG above 60,000', () => {
    const findings = checkCategoryBDItr4(
      wrap({
        TaxComputation: { Section89: 3000 },
        IncomeDeductions: {
          ...clean.IncomeDeductions,
          DeductUndChapVIA: { Section80GG: 70000 },
        },
      }),
    );
    expect(findings.map((f) => `${f.category}${f.serial}`).sort()).toEqual(['D1', 'D2']);
  });

  it('exposes warning-level rules that exist in the ITR-4 catalogue', () => {
    const payload = wrap({ PersonalInfo: {}, TaxComputation: { Section89: 3000 } });
    const issues = ITR4_CATEGORY_BD_BUSINESS_RULES.flatMap((rule) =>
      rule.evaluate(payload, { formCode: 'ITR-4' } as never),
    );
    expect(issues).toHaveLength(2);
    expect(issues.every((issue) => issue.severity === 'WARNING')).toBe(true);
    for (const rule of ITR4_CATEGORY_BD_BUSINESS_RULES) {
      const match = /_([BD])(\d{3})$/.exec(rule.code);
      const category = match?.[1];
      const serial = Number(match?.[2]);
      expect(
        ITR4_VALIDATION_CATALOGUE.entries.some(
          (entry) => entry.category === category && entry.serial === serial,
        ),
      ).toBe(true);
      expect(rule.evaluate(payload, { formCode: 'ITR-1' } as never)).toEqual([]);
    }
  });
});

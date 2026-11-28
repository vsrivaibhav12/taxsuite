import { describe, expect, it } from 'vitest';
import { ITR1_VALIDATION_CATALOGUE } from './validation-catalogue';
import { checkCategoryBD, ITR1_CATEGORY_BD_BUSINESS_RULES } from './portal-rules-warnings';

const base = {
  PersonalInfo: { AadhaarCardNo: '123456789012' },
  ITR1_IncomeDeductions: { GrossSalary: 500000 },
  ITR1_TaxComputation: { Section89: 0 },
  TDSonSalaries: { TotalTDSonSalaries: 10000 },
};
const wrap = (itr1: Record<string, unknown>) => ({ ITR: { ITR1: { ...base, ...itr1 } } });

describe('Category B and D warnings', () => {
  it('reports nothing for a clean payload', () => {
    expect(checkCategoryBD(wrap({}))).toEqual([]);
  });

  it('warns when no Aadhaar number is quoted (B2)', () => {
    const findings = checkCategoryBD(wrap({ PersonalInfo: {} }));
    expect(findings).toEqual([expect.objectContaining({ category: 'B', serial: 2 })]);
  });

  it('flags TDS sections that make ITR-1 unavailable (B3 to B8)', () => {
    const findings = checkCategoryBD(
      wrap({
        TDSonOthThanSals: {
          TDSonOthThanSal: [{ TDSSection: '194IA' }, { TDSSection: '195' }, { TDSSection: '194C' }],
        },
        ScheduleTDS3Dtls: {
          TDS3Details: [{ TDSSection: '194S' }, { TDSSection: '196A' }, { TDSSection: '194Q' }],
        },
      }),
    );
    expect(findings.map((f) => f.serial).sort()).toEqual([3, 4, 5, 6, 7, 8]);
    expect(findings.every((f) => f.category === 'B')).toBe(true);
  });

  it('flags TDS on salary above gross salary (B9)', () => {
    const findings = checkCategoryBD(wrap({ TDSonSalaries: { TotalTDSonSalaries: 600000 } }));
    expect(findings).toEqual([expect.objectContaining({ category: 'B', serial: 9 })]);
  });

  it('flags relief under s.89 without Form 10E (D1)', () => {
    const findings = checkCategoryBD(wrap({ ITR1_TaxComputation: { Section89: 5000 } }));
    expect(findings).toEqual([expect.objectContaining({ category: 'D', serial: 1 })]);
  });

  it('exposes warning-level rules that exist in the catalogue and never raise errors', () => {
    const payload = wrap({
      PersonalInfo: {},
      TDSonSalaries: { TotalTDSonSalaries: 600000 },
      ITR1_TaxComputation: { Section89: 5000 },
    });
    const issues = ITR1_CATEGORY_BD_BUSINESS_RULES.flatMap((rule) =>
      rule.evaluate(payload, { formCode: 'ITR-1' } as never),
    );
    expect(issues.length).toBe(3);
    expect(issues.every((issue) => issue.severity === 'WARNING')).toBe(true);
    for (const rule of ITR1_CATEGORY_BD_BUSINESS_RULES) {
      const [, category, serial] = /_([BD])(\d{3})$/.exec(
        rule.code,
      ) as RegExpExecArray as unknown as [string, 'B' | 'D', string];
      expect(
        ITR1_VALIDATION_CATALOGUE.entries.some(
          (entry) => entry.category === category && entry.serial === Number(serial),
        ),
      ).toBe(true);
      expect(rule.evaluate(payload, { formCode: 'ITR-4' } as never)).toEqual([]);
    }
  });
});

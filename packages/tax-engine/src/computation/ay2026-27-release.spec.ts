import { describe, expect, it } from 'vitest';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle, AY2026_27_RELEASE_CODE } from '../ay2026-27-release';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Engineering-derived expectations for ACT1961.AY2026-27.R1. Each figure is
 * worked by hand from the cited provisions; none is owner-verified yet (see
 * docs/VERIFICATION_REGISTER.md) and none replaces a verified golden case.
 */
function salaryOnly(gross: string) {
  const input = withFyPeriodCode(syntheticInput());
  return syntheticRequest({
    input: {
      ...input,
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s1',
          headCode: 'SALARY',
          sourceName: 'Employer A',
          grossAmount: gross,
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: { employerName: 'Employer A', professionalTax: '0.00' },
        },
      ],
      deductions: [],
      credits: [],
    },
    rules: createAy202627Bundle(),
  });
}

describe(AY2026_27_RELEASE_CODE, () => {
  it('allows no professional-tax deduction in the new regime (s.115BAC(2)(ii), portal rule 168)', () => {
    const request = salaryOnly('1300000.00');
    const [item] = request.input.incomeItems;
    const output = computeTaxCase({
      ...request,
      input: {
        ...request.input,
        incomeItems: [{ ...item!, details: { ...item!.details, professionalTax: '2400.00' } }],
      },
    });
    // 13,00,000 less the 75,000 standard deduction only; the 2,400 is not deducted.
    expect(output.totalIncome).toBe('1225000.00');
    expect(output.selectedRegimeDetail?.professionalTax).toBe('0.00');
  });

  it('is a complete, cited ACT_1961 bundle effective for FY 2025-26', () => {
    const bundle = createAy202627Bundle();
    expect(bundle.release.framework).toBe('ACT_1961');
    for (const code of Object.keys(bundle.parameters)) {
      expect(bundle.parameterSources?.[code], code).toBeDefined();
      expect(bundle.parameterSources?.[code]?.effectiveFrom).toBe('2025-04-01');
      expect(bundle.parameterSources?.[code]?.effectiveTo).toBe('2026-03-31');
    }
  });

  it('new regime: salary Rs 12,75,000 is nil after the Rs 75,000 deduction and the Rs 60,000 rebate', () => {
    const output = computeTaxCase(salaryOnly('1275000.00'));
    expect(output.totalIncome).toBe('1200000.00');
    // 4,00,000 x 5% + 4,00,000 x 10% = 60,000, wholly rebated under s.87A(1A).
    expect(output.normalRateTax).toBe('60000.00');
    expect(output.rebate).toBe('60000.00');
    expect(output.cess).toBe('0.00');
  });

  it('new regime: marginal relief limits tax to income above Rs 12,00,000', () => {
    // Taxable 12,25,000: slab tax 63,750; relief caps tax at 25,000; cess 1,000.
    const output = computeTaxCase(salaryOnly('1300000.00'));
    expect(output.totalIncome).toBe('1225000.00');
    expect(output.normalRateTax).toBe('63750.00');
    expect(output.rebate).toBe('38750.00');
    expect(output.cess).toBe('1000.00');
  });

  it('refuses a computation date outside the effective window', () => {
    const request = salaryOnly('1000000.00');
    expect(() =>
      computeTaxCase({
        ...request,
        input: {
          ...request.input,
          case: {
            ...request.input.case,
            taxPeriod: { ...request.input.case.taxPeriod, periodEnd: '2027-03-31' },
          },
        },
      }),
    ).toThrow(/PARAMETER_NOT_EFFECTIVE/);
  });
});

import { describe, expect, it } from 'vitest';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle } from '../ay2026-27-release';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * ss.288A/288B in release ACT1961.AY2026-27.R1 (owner-unverified, A-018).
 * Salary 15,00,007 less the Rs 75,000 new-regime deduction is 14,25,007, which
 * s.288A rounds to 14,25,010 (paise ignored, last digit 7 rounds up).
 */
describe('AY 2026-27 rounding (ss.288A, 288B)', () => {
  const base = withFyPeriodCode(syntheticInput());
  const request = syntheticRequest({
    input: {
      ...base,
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          headCode: 'SALARY',
          sourceName: 'Employer A',
          grossAmount: '1500007.00',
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

  it('rounds total income to the nearest ten rupees', () => {
    const output = computeTaxCase(request);
    expect(output.totalIncome).toBe('1425010.00');
    expect(output.trace.some((line) => line.lineCode.startsWith('ROUNDING.TOTAL_INCOME'))).toBe(
      true,
    );
  });

  it('computes slab tax on the rounded income and rounds total tax and cess to ten rupees', () => {
    const output = computeTaxCase(request);
    // 20,000 + 40,000 + (14,25,010 - 12,00,000) x 15% = 93,751.50 slab tax.
    expect(output.normalRateTax).toBe('93751.50');
    // Cess 4% = 3,750.06; liability 97,501.56, paise ignored -> 97,501 -> 97,500 (s.288B).
    expect(output.cess).toBe('3750.06');
    const line = output.trace.find((entry) => entry.lineCode === 'ROUNDING.TAX_PAYABLE.NEW');
    expect(line?.amount).toBe('97500.00');
  });

  it('labels the rounding trace as owner-unverified', () => {
    const output = computeTaxCase(request);
    const line = output.trace.find((entry) => entry.lineCode === 'ROUNDING.TAX_PAYABLE.NEW');
    expect(line?.explanation).toMatch(/owner-unverified/);
  });
});

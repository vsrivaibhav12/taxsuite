import { describe, expect, it } from 'vitest';
import { formatDecimal } from '../money';
import { computeSalaryIncome } from './salary';
import { syntheticInput, testContext } from './test-support';

describe('salary computation', () => {
  it('applies the standard deduction and professional tax for the regime', () => {
    const { reader, trace, issues } = testContext();
    const result = computeSalaryIncome({
      input: syntheticInput(),
      regime: 'OLD',
      reader,
      trace,
      issues,
    });

    expect(formatDecimal(result.gross)).toBe('1200000.00');
    expect(formatDecimal(result.standardDeduction)).toBe('50000.00');
    expect(formatDecimal(result.professionalTax)).toBe('2400.00');
    expect(formatDecimal(result.income)).toBe('1147600.00');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('uses the regime-specific standard deduction parameter', () => {
    const { reader, trace, issues } = testContext();
    const result = computeSalaryIncome({
      input: syntheticInput(),
      regime: 'NEW',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.income)).toBe('1122600.00');
  });

  it('never reduces salary below zero', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s9',
          headCode: 'SALARY',
          grossAmount: '40000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeSalaryIncome({ input, regime: 'NEW', reader, trace, issues });
    expect(formatDecimal(result.income)).toBe('0.00');
  });

  it('blocks a salary exemption because no exemption rule is released', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s8',
          headCode: 'SALARY',
          grossAmount: '900000.00',
          exemptAmount: '150000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    computeSalaryIncome({ input, regime: 'OLD', reader, trace, issues });
    expect(issues.list().map((issue) => issue.code)).toContain('SALARY_EXEMPTION_UNSUPPORTED');
    expect(issues.hasBlockers()).toBe(true);
  });

  it('caps professional tax at the released limit and warns', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s7',
          headCode: 'SALARY',
          grossAmount: '900000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: { professionalTax: '5000.00' },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeSalaryIncome({ input, regime: 'OLD', reader, trace, issues });
    expect(formatDecimal(result.professionalTax)).toBe('2500.00');
    expect(issues.list().map((issue) => issue.code)).toContain('PROFESSIONAL_TAX_CAPPED');
  });

  it('reports zero salary when no salary item is confirmed', () => {
    const { reader, trace, issues } = testContext();
    const result = computeSalaryIncome({
      input: syntheticInput({ incomeItems: [] }),
      regime: 'OLD',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.income)).toBe('0.00');
    expect(issues.hasBlockers()).toBe(false);
  });
});

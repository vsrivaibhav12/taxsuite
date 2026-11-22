import { describe, expect, it } from 'vitest';
import { formatDecimal } from '../money';
import type { IncomeItem } from '@taxsuite/domain';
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

const salaryItem = (
  id: string,
  details: IncomeItem['details'],
  gross = '900000.00',
): IncomeItem => ({
  id,
  headCode: 'SALARY',
  sourceName: String(details['employerName'] ?? id),
  grossAmount: gross,
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details,
});

const exemptionClaim = (claimedAmount: string) => ({
  label: 'As stated by the preparer',
  claimedAmount,
  sourceReference: 'Manual entry',
  treatment: 'RECORD_ONLY',
  computation: 'NOT_COMPUTED',
});

describe('salary hardening', () => {
  it('blocks more than one employer instead of aggregating silently', () => {
    const input = syntheticInput({
      incomeItems: [
        salaryItem('00000000-0000-4000-8000-0000000000m1', { employerName: 'Employer A' }),
        salaryItem('00000000-0000-4000-8000-0000000000m2', { employerName: 'Employer B' }),
      ],
    });
    const { reader, trace, issues } = testContext();
    computeSalaryIncome({ input, regime: 'OLD', reader, trace, issues });
    expect(issues.list().map((issue) => issue.code)).toContain('MULTIPLE_EMPLOYERS_UNSUPPORTED');
    expect(issues.hasBlockers()).toBe(true);
  });

  it('treats two entries for the same employer as one employer', () => {
    const input = syntheticInput({
      incomeItems: [
        salaryItem('00000000-0000-4000-8000-0000000000m3', { employerName: 'Employer A' }),
        salaryItem('00000000-0000-4000-8000-0000000000m4', { employerName: 'Employer A' }),
      ],
    });
    const { reader, trace, issues } = testContext();
    computeSalaryIncome({ input, regime: 'OLD', reader, trace, issues });
    expect(issues.hasBlockers()).toBe(false);
  });

  it('blocks a non-zero record-only exemption claim and never reduces taxable salary', () => {
    const withClaim = syntheticInput({
      incomeItems: [
        salaryItem('00000000-0000-4000-8000-0000000000x1', {
          employerName: 'Employer A',
          exemptionClaims: [exemptionClaim('150000.00')],
        }),
      ],
    });
    const baseline = syntheticInput({
      incomeItems: [
        salaryItem('00000000-0000-4000-8000-0000000000x2', { employerName: 'Employer A' }),
      ],
    });
    const a = testContext();
    const claimed = computeSalaryIncome({
      input: withClaim,
      regime: 'OLD',
      reader: a.reader,
      trace: a.trace,
      issues: a.issues,
    });
    const b = testContext();
    const plain = computeSalaryIncome({
      input: baseline,
      regime: 'OLD',
      reader: b.reader,
      trace: b.trace,
      issues: b.issues,
    });
    expect(a.issues.list().map((issue) => issue.code)).toContain(
      'SALARY_EXEMPTION_CLAIM_RECORD_ONLY',
    );
    expect(a.issues.hasBlockers()).toBe(true);
    expect(formatDecimal(claimed.income)).toBe(formatDecimal(plain.income));
    expect(b.issues.hasBlockers()).toBe(false);
  });

  it('does not block a zero claim but rejects a malformed or unmarked one', () => {
    const run = (exemptionClaims: unknown) => {
      const input = syntheticInput({
        incomeItems: [
          salaryItem('00000000-0000-4000-8000-0000000000x3', {
            employerName: 'Employer A',
            exemptionClaims,
          }),
        ],
      });
      const context = testContext();
      computeSalaryIncome({
        input,
        regime: 'OLD',
        reader: context.reader,
        trace: context.trace,
        issues: context.issues,
      });
      return context.issues;
    };
    expect(run([exemptionClaim('0.00')]).hasBlockers()).toBe(false);
    expect(run('not-an-array').hasBlockers()).toBe(true);
    expect(run([{ ...exemptionClaim('10.00'), treatment: 'APPLIED' }]).hasBlockers()).toBe(true);
    expect(run([exemptionClaim('1,000')]).hasBlockers()).toBe(true);
  });
});

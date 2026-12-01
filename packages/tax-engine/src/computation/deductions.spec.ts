import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeDeductions } from './deductions';
import { syntheticInput, testContext } from './test-support';

const bankInterest = parseMoney('50000.00');
const seniorDepositInterest = parseMoney('75000.00');
const grossTotalIncome = parseMoney('1200000.00');
const defaultContext = {
  ageCategory: 'GENERAL' as const,
  bankInterest,
  seniorDepositInterest,
  grossTotalIncome,
};

describe('Chapter VI-A deductions', () => {
  it('applies each cap under the old regime', () => {
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input: syntheticInput(),
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('185000.00');
    expect(formatDecimal(result.byCode['80C']?.allowed ?? parseMoney('0'))).toBe('150000.00');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('excludes deductions the new regime does not allow', () => {
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input: syntheticInput(),
      regime: 'NEW',
      bankInterest,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('0.00');
    const codes = issues.list().map((issue) => issue.code);
    expect(codes.filter((code) => code === 'DEDUCTION_NOT_ALLOWED')).toHaveLength(3);
  });

  it('caps a claim at the released ceiling', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000d9',
          provisionCode: '80C',
          claimedAmount: '200000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('150000.00');
  });

  it('limits an interest-specific deduction to the interest actually earned', () => {
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input: syntheticInput(),
      regime: 'OLD',
      bankInterest: parseMoney('4000.00'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.byCode['80TTA']?.allowed ?? parseMoney('0'))).toBe('4000.00');
  });

  it('excludes a claim whose evidence is unsupported', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000d8',
          provisionCode: '80C',
          claimedAmount: '100000.00',
          evidenceStatus: 'UNSUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('0.00');
    expect(issues.list().map((issue) => issue.code)).toContain('DEDUCTION_UNSUPPORTED');
  });

  it('blocks an approval that exceeds the claim', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000d7',
          provisionCode: '80C',
          claimedAmount: '100000.00',
          approvedAmount: '120000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    computeDeductions({ input, regime: 'OLD', bankInterest, reader, trace, issues });
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_DEDUCTION_APPROVAL');
  });

  it('matches a catalogue identifier to the released engine code', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000e1',
          provisionCode: 'SEC_80C',
          claimedAmount: '100000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({ input, regime: 'OLD', bankInterest, reader, trace, issues });
    expect(formatDecimal(result.totalAllowed)).toBe('100000.00');
    expect(result.byCode['80C']).toBeDefined();
    expect(issues.list().map((issue) => issue.code)).not.toContain('DEDUCTION_NOT_ALLOWED');
  });

  it('keeps the earlier normalisation for a code outside the catalogue', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000e2',
          provisionCode: '80-C',
          claimedAmount: '1000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({ input, regime: 'OLD', bankInterest, reader, trace, issues });
    expect(result.byCode['80C']).toBeDefined();
  });

  it('applies 80D self/family and parent caps with preventive check-up', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000h1',
          provisionCode: '80D',
          claimedAmount: '85000.00',
          evidenceStatus: 'SUPPORTED',
          details: {
            selfFamilyPremium: '30000.00',
            parentsPremium: '50000.00',
            preventiveCheckup: '5000.00',
          },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('50000.00');
    expect(formatDecimal(result.byCode['80D']!.allowed)).toBe('50000.00');
  });

  it('applies 80D senior-citizen self/family and parent caps', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000h2',
          provisionCode: '80D',
          claimedAmount: '120000.00',
          evidenceStatus: 'SUPPORTED',
          details: {
            selfFamilyPremium: '60000.00',
            selfFamilySenior: true,
            parentsPremium: '60000.00',
            parentsSenior: true,
          },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('100000.00');
  });

  it('caps 80CCD(2) by employer type and Basic+DA', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000n1',
          provisionCode: '80CCD2',
          claimedAmount: '200000.00',
          evidenceStatus: 'SUPPORTED',
          details: {
            employerType: 'GOVT',
            basicAndDaAmount: '1000000.00',
          },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'NEW',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('140000.00');
  });

  it('allows 80TTB only for senior citizens', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000t1',
          provisionCode: '80TTB',
          claimedAmount: '60000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const seniorResult = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: { ...defaultContext, ageCategory: 'SENIOR' },
    });
    expect(formatDecimal(seniorResult.totalAllowed)).toBe('50000.00');

    const generalTrace = trace;
    const generalIssues = issues;
    const generalResult = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace: generalTrace,
      issues: generalIssues,
      context: defaultContext,
    });
    expect(formatDecimal(generalResult.totalAllowed)).toBe('0.00');
  });

  it('allows 80E education-loan interest without a monetary cap', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000e3',
          provisionCode: '80E',
          claimedAmount: '120000.00',
          evidenceStatus: 'SUPPORTED',
          details: { loanPeriodYears: 5 },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('120000.00');
  });

  it('applies 80G category percentage, cash limit and qualifying limit', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000g1',
          provisionCode: '80G',
          claimedAmount: '50000.00',
          evidenceStatus: 'SUPPORTED',
          details: {
            category: '50_QL',
            doneeName: 'Registered Trust',
            cashAmount: '0.00',
          },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    // 10% of GTI = 120,000, so full claim is within qualifying limit; 50% allowed.
    expect(formatDecimal(result.totalAllowed)).toBe('25000.00');
  });

  it('disallows a cash donation above the 80G cash limit in full (s.80G(5D))', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000g2',
          provisionCode: '80G',
          claimedAmount: '5000.00',
          evidenceStatus: 'SUPPORTED',
          details: {
            category: '100_NOP',
            doneeName: 'Registered Trust',
            cashAmount: '5000.00',
          },
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    // Cash above the Rs 2,000 limit is not trimmed to the limit; the whole sum is disallowed.
    expect(formatDecimal(result.totalAllowed)).toBe('0.00');
  });

  it('enforces the 80CCE aggregate cap across 80C, 80CCC and 80CCD(1)', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000c1',
          provisionCode: '80C',
          claimedAmount: '100000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
        {
          id: '00000000-0000-4000-8000-0000000000c2',
          provisionCode: '80CCC',
          claimedAmount: '80000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
        {
          id: '00000000-0000-4000-8000-0000000000c3',
          provisionCode: '80CCD1',
          claimedAmount: '50000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = computeDeductions({
      input,
      regime: 'OLD',
      bankInterest,
      reader,
      trace,
      issues,
      context: defaultContext,
    });
    expect(formatDecimal(result.totalAllowed)).toBe('150000.00');
    expect(formatDecimal(result.byCode['80C']!.allowed)).toBe('100000.00');
    expect(formatDecimal(result.byCode['80CCC']!.allowed)).toBe('50000.00');
    expect(formatDecimal(result.byCode['80CCD1']!.allowed)).toBe('0.00');
  });
});

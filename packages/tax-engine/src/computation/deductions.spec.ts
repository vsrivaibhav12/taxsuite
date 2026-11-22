import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeDeductions } from './deductions';
import { syntheticInput, testContext } from './test-support';

const bankInterest = parseMoney('50000.00');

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
});

import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeSection89Relief } from './relief';
import { syntheticInput, testContext } from './test-support';

describe('section 89 relief', () => {
  it('allows a supported section 89 relief claim up to tax before relief', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000r1',
          provisionCode: 'SEC_89',
          claimedAmount: '10000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { trace, issues } = testContext();
    const result = computeSection89Relief({
      input,
      taxBeforeRelief: parseMoney('50000.00'),
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('10000.00');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('caps relief at tax before relief', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000r2',
          provisionCode: 'SEC_89',
          claimedAmount: '60000.00',
          evidenceStatus: 'SUPPORTED',
          details: {},
        },
      ],
    });
    const { trace, issues } = testContext();
    const result = computeSection89Relief({
      input,
      taxBeforeRelief: parseMoney('50000.00'),
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('50000.00');
    expect(issues.list().map((issue) => issue.code)).toContain('SECTION_89_EXCEEDS_TAX');
  });

  it('excludes unsupported evidence', () => {
    const input = syntheticInput({
      deductions: [
        {
          id: '00000000-0000-4000-8000-0000000000r3',
          provisionCode: 'SEC_89',
          claimedAmount: '10000.00',
          evidenceStatus: 'UNSUPPORTED',
          details: {},
        },
      ],
    });
    const { trace, issues } = testContext();
    const result = computeSection89Relief({
      input,
      taxBeforeRelief: parseMoney('50000.00'),
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('0.00');
    expect(issues.list().map((issue) => issue.code)).toContain('SECTION_89_EVIDENCE_UNSUPPORTED');
  });
});

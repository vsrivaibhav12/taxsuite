import { describe, expect, it } from 'vitest';
import { formatDecimal } from '../money';
import { computeOtherSourcesIncome } from './other-sources';
import { syntheticInput, testContext } from './test-support';

describe('other-source income', () => {
  it('separates bank interest from other other-source income', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000o2',
          headCode: 'OTHER_SOURCES',
          subheadCode: 'BANK_INTEREST',
          grossAmount: '30000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        },
        {
          id: '00000000-0000-4000-8000-0000000000o3',
          headCode: 'OTHER_SOURCES',
          subheadCode: 'DIVIDEND',
          grossAmount: '20000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const { trace, issues } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues });
    expect(formatDecimal(result.taxable)).toBe('50000.00');
    expect(formatDecimal(result.bankInterest)).toBe('30000.00');
  });

  it('nets an exempt amount from taxable income and keeps it visible', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000o4',
          headCode: 'OTHER_SOURCES',
          subheadCode: 'BANK_INTEREST',
          grossAmount: '10000.00',
          exemptAmount: '4000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const { trace, issues } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues });
    expect(formatDecimal(result.taxable)).toBe('6000.00');
    expect(formatDecimal(result.bankInterest)).toBe('6000.00');
    expect(formatDecimal(result.exempt)).toBe('4000.00');
  });

  it('reports zero when no other-source item exists', () => {
    const { trace, issues } = testContext();
    const result = computeOtherSourcesIncome({
      input: syntheticInput({ incomeItems: [] }),
      trace,
      issues,
    });
    expect(formatDecimal(result.taxable)).toBe('0.00');
    expect(result.sourceItemIds).toHaveLength(0);
  });
});

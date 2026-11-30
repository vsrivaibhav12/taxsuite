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
    const { trace, issues, reader } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues, reader });
    expect(formatDecimal(result.taxable)).toBe('50000.00');
    expect(formatDecimal(result.bankInterest)).toBe('30000.00');
  });

  it('counts savings and fixed-deposit interest, but not dividends, toward the s.80TTB base', () => {
    const item = (id: string, subheadCode: string, grossAmount: string) => ({
      id,
      headCode: 'OTHER_SOURCES' as const,
      subheadCode,
      grossAmount,
      exemptAmount: '0.00',
      currencyCode: 'INR' as const,
      details: {},
    });
    const input = syntheticInput({
      incomeItems: [
        item('00000000-0000-4000-8000-0000000000p1', 'BANK_INTEREST', '30000.00'),
        item('00000000-0000-4000-8000-0000000000p2', 'FIXED_DEPOSIT_INTEREST', '25000.00'),
        item('00000000-0000-4000-8000-0000000000p3', 'DIVIDEND', '20000.00'),
      ],
    });
    const { trace, issues, reader } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues, reader });
    expect(formatDecimal(result.seniorDepositInterest)).toBe('55000.00');
    // 80TTA keeps its narrower savings-only base.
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
    const { trace, issues, reader } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues, reader });
    expect(formatDecimal(result.taxable)).toBe('6000.00');
    expect(formatDecimal(result.bankInterest)).toBe('6000.00');
    expect(formatDecimal(result.exempt)).toBe('4000.00');
  });

  it('reports zero when no other-source item exists', () => {
    const { trace, issues, reader } = testContext();
    const result = computeOtherSourcesIncome({
      input: syntheticInput({ incomeItems: [] }),
      trace,
      issues,
      reader,
    });
    expect(formatDecimal(result.taxable)).toBe('0.00');
    expect(result.sourceItemIds).toHaveLength(0);
  });

  it('deducts one-third of family pension up to the released cap', () => {
    const input = syntheticInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000o5',
          headCode: 'OTHER_SOURCES',
          subheadCode: 'FAMILY_PENSION',
          grossAmount: '60000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const { trace, issues, reader } = testContext();
    const result = computeOtherSourcesIncome({ input, trace, issues, reader });
    expect(formatDecimal(result.familyPensionDeduction)).toBe('15000.00');
    expect(formatDecimal(result.taxable)).toBe('45000.00');
  });

  it.each(['LOTTERY', 'Lottery winnings', 'ONLINE_GAMING', 'betting'])(
    'blocks %s instead of taxing it at slab rates (s.115BB is not modelled)',
    (subheadCode) => {
      const input = syntheticInput({
        incomeItems: [
          {
            id: '00000000-0000-4000-8000-0000000000o9',
            headCode: 'OTHER_SOURCES',
            subheadCode,
            grossAmount: '100000.00',
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: {},
          },
        ],
      });
      const { trace, issues, reader } = testContext();
      computeOtherSourcesIncome({ input, trace, issues, reader });
      expect(issues.list().map((issue) => issue.code)).toContain('LOTTERY_WINNINGS_UNSUPPORTED');
    },
  );

  it('does not mistake interest or dividends for winnings', () => {
    const input = syntheticInput({
      incomeItems: ['BANK_INTEREST', 'DIVIDEND', 'FIXED_DEPOSIT_INTEREST'].map(
        (subheadCode, i) => ({
          id: `00000000-0000-4000-8000-0000000000p${i}`,
          headCode: 'OTHER_SOURCES',
          subheadCode,
          grossAmount: '1000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        }),
      ),
    });
    const { trace, issues, reader } = testContext();
    computeOtherSourcesIncome({ input, trace, issues, reader });
    expect(issues.list().map((issue) => issue.code)).not.toContain('LOTTERY_WINNINGS_UNSUPPORTED');
  });
});

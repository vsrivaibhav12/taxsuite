import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { applyTaxCredits } from './credits';
import { syntheticBundle, syntheticInput, testContext } from './test-support';

describe('tax credits', () => {
  it('sums confirmed credits by type', () => {
    const input = syntheticInput({
      credits: [
        {
          id: '00000000-0000-4000-8000-0000000000t1',
          creditType: 'TDS',
          amountClaimed: '60000.00',
          details: {},
        },
        {
          id: '00000000-0000-4000-8000-0000000000t2',
          creditType: 'TDS',
          amountClaimed: '25000.00',
          details: {},
        },
        {
          id: '00000000-0000-4000-8000-0000000000t3',
          creditType: 'TCS',
          amountClaimed: '5000.00',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = applyTaxCredits({
      input,
      liabilityBeforeCredits: parseMoney('200000'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.claimed)).toBe('90000.00');
    expect(formatDecimal(result.allowed)).toBe('90000.00');
  });

  it('applies an excess credit as refund when the release allows it', () => {
    const { reader, trace, issues } = testContext();
    const result = applyTaxCredits({
      input: syntheticInput(),
      liabilityBeforeCredits: parseMoney('50000'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('100000.00');
  });

  it('caps credits at liability when excess refunds are disabled', () => {
    const bundle = syntheticBundle({ 'CREDITS.REFUND_EXCESS': false });
    const context = testContext(bundle);
    const result = applyTaxCredits({
      input: syntheticInput(),
      liabilityBeforeCredits: parseMoney('50000'),
      reader: context.reader,
      trace: context.trace,
      issues: context.issues,
    });
    expect(formatDecimal(result.allowed)).toBe('50000.00');
    expect(context.issues.list().map((issue) => issue.code)).toContain(
      'CREDIT_EXCESS_NOT_REFUNDED',
    );
  });

  it('excludes a credit type the release does not apply', () => {
    const input = syntheticInput({
      credits: [
        {
          id: '00000000-0000-4000-8000-0000000000t9',
          creditType: 'OTHER',
          amountClaimed: '1000.00',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = applyTaxCredits({
      input,
      liabilityBeforeCredits: parseMoney('100000'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('0.00');
    expect(issues.list().map((issue) => issue.code)).toContain('CREDIT_TYPE_NOT_APPLIED');
  });

  it('warns when a claimed credit differs from the matched amount', () => {
    const input = syntheticInput({
      credits: [
        {
          id: '00000000-0000-4000-8000-0000000000t8',
          creditType: 'TDS',
          amountClaimed: '100000.00',
          amountMatched: '95000.00',
          details: {},
        },
      ],
    });
    const { reader, trace, issues } = testContext();
    const result = applyTaxCredits({
      input,
      liabilityBeforeCredits: parseMoney('200000'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(result.allowed)).toBe('100000.00');
    expect(issues.list().map((issue) => issue.code)).toContain('CREDIT_RECONCILIATION_DIFFERENCE');
  });
});

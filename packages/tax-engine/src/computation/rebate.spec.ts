import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeRebate } from './rebate';
import { testContext } from './test-support';

describe('section 87A rebate', () => {
  it('rebates the tax when income is within the threshold', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('10000'),
      totalIncome: parseMoney('450000'),
      regime: 'OLD',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('10000.00');
  });

  it('caps the rebate at the released maximum', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('20000'),
      totalIncome: parseMoney('500000'),
      regime: 'OLD',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('12500.00');
  });

  it('gives no rebate just above the threshold when marginal relief is disabled', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('22500'),
      totalIncome: parseMoney('600000'),
      regime: 'OLD',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('0.00');
  });

  it('applies marginal relief above the threshold when the release enables it', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('22000'),
      totalIncome: parseMoney('720000'),
      regime: 'NEW',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('2000.00');
  });

  it('records an explicit zero when the regime has no rebate parameters', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('1000'),
      totalIncome: parseMoney('100000'),
      regime: 'TEST_ONLY',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('0.00');
    expect(trace.build()[0]?.method).toContain('no rebate parameters');
  });

  it('never exceeds the tax before rebate', () => {
    const { reader, trace, issues } = testContext();
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney('500'),
      totalIncome: parseMoney('720000'),
      regime: 'NEW',
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(rebate)).toBe('0.00');
  });
});

import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeCess } from './cess';
import { testContext } from './test-support';

describe('cess', () => {
  it('applies the released cess rate to tax plus surcharge', () => {
    const { reader, trace, issues } = testContext();
    const cess = computeCess({
      taxPlusSurcharge: parseMoney('100000'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(cess)).toBe('4000.00');
  });

  it('keeps decimal precision on fractional amounts', () => {
    const { reader, trace, issues } = testContext();
    const cess = computeCess({
      taxPlusSurcharge: parseMoney('114520'),
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(cess)).toBe('4580.80');
  });
});

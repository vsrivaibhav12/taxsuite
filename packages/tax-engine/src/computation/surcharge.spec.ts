import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeSurcharge } from './surcharge';
import { readSlabs } from './slabs';
import { syntheticBundle, testContext } from './test-support';

describe('surcharge and marginal relief', () => {
  it('applies the band rate to tax after rebate', () => {
    const { reader, trace, issues } = testContext();
    const slabs = readSlabs(reader, 'OLD', issues);
    const surcharge = computeSurcharge({
      taxAfterRebate: parseMoney('100000'),
      totalIncome: parseMoney('6000000'),
      regime: 'OLD',
      slabs,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(surcharge)).toBe('10000.00');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('limits the total to the threshold tax plus the excess income', () => {
    const { reader, trace, issues } = testContext();
    const slabs = readSlabs(reader, 'OLD', issues);
    const surcharge = computeSurcharge({
      taxAfterRebate: parseMoney('1342500'),
      totalIncome: parseMoney('5100000'),
      regime: 'OLD',
      slabs,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(surcharge)).toBe('70000.00');
  });

  it('is zero when the release defines no surcharge bands', () => {
    const bundle = syntheticBundle();
    const parameters = { ...bundle.parameters };
    delete parameters['SURCHARGE.BANDS.NEW'];
    const { reader, trace, issues } = testContext({ ...bundle, parameters });
    const surcharge = computeSurcharge({
      taxAfterRebate: parseMoney('100000'),
      totalIncome: parseMoney('9000000'),
      regime: 'NEW',
      slabs: [],
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(surcharge)).toBe('0.00');
  });

  it('rejects non-contiguous surcharge bands', () => {
    const bundle = syntheticBundle({
      'SURCHARGE.BANDS.OLD': [
        { from: '0', to: '5000000', rate: '0' },
        { from: '6000000', to: null, rate: '0.10' },
      ],
    });
    const { reader, trace, issues } = testContext(bundle);
    const slabs = readSlabs(reader, 'OLD', issues);
    const surcharge = computeSurcharge({
      taxAfterRebate: parseMoney('100000'),
      totalIncome: parseMoney('7000000'),
      regime: 'OLD',
      slabs,
      reader,
      trace,
      issues,
    });
    expect(formatDecimal(surcharge)).toBe('0.00');
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_SLAB');
  });
});

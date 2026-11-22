import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney } from '../money';
import { computeSlabTax, readSlabs, taxForBands } from './slabs';
import { syntheticBundle, testContext } from './test-support';

describe('slab computation', () => {
  it('computes progressive tax at band boundaries', () => {
    const { reader, issues, trace } = testContext();
    const bands = readSlabs(reader, 'OLD', issues);
    expect(issues.hasBlockers()).toBe(false);
    expect(formatDecimal(taxForBands(parseMoney('250000'), bands))).toBe('0.00');
    expect(formatDecimal(taxForBands(parseMoney('500000'), bands))).toBe('12500.00');
    expect(formatDecimal(taxForBands(parseMoney('1012600'), bands))).toBe('116280.00');
    expect(trace).toBeDefined();
  });

  it('adds one trace line per band and a total', () => {
    const { reader, issues, trace } = testContext();
    const bands = readSlabs(reader, 'OLD', issues);
    const tax = computeSlabTax({
      totalIncome: parseMoney('1012600'),
      regime: 'OLD',
      bands,
      reader,
      trace,
    });
    expect(formatDecimal(tax)).toBe('116280.00');
    const lines = trace.build();
    expect(lines.filter((line) => line.lineCode.startsWith('TAX.SLAB.OLD.'))).toHaveLength(4);
    expect(lines.find((line) => line.lineCode === 'TAX.SLAB_TOTAL.OLD')?.amount).toBe('116280.00');
  });

  it('accepts an open-ended final band only in the last position', () => {
    const bundle = syntheticBundle({
      'TAX.SLABS.OLD': [
        { from: '0', to: null, rate: '0.10' },
        { from: '0', to: null, rate: '0.20' },
      ],
    });
    const { reader, issues } = testContext(bundle);
    expect(readSlabs(reader, 'OLD', issues)).toHaveLength(0);
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_SLAB');
  });

  it('rejects a gap between bands', () => {
    const bundle = syntheticBundle({
      'TAX.SLABS.OLD': [
        { from: '0', to: '250000', rate: '0' },
        { from: '300000', to: null, rate: '0.10' },
      ],
    });
    const { reader, issues } = testContext(bundle);
    expect(readSlabs(reader, 'OLD', issues)).toHaveLength(0);
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_SLAB');
  });

  it('rejects a rate above 100 percent and JSON numbers', () => {
    const bundle = syntheticBundle({
      'TAX.SLABS.OLD': [
        { from: '0', to: '250000', rate: '1.5' },
        { from: '250000', to: null, rate: '0.10' },
      ],
    });
    const { reader, issues } = testContext(bundle);
    expect(readSlabs(reader, 'OLD', issues)).toHaveLength(0);
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_SLAB');

    const second = testContext(
      syntheticBundle({
        'TAX.SLABS.NEW': [
          { from: '0', to: '300000', rate: 0.05 },
          { from: '300000', to: null, rate: 0.1 },
        ],
      }),
    );
    expect(readSlabs(second.reader, 'NEW', second.issues)).toHaveLength(0);
    expect(second.issues.list().map((issue) => issue.code)).toContain('INVALID_SLAB');
  });

  it('blocks when no slabs are released', () => {
    const { reader, issues } = testContext(syntheticBundle({ 'TAX.SLABS.OLD': [] }));
    expect(readSlabs(reader, 'OLD', issues)).toHaveLength(0);
    expect(issues.list().map((issue) => issue.code)).toContain('MISSING_SLABS');
  });
});

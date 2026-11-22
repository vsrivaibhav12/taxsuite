import { describe, expect, it } from 'vitest';
import { formatDecimal, parseMoney, roundDecimalToIncrement, type Decimal } from '../money';
import { isEffectiveOn } from '../routing';
import { IssueCollector } from './blockers';
import { RuleParameterReader } from './parameters';
import { computeSlabTax, readSlabs } from './slabs';
import { computeSurcharge } from './surcharge';
import { syntheticBundle, testContext } from './test-support';

/**
 * Boundary and property tests on SYNTHETIC engineering parameters only. They
 * prove arithmetic and boundary behaviour of the mechanism; no value here is a
 * statutory rate, limit or date, and nothing here is evidence for a release.
 */

/** Small deterministic generator so every run covers the same values. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomAmount(next: () => number): Decimal {
  // Whole paise up to 10 crore, built from integers so no float reaches the amount.
  const paise = Math.floor(next() * 10_000_000_000);
  return parseMoney(`${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`);
}

describe('rounding boundaries', () => {
  const increments = ['1', '10', '100'].map((value) => parseMoney(value));
  const next = lcg(20261123);
  const samples = Array.from({ length: 1500 }, () => randomAmount(next));

  it('HALF_UP lands on the increment, within half of it, and is idempotent', () => {
    for (const increment of increments) {
      for (const value of samples) {
        const rounded = roundDecimalToIncrement(value, increment, 'HALF_UP');
        expect(rounded.mod(increment).isZero()).toBe(true);
        expect(rounded.minus(value).abs().lte(increment.dividedBy(2))).toBe(true);
        expect(roundDecimalToIncrement(rounded, increment, 'HALF_UP').equals(rounded)).toBe(true);
      }
    }
  });

  it('DOWN, UP, FLOOR and CEIL bound the value in the documented direction', () => {
    for (const increment of increments) {
      for (const value of samples) {
        const down = roundDecimalToIncrement(value, increment, 'DOWN');
        const up = roundDecimalToIncrement(value, increment, 'UP');
        const floor = roundDecimalToIncrement(value, increment, 'FLOOR');
        const ceil = roundDecimalToIncrement(value, increment, 'CEIL');
        expect(down.lte(value)).toBe(true);
        expect(up.gte(value)).toBe(true);
        expect(floor.lte(value)).toBe(true);
        expect(ceil.gte(value)).toBe(true);
        expect(up.minus(down).lte(increment)).toBe(true);
        expect(ceil.minus(floor).lte(increment)).toBe(true);
      }
    }
  });

  it('treats the exact half and its neighbours as the mode says', () => {
    const ten = parseMoney('10');
    const at = (value: string, mode: Parameters<typeof roundDecimalToIncrement>[2]) =>
      formatDecimal(roundDecimalToIncrement(parseMoney(value), ten, mode));
    expect(at('4.99', 'HALF_UP')).toBe('0.00');
    expect(at('5.00', 'HALF_UP')).toBe('10.00');
    expect(at('5.01', 'HALF_UP')).toBe('10.00');
    expect(at('5.00', 'HALF_EVEN')).toBe('0.00');
    expect(at('15.00', 'HALF_EVEN')).toBe('20.00');
    expect(at('9.99', 'DOWN')).toBe('0.00');
    expect(at('0.01', 'UP')).toBe('10.00');
    expect(at('10.00', 'UP')).toBe('10.00');
    expect(at('0.00', 'CEIL')).toBe('0.00');
  });

  it('keeps exact paise for a value far beyond float precision', () => {
    const big = parseMoney('123456789012345.67');
    expect(formatDecimal(roundDecimalToIncrement(big, parseMoney('1'), 'DOWN'))).toBe(
      '123456789012345.00',
    );
  });
});

describe('surcharge and marginal-relief boundaries', () => {
  const OLD = 'OLD';

  function totalAt(income: string): Decimal {
    const { reader, trace, issues } = testContext();
    const slabs = readSlabs(reader, OLD, issues);
    const totalIncome = parseMoney(income);
    const tax = computeSlabTax({ totalIncome, regime: OLD, bands: slabs, reader, trace });
    const surcharge = computeSurcharge({
      taxAfterRebate: tax,
      totalIncome,
      regime: OLD,
      slabs,
      reader,
      trace,
      issues,
    });
    expect(issues.hasBlockers()).toBe(false);
    return tax.plus(surcharge);
  }

  it.each([['5000000'], ['10000000']])(
    'never lets tax plus surcharge exceed the threshold total plus the excess over %s',
    (threshold) => {
      const atThreshold = totalAt(threshold);
      for (const excess of ['0.01', '1', '100', '1000', '10000', '50000', '123456.78']) {
        const income = parseMoney(threshold).plus(excess).toFixed(2);
        const total = totalAt(income);
        expect(total.minus(atThreshold).lte(parseMoney(excess))).toBe(true);
        expect(total.gte(atThreshold)).toBe(true);
      }
    },
  );

  it('is monotonic across each threshold, one paisa either side included', () => {
    const points = [
      '4999999.99',
      '5000000.00',
      '5000000.01',
      '5000001.00',
      '5100000.00',
      '5500000.00',
      '9999999.99',
      '10000000.00',
      '10000000.01',
      '10100000.00',
      '12000000.00',
    ];
    const totals = points.map(totalAt);
    for (let index = 1; index < totals.length; index += 1) {
      const previous = totals[index - 1] as Decimal;
      const current = totals[index] as Decimal;
      expect(current.gte(previous)).toBe(true);
    }
  });

  it('charges no surcharge at or below the first threshold', () => {
    const { reader, trace, issues } = testContext();
    const slabs = readSlabs(reader, OLD, issues);
    for (const income of ['0', '1', '4999999.99', '5000000.00']) {
      const totalIncome = parseMoney(income);
      const tax = computeSlabTax({ totalIncome, regime: OLD, bands: slabs, reader, trace });
      const surcharge = computeSurcharge({
        taxAfterRebate: tax,
        totalIncome,
        regime: OLD,
        slabs,
        reader,
        trace,
        issues,
      });
      expect(surcharge.isZero()).toBe(true);
    }
  });
});

describe('rule effective-date boundaries', () => {
  it('includes both ends of a closed range and rejects the day on either side', () => {
    expect(isEffectiveOn('2025-03-31', '2025-04-01', '2026-03-31')).toBe(false);
    expect(isEffectiveOn('2025-04-01', '2025-04-01', '2026-03-31')).toBe(true);
    expect(isEffectiveOn('2026-03-31', '2025-04-01', '2026-03-31')).toBe(true);
    expect(isEffectiveOn('2026-04-01', '2025-04-01', '2026-03-31')).toBe(false);
  });

  it('treats a missing end as open and rejects dates before the start', () => {
    expect(isEffectiveOn('2099-12-31', '2025-04-01')).toBe(true);
    expect(isEffectiveOn('2025-03-31', '2025-04-01')).toBe(false);
  });

  it('handles leap-day boundaries exactly', () => {
    expect(isEffectiveOn('2024-02-29', '2024-02-29', '2024-02-29')).toBe(true);
    expect(isEffectiveOn('2024-03-01', '2024-02-29', '2024-02-29')).toBe(false);
  });

  function readCess(asOf: string, effectiveFrom: string, effectiveTo?: string) {
    const bundle = syntheticBundle();
    const source = bundle.parameterSources?.['CESS.RATE'];
    if (!source) throw new Error('synthetic CESS.RATE source missing');
    const adjusted = {
      ...bundle,
      parameterSources: {
        ...bundle.parameterSources,
        'CESS.RATE': { ...source, effectiveFrom, ...(effectiveTo ? { effectiveTo } : {}) },
      },
    };
    const issues = new IssueCollector();
    const reader = new RuleParameterReader(adjusted, asOf, issues);
    reader.decimal('CESS.RATE');
    return issues.list().map((issue) => issue.code);
  }

  it('lets a parameter apply on its first and last day of effect', () => {
    expect(readCess('2026-03-31', '2025-04-01', '2026-03-31')).toEqual([]);
    expect(readCess('2025-04-01', '2025-04-01', '2026-03-31')).toEqual([]);
  });

  it('blocks a parameter the day after it ends or the day before it starts', () => {
    expect(readCess('2026-03-31', '2025-04-01', '2026-03-30')).toContain('PARAMETER_NOT_EFFECTIVE');
    expect(readCess('2026-03-31', '2026-04-01')).toContain('PARAMETER_NOT_EFFECTIVE');
  });
});

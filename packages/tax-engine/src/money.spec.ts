import DecimalJs from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  addMoney,
  compareMoney,
  divideMoney,
  MoneyError,
  multiplyMoney,
  parseDecimal,
  roundMoney,
  roundToIncrement,
  subtractMoney,
  sumMoney,
} from './money';

describe('decimal money', () => {
  it('adds without binary floating-point artefacts', () => {
    expect(addMoney('0.10', '0.20')).toBe('0.30');
    expect(sumMoney(['0.10', '0.20', '0.30'])).toBe('0.60');
  });

  it('subtracts and multiplies at an explicit scale', () => {
    expect(subtractMoney('1000.00', '250.50')).toBe('749.50');
    expect(multiplyMoney('1234.56', '0.30')).toBe('370.37');
    expect(multiplyMoney('100.00', '1.005', { scale: 3 })).toBe('100.500');
  });

  it('divides only with an explicit rounding result', () => {
    expect(divideMoney('100.00', '3')).toBe('33.33');
    expect(divideMoney('100.00', '3', { scale: 4, rounding: 'DOWN' })).toBe('33.3333');
    expect(() => divideMoney('1', '0')).toThrowError(MoneyError);
  });

  it('rounds using the requested mode', () => {
    expect(roundMoney('2.5', { scale: 0, rounding: 'HALF_UP' })).toBe('3');
    expect(roundMoney('2.5', { scale: 0, rounding: 'HALF_EVEN' })).toBe('2');
    expect(roundMoney('2.4', { scale: 0, rounding: 'UP' })).toBe('3');
    expect(roundMoney('-2.5', { scale: 0, rounding: 'CEIL' })).toBe('-2');
  });

  it('rounds to a caller-supplied increment without embedding statute', () => {
    expect(roundToIncrement('1234.56', '10')).toBe('1230.00');
    expect(roundToIncrement('1235.00', '10')).toBe('1240.00');
    expect(roundToIncrement('1235.00', '10', 'DOWN')).toBe('1230.00');
  });

  it('compares values exactly', () => {
    expect(compareMoney('1.00', '1.000')).toBe(0);
    expect(compareMoney('0.10', '0.2')).toBe(-1);
  });

  it('rejects values that could change meaning silently', () => {
    for (const value of ['1e3', ' 1.00', '1,000.00', 'NaN', 'Infinity', '', '1.2.3', '+1']) {
      expect(() => parseDecimal(value)).toThrowError(MoneyError);
    }
    expect(() => parseDecimal('1'.repeat(41))).toThrowError(/significant digits/);
  });

  it('keeps tax precision isolated from the global Decimal configuration', () => {
    const originalPrecision = DecimalJs.precision;
    const originalRounding = DecimalJs.rounding;
    DecimalJs.set({ precision: 6, rounding: DecimalJs.ROUND_DOWN });
    try {
      // 40-digit clone precision, not the global 6.
      expect(divideMoney('1', '3', { scale: 12 })).toBe(`0.${'3'.repeat(12)}`);
      expect(multiplyMoney('1234.56789', '1')).toBe('1234.57');

      const otherConsumer = new DecimalJs('1').div('3');
      expect(otherConsumer.toFixed(6)).toBe('0.333333');

      // Tax calls must not mutate the global configuration.
      expect(DecimalJs.precision).toBe(6);
      expect(DecimalJs.rounding).toBe(DecimalJs.ROUND_DOWN);
    } finally {
      DecimalJs.set({ precision: originalPrecision, rounding: originalRounding });
    }
  });
});

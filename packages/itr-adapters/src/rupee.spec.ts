import { describe, expect, it } from 'vitest';
import {
  add,
  differs,
  netOfRelief,
  percentOf,
  roundRupee,
  settle,
  shareExceeds,
  subFloorZero,
  sumKeys,
} from './rupee';

describe('rupee arithmetic', () => {
  it('computes percentages exactly where floats drift', () => {
    expect(0.3 * 3).not.toBe(0.9);
    expect(percentOf(3, '30').toString()).toBe('0.9');
    expect(percentOf(1000003, '30').toString()).toBe('300000.9');
  });

  it('rounds half up to a whole rupee', () => {
    expect(roundRupee(percentOf(5, '50'))).toBe(3);
    expect(roundRupee(percentOf(1001, '50'))).toBe(501);
  });

  it('sums without float error and floors balances at zero', () => {
    expect(add(0.1, 0.2).toString()).toBe('0.3');
    expect(subFloorZero(10, 25).toString()).toBe('0');
    expect(netOfRelief(1000, 1500)).toBe(0);
    expect(netOfRelief(1000, undefined)).toBe(1000);
  });

  it('settles to a balance or a refund, never both', () => {
    expect(settle(500, 200)).toEqual({ balance: 300, refund: 0 });
    expect(settle(200, 500)).toEqual({ balance: 0, refund: 300 });
    expect(settle(200, 200)).toEqual({ balance: 0, refund: 0 });
  });

  it('applies tolerance on exact differences', () => {
    expect(differs(100, 100, 0)).toBe(false);
    expect(differs(100, 101, 0)).toBe(true);
    expect(differs(100, 101, 1)).toBe(false);
    expect(differs(300001, percentOf(1000003, '30'), 0)).toBe(true);
  });

  it('tests a share of a whole, false for a zero whole', () => {
    expect(shareExceeds(6, 100, '5')).toBe(true);
    expect(shareExceeds(5, 100, '5')).toBe(false);
    expect(shareExceeds(1, 0, '5')).toBe(false);
  });

  it('sums only numeric keys', () => {
    expect(sumKeys({ a: 1, b: 2, c: 'x' }, ['a', 'b', 'c', 'd']).toString()).toBe('3');
    expect(sumKeys(undefined, ['a']).toString()).toBe('0');
  });
});

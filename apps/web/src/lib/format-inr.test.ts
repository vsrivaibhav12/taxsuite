import { describe, expect, it } from 'vitest';
import { formatInr } from './format-inr';

describe('formatInr', () => {
  it('groups in the Indian system without using numbers', () => {
    expect(formatInr('1450000.00')).toBe('14,50,000.00');
    expect(formatInr('999')).toBe('999');
    expect(formatInr('1000')).toBe('1,000');
    expect(formatInr('123456789012345678901234567890')).toBe(
      '1,23,45,67,89,01,23,45,67,89,01,23,45,67,890',
    );
  });
  it('keeps the exact fraction and sign', () => {
    expect(formatInr('-157400.5', true)).toBe('-₹1,57,400.5');
  });
  it('shows a dash for anything that is not a decimal string', () => {
    expect(formatInr(undefined)).toBe('—');
    expect(formatInr(null)).toBe('—');
    expect(formatInr('abc')).toBe('—');
  });
});

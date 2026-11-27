import { describe, expect, it } from 'vitest';
import { formatCount, formatDateTime } from './format-date';

describe('formatDateTime', () => {
  it('renders an instant in the firm time zone with a fixed locale', () => {
    expect(formatDateTime('2026-11-27T00:00:00.000Z')).toBe('27 Nov 2026, 5:30 am');
  });

  it('shows a dash for missing or invalid values', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDateTime('not a date')).toBe('—');
  });
});

describe('formatCount', () => {
  it('groups whole numbers the Indian way', () => {
    expect(formatCount(1234567)).toBe('12,34,567');
  });
});

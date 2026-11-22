import { describe, expect, it } from 'vitest';
import { fieldLabel, revisionValue } from './revision-history';

describe('revision history display helpers', () => {
  it('uses plain labels for known fields and the raw name otherwise', () => {
    expect(fieldLabel('grossAmount')).toBe('Gross amount');
    expect(fieldLabel('evidenceStatus')).toBe('Evidence status');
    expect(fieldLabel('somethingNew')).toBe('somethingNew');
  });

  it('shows recorded values exactly and empties as a dash', () => {
    expect(revisionValue('1250000.00')).toBe('1250000.00');
    expect(revisionValue(null)).toBe('—');
    expect(revisionValue(undefined)).toBe('—');
    expect(revisionValue('')).toBe('—');
    expect(revisionValue({ employerName: 'A' })).toBe('{"employerName":"A"}');
    expect(revisionValue(0)).toBe('0');
  });
});

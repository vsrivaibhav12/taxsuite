import { describe, expect, it } from 'vitest';
import { overrideReasonError } from './preview';

describe('preview override reason', () => {
  it('rejects an empty or whitespace-only reason', () => {
    for (const reason of ['', '   ', '\n\t']) {
      expect(overrideReasonError(reason)).toMatch(/reason for previewing incomplete data/);
    }
  });

  it('rejects a reason shorter than the API contract', () => {
    expect(overrideReasonError('pending')).toMatch(/at least 10 characters/);
    expect(overrideReasonError('  pending  ')).toMatch(/at least 10 characters/);
  });

  it('accepts a trimmed reason of at least 10 characters', () => {
    expect(overrideReasonError('awaiting Form 26AS')).toBeNull();
    expect(overrideReasonError('  awaiting Form 26AS  ')).toBeNull();
  });

  it('rejects a reason longer than the API maximum', () => {
    expect(overrideReasonError('x'.repeat(1001))).toMatch(/1000 characters or fewer/);
    expect(overrideReasonError('x'.repeat(1000))).toBeNull();
  });
});

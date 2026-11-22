import { describe, expect, it } from 'vitest';
import {
  buildElectionPatch,
  buildElectionPayload,
  electionFormSchema,
  type ElectionFormValues,
} from './election-schemas';

const valid: ElectionFormValues = {
  selectedValue: 'NEW_REGIME',
  effectiveFrom: '2025-04-01',
  sourceReference: 'Synthetic regime declaration',
};

describe('election form', () => {
  it('accepts a declared value, an effective date and a reference', () => {
    expect(electionFormSchema.safeParse(valid).success).toBe(true);
  });

  it('accepts an empty effective date and reference', () => {
    expect(
      electionFormSchema.safeParse({
        selectedValue: 'OLD_REGIME',
        effectiveFrom: '',
        sourceReference: '',
      }).success,
    ).toBe(true);
  });

  it('rejects an empty value, a value over 100 characters and a malformed date', () => {
    expect(electionFormSchema.safeParse({ ...valid, selectedValue: '  ' }).success).toBe(false);
    expect(electionFormSchema.safeParse({ ...valid, selectedValue: 'X'.repeat(101) }).success).toBe(
      false,
    );
    expect(electionFormSchema.safeParse({ ...valid, effectiveFrom: '01-04-2025' }).success).toBe(
      false,
    );
    expect(
      electionFormSchema.safeParse({ ...valid, sourceReference: 'X'.repeat(301) }).success,
    ).toBe(false);
  });
});

describe('election payloads', () => {
  it('sends the election code only when creating', () => {
    const payload = buildElectionPayload('REGIME_PREFERENCE', valid);
    expect(payload).toEqual({
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'NEW_REGIME',
      effectiveFrom: '2025-04-01',
      sourceReference: 'Synthetic regime declaration',
    });
  });

  it('omits the election code and clears blank text on update', () => {
    const patch = buildElectionPatch({
      selectedValue: 'OLD_REGIME',
      effectiveFrom: '',
      sourceReference: '',
    });
    expect(patch).toEqual({
      selectedValue: 'OLD_REGIME',
      effectiveFrom: null,
      sourceReference: null,
    });
    expect(patch).not.toHaveProperty('electionCode');
  });
});

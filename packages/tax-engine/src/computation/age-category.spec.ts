import { describe, expect, it } from 'vitest';
import type { TaxCaseInput } from '@taxsuite/domain';
import { resolveAgeCategory } from './age-category';
import { syntheticInput } from './test-support';

function inputWithDob(dob: string, status: 'CONFIRMED' | 'PROPOSED' = 'CONFIRMED'): TaxCaseInput {
  return syntheticInput({
    facts: [
      {
        id: '00000000-0000-4000-8000-0000000000dob',
        caseId: '00000000-0000-4000-8000-0000000000c1',
        factCode: 'TAXPAYER.DOB',
        value: dob,
        status,
        provenance: {},
        version: 1,
      },
    ],
  });
}

describe('resolveAgeCategory', () => {
  it('returns GENERAL when no DOB is present', () => {
    const input = syntheticInput({ facts: [] });
    expect(resolveAgeCategory(input)).toBe('GENERAL');
  });

  it('classifies a 59-year-old as GENERAL', () => {
    const input = inputWithDob('1967-04-01');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('GENERAL');
  });

  it('classifies someone who turns 60 during the FY as SENIOR', () => {
    const input = inputWithDob('1965-10-15');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('SENIOR');
  });

  it('classifies someone who turns 60 the day after the FY end as GENERAL', () => {
    const input = inputWithDob('1966-04-01');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('GENERAL');
  });

  it('classifies a 79-year-old as SENIOR', () => {
    const input = inputWithDob('1947-04-01');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('SENIOR');
  });

  it('classifies an 80-year-old as SUPER_SENIOR', () => {
    const input = inputWithDob('1946-03-31');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('SUPER_SENIOR');
  });

  it('falls back to a PROPOSED DOB when no CONFIRMED fact exists', () => {
    const input = inputWithDob('1946-03-31', 'PROPOSED');
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('SUPER_SENIOR');
  });

  it('recognises PREFILL.DOB', () => {
    const input = syntheticInput({
      facts: [
        {
          id: '00000000-0000-4000-8000-0000000000dob2',
          caseId: '00000000-0000-4000-8000-0000000000c1',
          factCode: 'PREFILL.DOB',
          value: '1946-03-31',
          status: 'CONFIRMED',
          provenance: {},
          version: 1,
        },
      ],
    });
    expect(resolveAgeCategory(input, { asOf: '2026-03-31' })).toBe('SUPER_SENIOR');
  });
});

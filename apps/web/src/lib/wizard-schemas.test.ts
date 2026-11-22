import { describe, expect, it } from 'vitest';
import {
  clientFormSchema,
  incomeFormSchema,
  profileFormSchema,
  setupFormSchema,
} from './wizard-schemas';

const profile = {
  taxpayerCategory: 'Individual',
  residentialStatusDefault: 'Resident',
  citizenshipCountry: '',
  passportCountry: '',
  representativeAssessee: false,
};

describe('wizard form schemas', () => {
  it('requires a client display name and treats optional identifiers as optional', () => {
    expect(clientFormSchema.safeParse({ ...blankClient(), displayName: '   ' }).success).toBe(
      false,
    );
    expect(clientFormSchema.safeParse(blankClient()).success).toBe(true);
    expect(clientFormSchema.safeParse({ ...blankClient(), pan: 'abcde1234f' }).success).toBe(true);
    expect(clientFormSchema.safeParse({ ...blankClient(), pan: 'ABCDE1234' }).success).toBe(false);
  });

  it('validates optional contact details only when supplied', () => {
    expect(clientFormSchema.safeParse({ ...blankClient(), email: 'not-an-email' }).success).toBe(
      false,
    );
    expect(
      clientFormSchema.safeParse({ ...blankClient(), email: 'client@example.invalid' }).success,
    ).toBe(true);
  });

  it('keeps the two-letter country rule and the original messages', () => {
    const result = profileFormSchema.safeParse({ ...profile, citizenshipCountry: '1Z' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        'Use the two-letter ISO country code, for example IN.',
      );
    }
    expect(profileFormSchema.safeParse({ ...profile, citizenshipCountry: 'in' }).success).toBe(
      true,
    );
    expect(
      profileFormSchema.safeParse({ ...profile, taxpayerCategory: 'x'.repeat(61) }).success,
    ).toBe(false);
  });

  it('blocks self-review but permits unassigned participants', () => {
    const base = { purpose: 'ORIGINAL' as const, preparerId: 'p1', reviewerId: 'r1' };
    expect(setupFormSchema.safeParse(base).success).toBe(true);
    const self = setupFormSchema.safeParse({ ...base, reviewerId: 'p1' });
    expect(self.success).toBe(false);
    if (!self.success) {
      expect(self.error.issues[0]?.message).toMatch(/different person/);
    }
    expect(
      setupFormSchema.safeParse({ purpose: 'ORIGINAL', preparerId: '', reviewerId: '' }).success,
    ).toBe(true);
  });

  it('requires at least one income source category', () => {
    expect(incomeFormSchema.safeParse({ incomeSourceCategories: [] }).success).toBe(false);
    expect(
      incomeFormSchema.safeParse({ incomeSourceCategories: ['SALARY', 'OTHER'] }).success,
    ).toBe(true);
    expect(incomeFormSchema.safeParse({ incomeSourceCategories: ['NOT_A_HEAD'] }).success).toBe(
      false,
    );
  });
});

function blankClient() {
  return {
    clientKind: 'INDIVIDUAL' as const,
    displayName: 'Synthetic Client',
    legalName: '',
    pan: '',
    email: '',
    mobile: '',
  };
}

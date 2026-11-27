import { describe, expect, it } from 'vitest';
import { clientFormSchema, profileFormSchema } from './case-intake-schemas';

const profile = {
  taxpayerCategory: 'Individual',
  residentialStatusDefault: 'Resident',
  citizenshipCountry: '',
  passportCountry: '',
  representativeAssessee: false,
};

describe('case intake form schemas', () => {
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

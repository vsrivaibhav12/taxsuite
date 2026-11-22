import { describe, expect, it } from 'vitest';
import {
  MANUAL_ENTRY_REFERENCE,
  OTHER_SOURCE_CATEGORIES,
  OTHER_SOURCE_EXEMPT_AMOUNT,
  buildOtherSourcePayload,
  categoryForItem,
  formatPaise,
  otherSourceFormSchema,
  otherSourcePatchForChanges,
  sumGrossPaise,
  type OtherSourceFormValues,
} from './other-sources-schemas';

const form: OtherSourceFormValues = {
  category: 'SAVINGS_ACCOUNT_INTEREST',
  sourceName: 'Synthetic Bank',
  grossAmount: '12500.00',
  accountReference: 'XXXX1234',
  sourceDocumentId: '',
  sourceReference: 'Bank certificate',
  description: '',
};

describe('other sources form schema', () => {
  it('accepts decimal strings and the three agreed categories', () => {
    expect(otherSourceFormSchema.safeParse(form).success).toBe(true);
    for (const category of OTHER_SOURCE_CATEGORIES) {
      expect(otherSourceFormSchema.safeParse({ ...form, category: category.code }).success).toBe(
        true,
      );
    }
    expect(OTHER_SOURCE_CATEGORIES.map((category) => category.code)).toEqual([
      'SAVINGS_ACCOUNT_INTEREST',
      'FIXED_DEPOSIT_INTEREST',
      'DIVIDEND',
    ]);
  });

  it.each(['1,200.00', '12.345', '-5', '1e3', 'abc', ''])('rejects the amount %j', (amount) => {
    expect(otherSourceFormSchema.safeParse({ ...form, grossAmount: amount }).success).toBe(false);
  });

  it('rejects an unknown category, a blank source and a full account number', () => {
    expect(otherSourceFormSchema.safeParse({ ...form, category: 'RENT' }).success).toBe(false);
    expect(otherSourceFormSchema.safeParse({ ...form, sourceName: '  ' }).success).toBe(false);
    expect(
      otherSourceFormSchema.safeParse({ ...form, accountReference: '123456789012' }).success,
    ).toBe(false);
    expect(otherSourceFormSchema.safeParse({ ...form, accountReference: 'XXXX1234' }).success).toBe(
      true,
    );
  });
});

describe('other sources payload', () => {
  it('maps each category to the subhead the engine reads and never asserts an exemption', () => {
    const savings = buildOtherSourcePayload(form);
    expect(savings.headCode).toBe('OTHER_SOURCES');
    expect(savings.subheadCode).toBe('BANK_INTEREST');
    expect(savings.exemptAmount).toBe(OTHER_SOURCE_EXEMPT_AMOUNT);
    expect(savings.details).toEqual({
      sourceCategory: 'SAVINGS_ACCOUNT_INTEREST',
      accountReference: 'XXXX1234',
    });
    expect(
      buildOtherSourcePayload({ ...form, category: 'FIXED_DEPOSIT_INTEREST' }).subheadCode,
    ).toBe('FIXED_DEPOSIT_INTEREST');
    expect(buildOtherSourcePayload({ ...form, category: 'DIVIDEND' }).subheadCode).toBe('DIVIDEND');
  });

  it('records manual-entry provenance when no reference is given', () => {
    const payload = buildOtherSourcePayload({ ...form, sourceReference: '' });
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
    expect(payload.sourceDocumentId).toBeNull();
  });

  it('keeps fixed deposit interest out of the bank-interest subhead', () => {
    expect(
      buildOtherSourcePayload({ ...form, category: 'FIXED_DEPOSIT_INTEREST' }).subheadCode,
    ).not.toBe('BANK_INTEREST');
  });
});

describe('other sources autosave patch', () => {
  it('returns null when nothing changed', () => {
    expect(otherSourcePatchForChanges(form, { ...form })).toBeNull();
  });

  it('sends only the changed amount', () => {
    expect(otherSourcePatchForChanges(form, { ...form, grossAmount: '13000.00' })).toEqual({
      grossAmount: '13000.00',
    });
  });

  it('sends the subhead and complete details when the category changes', () => {
    expect(otherSourcePatchForChanges(form, { ...form, category: 'DIVIDEND' })).toEqual({
      subheadCode: 'DIVIDEND',
      details: { sourceCategory: 'DIVIDEND', accountReference: 'XXXX1234' },
    });
  });

  it('clears an emptied note and a removed document with explicit nulls', () => {
    const before = {
      ...form,
      description: 'note',
      sourceDocumentId: '11111111-1111-4111-8111-111111111111',
    };
    expect(
      otherSourcePatchForChanges(before, { ...before, description: '', sourceDocumentId: '' }),
    ).toEqual({ description: null, sourceDocumentId: null });
  });
});

describe('category resolution and totals', () => {
  it('resolves a category from details, then from the subhead, else null', () => {
    expect(categoryForItem({ details: { sourceCategory: 'DIVIDEND' } })).toBe('DIVIDEND');
    expect(categoryForItem({ subheadCode: 'BANK_INTEREST', details: {} })).toBe(
      'SAVINGS_ACCOUNT_INTEREST',
    );
    expect(categoryForItem({ subheadCode: 'RENT', details: {} })).toBeNull();
  });

  it('sums decimal strings exactly without floating point', () => {
    const total = sumGrossPaise([
      { grossAmount: '0.10' },
      { grossAmount: '0.20' },
      { grossAmount: '1234567890123.45' },
    ]);
    expect(formatPaise(total)).toBe('1234567890123.75');
    expect(formatPaise(0n)).toBe('0.00');
  });
});

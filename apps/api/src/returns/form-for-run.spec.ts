import { describe, expect, it } from 'vitest';
import { formForRun } from './return-drafts.service.js';

describe('formForRun', () => {
  const base = { incomeByHead: {} as Record<string, string | undefined> };

  it('chooses ITR-3 for business income on regular books and ITR-4 for presumptive income', () => {
    const withBusiness = { ...base, incomeByHead: { BUSINESS_PROFESSION: '100000.00' } };
    expect(formForRun({ ...withBusiness, selectedRegimeDetail: { businessBooks: {} } })).toBe(
      'ITR-3',
    );
    expect(formForRun(withBusiness)).toBe('ITR-4');
  });

  it('keeps ITR-1 for plain salary and ITR-2 above Rs 50 lakh', () => {
    expect(formForRun(base)).toBe('ITR-1');
    expect(formForRun({ ...base, totalIncome: '6000000.00' })).toBe('ITR-2');
  });
});

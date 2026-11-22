import { describe, expect, it } from 'vitest';
import {
  buildIncomeItemPatch,
  buildIncomeItemPayload,
  incomeItemFormSchema,
  type IncomeItemFormValues,
} from './income-schemas';

const salary: IncomeItemFormValues = {
  sourceName: 'Employer A',
  grossAmount: '1200000.00',
  exemptAmount: '0.00',
  employerName: 'Employer A Pvt Ltd',
  professionalTax: '2400.00',
  description: '',
  sourceReference: 'Form 16, FY 2025-26',
};

describe('income item form schema', () => {
  it('accepts decimal strings with up to two places', () => {
    expect(incomeItemFormSchema.safeParse(salary).success).toBe(true);
    expect(
      incomeItemFormSchema.safeParse({ ...salary, grossAmount: '1200000', exemptAmount: '0.5' })
        .success,
    ).toBe(true);
  });

  it('rejects separators, more than two decimals and an empty amount', () => {
    for (const grossAmount of ['1,200,000.00', '1200000.123', '', '  ']) {
      expect(incomeItemFormSchema.safeParse({ ...salary, grossAmount }).success).toBe(false);
    }
  });

  it('requires a source name and treats professional tax as optional', () => {
    expect(incomeItemFormSchema.safeParse({ ...salary, sourceName: '   ' }).success).toBe(false);
    expect(incomeItemFormSchema.safeParse({ ...salary, professionalTax: '' }).success).toBe(true);
    expect(incomeItemFormSchema.safeParse({ ...salary, professionalTax: 'flat' }).success).toBe(
      false,
    );
  });
});

describe('income item payloads', () => {
  it('keeps amounts as entered and stores provenance as recorded or null', () => {
    const payload = buildIncomeItemPayload(salary, 'SALARY');
    expect(payload.headCode).toBe('SALARY');
    expect(payload.grossAmount).toBe('1200000.00');
    expect(payload.exemptAmount).toBe('0.00');
    expect(payload.sourceReference).toBe('Form 16, FY 2025-26');
    expect(payload.details).toEqual({
      employerName: 'Employer A Pvt Ltd',
      professionalTax: '2400.00',
    });
    expect('description' in payload).toBe(false);
  });

  it('records a blank source reference as null rather than an empty string', () => {
    const payload = buildIncomeItemPayload({ ...salary, sourceReference: '' }, 'SALARY');
    expect(payload.sourceReference).toBeNull();
  });

  it('never sends employer fields for a non-salary head', () => {
    const payload = buildIncomeItemPayload(
      { ...salary, employerName: 'Ignored', professionalTax: '100.00' },
      'OTHER_SOURCES',
    );
    expect(payload.headCode).toBe('OTHER_SOURCES');
    expect(payload.details).toEqual({});
  });

  it('omits the head from an update and always sends a clearable note', () => {
    const patch = buildIncomeItemPatch(salary, 'SALARY');
    expect('headCode' in patch).toBe(false);
    expect(patch.description).toBeNull();
    expect(patch.details).toEqual({
      employerName: 'Employer A Pvt Ltd',
      professionalTax: '2400.00',
    });

    const withNote = buildIncomeItemPatch({ ...salary, description: 'Second employer' }, 'SALARY');
    expect(withNote.description).toBe('Second employer');
  });

  it('sends empty details on update so a cleared employer is removed', () => {
    const patch = buildIncomeItemPatch(
      { ...salary, employerName: '', professionalTax: '' },
      'SALARY',
    );
    expect(patch.details).toEqual({});
  });
});

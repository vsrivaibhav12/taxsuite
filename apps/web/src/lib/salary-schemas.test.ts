import { describe, expect, it } from 'vitest';
import {
  MANUAL_ENTRY_REFERENCE,
  SALARY_EXEMPT_AMOUNT,
  buildSalaryPatch,
  buildSalaryPayload,
  salaryItemFormSchema,
  salaryProvenance,
  type SalaryItemFormValues,
} from './salary-schemas';

const form: SalaryItemFormValues = {
  employerName: 'Synthetic Employer Pvt Ltd',
  grossAmount: '1200000.00',
  professionalTax: '2400.00',
  sourceDocumentId: '',
  sourceReference: 'Form 16 Part B',
  description: '',
};

describe('salary item form schema', () => {
  it('accepts decimal strings with up to two places', () => {
    expect(salaryItemFormSchema.safeParse(form).success).toBe(true);
    expect(
      salaryItemFormSchema.safeParse({ ...form, grossAmount: '1200000', professionalTax: '2400.5' })
        .success,
    ).toBe(true);
  });

  it('rejects separator formatting, extra decimals and an empty gross salary', () => {
    for (const grossAmount of ['1,200,000.00', '1200000.123', '', '  ']) {
      expect(salaryItemFormSchema.safeParse({ ...form, grossAmount }).success).toBe(false);
    }
  });

  it('requires an employer and treats professional tax as optional', () => {
    expect(salaryItemFormSchema.safeParse({ ...form, employerName: '  ' }).success).toBe(false);
    expect(salaryItemFormSchema.safeParse({ ...form, professionalTax: '' }).success).toBe(true);
    expect(salaryItemFormSchema.safeParse({ ...form, professionalTax: 'flat' }).success).toBe(
      false,
    );
  });

  it('accepts an empty document choice but rejects a malformed identifier', () => {
    expect(salaryItemFormSchema.safeParse({ ...form, sourceDocumentId: '' }).success).toBe(true);
    expect(
      salaryItemFormSchema.safeParse({
        ...form,
        sourceDocumentId: '00000000-0000-4000-8000-0000000000aa',
      }).success,
    ).toBe(true);
    expect(
      salaryItemFormSchema.safeParse({ ...form, sourceDocumentId: 'form16.pdf' }).success,
    ).toBe(false);
  });
});

describe('salary item payloads', () => {
  it('maps the employer to the source name and fixed zero exemption', () => {
    const payload = buildSalaryPayload(form);
    expect(payload).toMatchObject({
      headCode: 'SALARY',
      sourceName: 'Synthetic Employer Pvt Ltd',
      grossAmount: '1200000.00',
      exemptAmount: SALARY_EXEMPT_AMOUNT,
      sourceDocumentId: null,
      sourceReference: 'Form 16 Part B',
      details: {
        employerName: 'Synthetic Employer Pvt Ltd',
        professionalTax: '2400.00',
      },
    });
    expect('description' in payload).toBe(false);
  });

  it('records manual entry when the source reference is cleared', () => {
    const payload = buildSalaryPayload({ ...form, sourceReference: '' });
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
  });

  it('links the chosen document and omits unset professional tax from details', () => {
    const payload = buildSalaryPayload({
      ...form,
      professionalTax: '',
      sourceDocumentId: '00000000-0000-4000-8000-0000000000aa',
      description: 'Includes perquisite valued by the employer',
    });
    expect(payload.sourceDocumentId).toBe('00000000-0000-4000-8000-0000000000aa');
    expect(payload.description).toBe('Includes perquisite valued by the employer');
    expect(payload.details).toEqual({ employerName: 'Synthetic Employer Pvt Ltd' });
  });

  it('omits the head from an update and always sends a clearable note', () => {
    const patch = buildSalaryPatch(form);
    expect('headCode' in patch).toBe(false);
    expect(patch.description).toBeNull();
    expect(patch.exemptAmount).toBe(SALARY_EXEMPT_AMOUNT);
    expect(patch.details).toEqual({
      employerName: 'Synthetic Employer Pvt Ltd',
      professionalTax: '2400.00',
    });
  });

  it('reports provenance as the document, the reference, or manual entry', () => {
    expect(
      salaryProvenance({
        sourceDocumentId: '00000000-0000-4000-8000-0000000000aa',
        sourceReference: 'Form 16 Part B',
      }),
    ).toBe('Form 16 Part B');
    expect(salaryProvenance({ sourceDocumentId: null, sourceReference: null })).toBe(
      MANUAL_ENTRY_REFERENCE,
    );
  });
});

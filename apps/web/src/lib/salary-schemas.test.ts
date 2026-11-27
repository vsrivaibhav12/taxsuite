import { describe, expect, it } from 'vitest';
import {
  EXEMPTION_COMPUTATION,
  EXEMPTION_TREATMENT,
  exemptionClaimTotalPaise,
  exemptionClaimsFromDetails,
  MANUAL_ENTRY_REFERENCE,
  SALARY_EXEMPT_AMOUNT,
  buildSalaryPayload,
  salaryItemFormSchema,
  salaryPatchForChanges,
  salaryProvenance,
  type SalaryItemFormValues,
} from './salary-schemas';

const form: SalaryItemFormValues = {
  employerName: 'Synthetic Employer Pvt Ltd',
  grossAmount: '1200000.00',
  professionalTax: '2400.00',
  employerTan: '',
  employerAddress: '',
  employerCity: '',
  employerStateCode: '',
  employerPinCode: '',
  sourceDocumentId: '',
  sourceReference: 'Form 16 Part B',
  description: '',
  exemptionClaims: [],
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

describe('autosave patches', () => {
  it('returns nothing when no field changed', () => {
    expect(salaryPatchForChanges(form, { ...form })).toBeNull();
  });

  it('sends only the amount that changed', () => {
    expect(salaryPatchForChanges(form, { ...form, grossAmount: '1300000.00' })).toEqual({
      grossAmount: '1300000.00',
    });
  });

  it('resends the complete details object when the employer or tax changes', () => {
    expect(salaryPatchForChanges(form, { ...form, employerName: 'Employer B' })).toEqual({
      sourceName: 'Employer B',
      details: { employerName: 'Employer B', professionalTax: '2400.00' },
    });
    expect(salaryPatchForChanges(form, { ...form, professionalTax: '' })).toEqual({
      sourceName: 'Synthetic Employer Pvt Ltd',
      details: { employerName: 'Synthetic Employer Pvt Ltd' },
    });
  });

  it('clears the note and document with null instead of an empty string', () => {
    expect(
      salaryPatchForChanges(
        { ...form, description: 'Second employer' },
        { ...form, description: '' },
      ),
    ).toEqual({ description: null });
    expect(
      salaryPatchForChanges(
        { ...form, sourceDocumentId: '00000000-0000-4000-8000-0000000000aa' },
        { ...form, sourceDocumentId: '' },
      ),
    ).toEqual({ sourceDocumentId: null });
  });

  it('falls back to the manual-entry reference when the reference is cleared', () => {
    expect(salaryPatchForChanges(form, { ...form, sourceReference: '' })).toEqual({
      sourceReference: MANUAL_ENTRY_REFERENCE,
    });
  });
});

describe('record-only exemption claims', () => {
  const claim = {
    label: 'As stated on the document',
    claimedAmount: '120000.00',
    sourceReference: '',
  };

  it('stores a claim with provenance and the RECORD_ONLY / NOT_COMPUTED markers', () => {
    const payload = buildSalaryPayload({ ...form, exemptionClaims: [claim] });
    expect(payload.exemptAmount).toBe(SALARY_EXEMPT_AMOUNT);
    expect(payload.details['exemptionClaims']).toEqual([
      {
        label: 'As stated on the document',
        claimedAmount: '120000.00',
        sourceReference: MANUAL_ENTRY_REFERENCE,
        treatment: EXEMPTION_TREATMENT,
        computation: EXEMPTION_COMPUTATION,
      },
    ]);
  });

  it('omits the structure when no claim is recorded', () => {
    expect(buildSalaryPayload(form).details).not.toHaveProperty('exemptionClaims');
  });

  it('validates the claim amount as a decimal string', () => {
    for (const claimedAmount of ['1,000', '12.345', '-5', '']) {
      expect(
        salaryItemFormSchema.safeParse({ ...form, exemptionClaims: [{ ...claim, claimedAmount }] })
          .success,
      ).toBe(false);
    }
    expect(salaryItemFormSchema.safeParse({ ...form, exemptionClaims: [claim] }).success).toBe(
      true,
    );
  });

  it('autosaves a changed claim by resending the complete details object', () => {
    const patch = salaryPatchForChanges(form, { ...form, exemptionClaims: [claim] });
    expect(patch?.details?.['exemptionClaims']).toHaveLength(1);
    expect(patch?.details?.['employerName']).toBe(form.employerName);
    expect(
      salaryPatchForChanges(
        { ...form, exemptionClaims: [claim] },
        { ...form, exemptionClaims: [claim] },
      ),
    ).toBeNull();
  });

  it('reads stored claims back, drops malformed entries and totals in paise', () => {
    const stored = [
      {
        label: 'A',
        claimedAmount: '100.10',
        treatment: 'RECORD_ONLY',
        computation: 'NOT_COMPUTED',
      },
      { label: 'B', claimedAmount: '0.20' },
      { claimedAmount: '5.00' },
      'junk',
    ];
    expect(exemptionClaimsFromDetails(stored)).toHaveLength(2);
    expect(exemptionClaimTotalPaise(stored)).toBe(10030n);
    expect(exemptionClaimsFromDetails(undefined)).toEqual([]);
  });
});

describe('employer details for the return', () => {
  it('sends the TAN and a nested address only when filled in', () => {
    const payload = buildSalaryPayload({
      ...form,
      employerTan: 'BLRA12345B',
      employerAddress: '1 MG Road',
      employerCity: 'Bengaluru',
      employerStateCode: '15',
      employerPinCode: '560001',
    });
    expect(payload.details).toMatchObject({
      employerTan: 'BLRA12345B',
      employerAddress: {
        addrDetail: '1 MG Road',
        cityOrTownOrDistrict: 'Bengaluru',
        stateCode: '15',
        pinCode: '560001',
      },
    });
  });

  it('rejects a malformed TAN', () => {
    expect(salaryItemFormSchema.safeParse({ ...form, employerTan: 'ABC' }).success).toBe(false);
  });
});

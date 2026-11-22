import { describe, expect, it } from 'vitest';
import {
  buildCreditPatch,
  buildCreditPayload,
  buildDeductionPatch,
  buildDeductionPayload,
  creditFormSchema,
  deductionFormSchema,
  type CreditFormValues,
  type DeductionFormValues,
} from './claim-schemas';

const deduction: DeductionFormValues = {
  provisionCode: 'SEC_80C',
  claimedAmount: '150000.00',
  evidenceStatus: 'SUPPORTED',
  sourceReference: 'LIC premium receipts, FY 2025-26',
};

const credit: CreditFormValues = {
  creditType: 'TDS',
  amountClaimed: '50000.00',
  deductorOrBank: 'Employer A Pvt Ltd',
  challanOrReference: 'Form 16 Part A',
  paymentDate: '',
  sourceReference: 'Form 16 Part A',
};

describe('deduction claim form schema', () => {
  it('accepts a provision code and decimal amounts', () => {
    expect(deductionFormSchema.safeParse(deduction).success).toBe(true);
    expect(
      deductionFormSchema.safeParse({
        ...deduction,
        provisionCode: 'SEC_80D',
        claimedAmount: '25000',
      }).success,
    ).toBe(true);
  });

  it('rejects amount separators, extra decimals and an empty amount', () => {
    for (const claimedAmount of ['1,50,000.00', '150000.123', '', '  ']) {
      expect(deductionFormSchema.safeParse({ ...deduction, claimedAmount }).success).toBe(false);
    }
  });

  it('rejects a provision code that the API would refuse', () => {
    for (const provisionCode of ['', '80C', 'SEC 80C', 'SEC_80C;DROP', 'C'.repeat(65)]) {
      expect(deductionFormSchema.safeParse({ ...deduction, provisionCode }).success).toBe(false);
    }
  });

  it('only accepts a known evidence status', () => {
    expect(
      deductionFormSchema.safeParse({ ...deduction, evidenceStatus: 'VERIFIED' }).success,
    ).toBe(false);
  });
});

describe('tax credit form schema', () => {
  it('accepts a known credit type and an optional ISO date', () => {
    expect(creditFormSchema.safeParse(credit).success).toBe(true);
    expect(creditFormSchema.safeParse({ ...credit, paymentDate: '2026-03-31' }).success).toBe(true);
  });

  it('rejects an unknown credit type and a non-ISO date', () => {
    expect(creditFormSchema.safeParse({ ...credit, creditType: 'GST' }).success).toBe(false);
    for (const paymentDate of ['31/03/2026', '2026-3-1', '2026-03-31T00:00:00Z']) {
      expect(creditFormSchema.safeParse({ ...credit, paymentDate }).success).toBe(false);
    }
  });
});

describe('claim payloads', () => {
  it('records the provision and never an eligible or approved amount', () => {
    const payload = buildDeductionPayload(deduction);
    expect(payload).toEqual({
      provisionCode: 'SEC_80C',
      claimedAmount: '150000.00',
      evidenceStatus: 'SUPPORTED',
      sourceReference: 'LIC premium receipts, FY 2025-26',
    });
    expect('eligibleAmount' in payload).toBe(false);
    expect('approvedAmount' in payload).toBe(false);
  });

  it('omits the provision code from a deduction update', () => {
    const patch = buildDeductionPatch(deduction);
    expect('provisionCode' in patch).toBe(false);
    expect(patch.claimedAmount).toBe('150000.00');
  });

  it('records a credit claim without a matched amount and omits the type on update', () => {
    const payload = buildCreditPayload(credit);
    expect(payload).toEqual({
      creditType: 'TDS',
      amountClaimed: '50000.00',
      deductorOrBank: 'Employer A Pvt Ltd',
      challanOrReference: 'Form 16 Part A',
      paymentDate: null,
      sourceReference: 'Form 16 Part A',
    });
    expect('amountMatched' in payload).toBe(false);

    const patch = buildCreditPatch(credit);
    expect('creditType' in patch).toBe(false);
    expect(patch.amountClaimed).toBe('50000.00');
  });

  it('sends blank optional text as null so it can be cleared', () => {
    const payload = buildCreditPayload({
      ...credit,
      deductorOrBank: '',
      challanOrReference: '',
      sourceReference: '',
    });
    expect(payload.deductorOrBank).toBeNull();
    expect(payload.challanOrReference).toBeNull();
    expect(payload.sourceReference).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  CREDIT_KINDS,
  MANUAL_ENTRY_REFERENCE,
  buildCreditSchedulePayload,
  creditSchedulePatchForChanges,
  creditScheduleSchema,
  formatPaise,
  isCalendarDate,
  sumPaise,
  type CreditScheduleValues,
} from './credit-schedule-schemas';

const form: CreditScheduleValues = {
  creditType: 'TDS',
  amountClaimed: '50000.00',
  deductorOrBank: 'Synthetic Deductor Pvt Ltd',
  challanOrReference: 'Synthetic Form 16A',
  paymentDate: '2025-12-15',
  sourceDocumentId: '',
  sourceReference: '',
};

describe('credit schedule schema', () => {
  it('offers exactly TDS, TCS, advance tax and self-assessment tax', () => {
    expect(CREDIT_KINDS.map((kind) => kind.code)).toEqual([
      'TDS',
      'TCS',
      'ADVANCE_TAX',
      'SELF_ASSESSMENT_TAX',
    ]);
    for (const kind of CREDIT_KINDS) {
      expect(creditScheduleSchema.safeParse({ ...form, creditType: kind.code }).success).toBe(true);
    }
  });

  it('refuses kinds outside the four', () => {
    for (const creditType of ['FOREIGN_TAX_CREDIT', 'OTHER', 'tds', '']) {
      expect(creditScheduleSchema.safeParse({ ...form, creditType }).success).toBe(false);
    }
  });

  it.each(['1,000', '10.123', '-1', 'abc', ''])('rejects the amount %j', (amount) => {
    expect(creditScheduleSchema.safeParse({ ...form, amountClaimed: amount }).success).toBe(false);
  });

  it('accepts only real calendar dates or an empty date', () => {
    expect(isCalendarDate('2025-12-15')).toBe(true);
    for (const date of ['2025-02-30', '2025-13-01', '15/12/2025', '2025-1-5']) {
      expect(creditScheduleSchema.safeParse({ ...form, paymentDate: date }).success).toBe(false);
    }
    expect(creditScheduleSchema.safeParse({ ...form, paymentDate: '' }).success).toBe(true);
  });
});

describe('credit schedule payload', () => {
  it('keeps payer, reference and date and defaults provenance to manual entry', () => {
    const payload = buildCreditSchedulePayload(form);
    expect(payload).toMatchObject({
      creditType: 'TDS',
      amountClaimed: '50000.00',
      deductorOrBank: 'Synthetic Deductor Pvt Ltd',
      challanOrReference: 'Synthetic Form 16A',
      paymentDate: '2025-12-15',
      sourceDocumentId: null,
      sourceReference: MANUAL_ENTRY_REFERENCE,
    });
  });

  it('never carries a matched amount, so a later reconciliation changes no field here', () => {
    const payload = buildCreditSchedulePayload(form);
    expect(payload).not.toHaveProperty('amountMatched');
    expect(payload).not.toHaveProperty('identifierFingerprint');
  });

  it('sends nulls for emptied optional fields', () => {
    const payload = buildCreditSchedulePayload({
      ...form,
      deductorOrBank: '',
      challanOrReference: '',
      paymentDate: '',
    });
    expect(payload.deductorOrBank).toBeNull();
    expect(payload.challanOrReference).toBeNull();
    expect(payload.paymentDate).toBeNull();
  });
});

describe('credit schedule autosave patch', () => {
  it('returns null when nothing changed and sends only changed fields otherwise', () => {
    expect(creditSchedulePatchForChanges(form, { ...form })).toBeNull();
    expect(creditSchedulePatchForChanges(form, { ...form, amountClaimed: '60000.00' })).toEqual({
      amountClaimed: '60000.00',
    });
  });

  it('clears an emptied date with an explicit null and never resends the type', () => {
    const patch = creditSchedulePatchForChanges(form, {
      ...form,
      creditType: 'TCS',
      paymentDate: '',
    });
    expect(patch).toEqual({ paymentDate: null });
  });
});

describe('credit totals', () => {
  it('sums decimal strings exactly', () => {
    expect(formatPaise(sumPaise(['0.10', '0.20', '99999999.99']))).toBe('100000000.29');
    expect(formatPaise(sumPaise([]))).toBe('0.00');
  });
});

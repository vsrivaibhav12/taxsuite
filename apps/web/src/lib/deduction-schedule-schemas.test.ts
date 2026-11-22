import { describe, expect, it } from 'vitest';
import {
  MANUAL_ENTRY_REFERENCE,
  buildDeductionSchedulePayload,
  deductionSchedulePatchForChanges,
  deductionScheduleSchema,
  isCatalogueCode,
  provisionLabel,
  type DeductionScheduleValues,
} from './deduction-schedule-schemas';

const form: DeductionScheduleValues = {
  provisionCode: 'SEC_80C',
  claimedAmount: '150000.00',
  evidenceStatus: 'NOT_REVIEWED',
  sourceDocumentId: '',
  sourceReference: '',
};

describe('deduction schedule schema', () => {
  it('accepts a catalogue provision and a decimal amount', () => {
    expect(deductionScheduleSchema.safeParse(form).success).toBe(true);
  });

  it.each(['80C', 'sec_80c', 'SECTION_80C', '', 'FREE_TEXT'])(
    'rejects the provision %j outside the catalogue',
    (code) => {
      expect(deductionScheduleSchema.safeParse({ ...form, provisionCode: code }).success).toBe(
        false,
      );
    },
  );

  it.each(['1,000', '10.123', '-1', 'abc', ''])('rejects the amount %j', (amount) => {
    expect(deductionScheduleSchema.safeParse({ ...form, claimedAmount: amount }).success).toBe(
      false,
    );
  });

  it('rejects an unknown evidence status', () => {
    expect(deductionScheduleSchema.safeParse({ ...form, evidenceStatus: 'APPROVED' }).success).toBe(
      false,
    );
  });
});

describe('deduction schedule payload', () => {
  it('shows the friendly label while storing the internal identifier', () => {
    expect(provisionLabel('SEC_80CCD_1B')).toBe('80CCD(1B)');
    expect(provisionLabel('LEGACY_CODE')).toBe('LEGACY_CODE');
    expect(isCatalogueCode('SEC_80C')).toBe(true);
    expect(isCatalogueCode('80C')).toBe(false);
    expect(buildDeductionSchedulePayload(form).provisionCode).toBe('SEC_80C');
  });

  it('never carries an eligible or approved amount and defaults provenance to manual entry', () => {
    const payload = buildDeductionSchedulePayload(form);
    expect(payload).not.toHaveProperty('approvedAmount');
    expect(payload).not.toHaveProperty('eligibleAmount');
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
    expect(payload.sourceDocumentId).toBeNull();
  });

  it('autosaves only changed fields and never resends the provision', () => {
    expect(deductionSchedulePatchForChanges(form, { ...form })).toBeNull();
    expect(deductionSchedulePatchForChanges(form, { ...form, claimedAmount: '120000.00' })).toEqual(
      { claimedAmount: '120000.00' },
    );
    expect(
      deductionSchedulePatchForChanges(form, {
        ...form,
        provisionCode: 'SEC_80D',
        evidenceStatus: 'SUPPORTED',
      }),
    ).toEqual({ evidenceStatus: 'SUPPORTED' });
  });
});

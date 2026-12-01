import { describe, expect, it } from 'vitest';
import {
  MANUAL_ENTRY_REFERENCE,
  buildDeductionSchedulePayload,
  cleanDetails,
  detailsProblem,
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

describe('deduction details', () => {
  it('keeps only the fields a provision defines and drops empty ones', () => {
    expect(
      cleanDetails('SEC_80D', {
        selfFamilyPremium: ' 20000.00 ',
        parentsPremium: '',
        parentsSenior: true,
        selfFamilySenior: false,
        notAField: 'x',
      }),
    ).toEqual({ selfFamilyPremium: '20000.00', parentsSenior: true });
    expect(cleanDetails('SEC_80C', { selfFamilyPremium: '1.00' })).toEqual({});
    expect(cleanDetails('SEC_80E', { loanPeriodYears: '3' })).toEqual({ loanPeriodYears: 3 });
  });

  it('rejects a detail amount that is not exact paise', () => {
    expect(detailsProblem('SEC_80CCD_2', { basicAndDaAmount: '12.345' })).toMatchObject({
      key: 'basicAndDaAmount',
    });
    expect(detailsProblem('SEC_80CCD_2', { basicAndDaAmount: '600000.00' })).toBeNull();
    expect(
      deductionScheduleSchema.safeParse({
        ...form,
        provisionCode: 'SEC_80G',
        details: { cashAmount: 'abc' },
      }).success,
    ).toBe(false);
  });

  it('sends details with a new claim and only when they changed', () => {
    const withDetails = {
      ...form,
      provisionCode: 'SEC_80D' as const,
      details: { parentsPremium: '25000.00' },
    };
    expect(buildDeductionSchedulePayload(withDetails).details).toEqual({
      parentsPremium: '25000.00',
    });
    expect(deductionSchedulePatchForChanges(withDetails, withDetails)).toBeNull();
    expect(
      deductionSchedulePatchForChanges(withDetails, {
        ...withDetails,
        details: { parentsPremium: '30000.00' },
      }),
    ).toEqual({ details: { parentsPremium: '30000.00' } });
  });
});

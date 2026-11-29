import { describe, expect, it } from 'vitest';
import {
  LOSS_HEAD_OPTIONS,
  LOSS_TYPE_OPTIONS,
  MANUAL_ENTRY_REFERENCE,
  ROLL_FORWARD_STATUSES,
  SECTION_139_1_STATUSES,
  ZERO_AMOUNT,
  buildLossBalancePayload,
  formatPaise,
  lossBalanceFormSchema,
  lossBalancePatchForChanges,
  sumAmountPaise,
  type LossBalanceFormValues,
} from './loss-balances-schemas';

const baseForm: LossBalanceFormValues = {
  lossHeadCode: 'CAPITAL_GAINS_STCL',
  lossTypeCode: 'BROUGHT_FORWARD',
  originPeriodCode: 'AY_2024_25',
  section139_1Status: 'FILED_WITHIN_DUE_DATE',
  openingAmount: '85000.50',
  carryForwardExpiryDate: '2032-03-31',
  verifiedStatus: 'VERIFIED',
  rollForwardStatus: 'CONFIRMED_FROM_PRIOR_ITR',
  priorReturnFilingDate: '',
  priorReturnAckNumber: '987654321012345',
  sourceReference: 'ITR-2 AY 2024-25 Schedule CFL',
  note: 'Verified against filed acknowledgement',
};

describe('loss balance form schema', () => {
  it('accepts all supported loss heads, types, 139(1) statuses, and roll-forward statuses', () => {
    for (const head of LOSS_HEAD_OPTIONS) {
      expect(
        lossBalanceFormSchema.safeParse({ ...baseForm, lossHeadCode: head.code }).success,
      ).toBe(true);
    }
    for (const lossType of LOSS_TYPE_OPTIONS) {
      expect(
        lossBalanceFormSchema.safeParse({ ...baseForm, lossTypeCode: lossType.code }).success,
      ).toBe(true);
    }
    for (const status of SECTION_139_1_STATUSES) {
      expect(
        lossBalanceFormSchema.safeParse({ ...baseForm, section139_1Status: status.code }).success,
      ).toBe(true);
    }
    for (const rf of ROLL_FORWARD_STATUSES) {
      expect(
        lossBalanceFormSchema.safeParse({ ...baseForm, rollForwardStatus: rf.code }).success,
      ).toBe(true);
    }
  });

  it('rejects invalid originPeriodCode, calendar dates, and openingAmount formats', () => {
    expect(lossBalanceFormSchema.safeParse({ ...baseForm, originPeriodCode: 'AY' }).success).toBe(
      false,
    );
    expect(
      lossBalanceFormSchema.safeParse({ ...baseForm, originPeriodCode: 'AY 2024-25' }).success,
    ).toBe(false);
    expect(
      lossBalanceFormSchema.safeParse({ ...baseForm, carryForwardExpiryDate: '2032-02-30' })
        .success,
    ).toBe(false);
    for (const amount of ['85,000.00', '85000.123', '-10', '']) {
      expect(lossBalanceFormSchema.safeParse({ ...baseForm, openingAmount: amount }).success).toBe(
        false,
      );
    }
  });
});

describe('loss balance payload builder', () => {
  it('sets utilisedAmount to 0.00 and closingAmount to openingAmount without float arithmetic', () => {
    const payload = buildLossBalancePayload(baseForm);
    expect(payload).toEqual({
      lossHeadCode: 'CAPITAL_GAINS_STCL',
      lossTypeCode: 'BROUGHT_FORWARD',
      originPeriodCode: 'AY_2024_25',
      openingAmount: '85000.50',
      utilisedAmount: ZERO_AMOUNT,
      closingAmount: '85000.50',
      carryForwardExpiryDate: '2032-03-31',
      verifiedStatus: 'VERIFIED',
      sourceReference: 'ITR-2 AY 2024-25 Schedule CFL',
      details: {
        section139_1Status: 'FILED_WITHIN_DUE_DATE',
        rollForwardStatus: 'CONFIRMED_FROM_PRIOR_ITR',
        priorReturnAckNumber: '987654321012345',
        note: 'Verified against filed acknowledgement',
      },
    });
  });

  it('omits blank optional expiry date and defaults empty sourceReference to Manual entry', () => {
    const payload = buildLossBalancePayload({
      ...baseForm,
      carryForwardExpiryDate: '',
      priorReturnAckNumber: '',
      sourceReference: '',
      note: '',
    });
    expect('carryForwardExpiryDate' in payload).toBe(false);
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
    expect(payload.details).toEqual({
      section139_1Status: 'FILED_WITHIN_DUE_DATE',
      rollForwardStatus: 'CONFIRMED_FROM_PRIOR_ITR',
    });
  });
});

describe('loss balance autosave patch', () => {
  it('returns null when nothing changed', () => {
    expect(lossBalancePatchForChanges(baseForm, { ...baseForm })).toBeNull();
  });

  it('sends only changed fields and never patches server-owned utilised or closing amounts', () => {
    const patch = lossBalancePatchForChanges(baseForm, {
      ...baseForm,
      openingAmount: '90000.00',
    });
    expect(patch).toEqual({ openingAmount: '90000.00' });
    expect('utilisedAmount' in (patch ?? {})).toBe(false);
    expect('closingAmount' in (patch ?? {})).toBe(false);
  });

  it('resends full details when 139(1) status or roll-forward confirmation changes', () => {
    expect(
      lossBalancePatchForChanges(baseForm, {
        ...baseForm,
        section139_1Status: 'BELATED_139_4',
        rollForwardStatus: 'PENDING_CONFIRMATION',
      }),
    ).toEqual({
      details: {
        section139_1Status: 'BELATED_139_4',
        rollForwardStatus: 'PENDING_CONFIRMATION',
        priorReturnAckNumber: '987654321012345',
        note: 'Verified against filed acknowledgement',
      },
    });
  });

  it('clears emptied expiry date with explicit null and defaults emptied sourceReference', () => {
    expect(
      lossBalancePatchForChanges(baseForm, {
        ...baseForm,
        carryForwardExpiryDate: '',
        sourceReference: '',
      }),
    ).toEqual({
      carryForwardExpiryDate: null,
      sourceReference: MANUAL_ENTRY_REFERENCE,
    });
  });
});

describe('loss balance exact BigInt totals', () => {
  it('sums balances in integer paise without floating point', () => {
    expect(formatPaise(sumAmountPaise(['0.10', '0.20', '85000.50']))).toBe('85000.80');
    expect(formatPaise(sumAmountPaise([null, undefined, '']))).toBe('0.00');
  });
});

describe('prior return filing date', () => {
  it('is written to the details when given and validated as a calendar date', () => {
    const parsed = lossBalanceFormSchema.parse({
      ...baseForm,
      priorReturnFilingDate: '2024-07-29',
    });
    expect(buildLossBalancePayload(parsed).details).toMatchObject({
      priorReturnFilingDate: '2024-07-29',
    });
    expect(
      lossBalanceFormSchema.safeParse({ ...baseForm, priorReturnFilingDate: '2024-02-30' }).success,
    ).toBe(false);
    expect(
      buildLossBalancePayload(lossBalanceFormSchema.parse(baseForm)).details,
    ).not.toHaveProperty('priorReturnFilingDate');
  });
});

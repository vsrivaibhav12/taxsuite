import { describe, expect, it } from 'vitest';
import {
  buildBusinessPayload,
  businessDefaults,
  businessFormSchema,
  businessPatchForChanges,
  type BusinessFormValues,
} from './business-schemas';

const blankFinancials = businessDefaults({}).financials;

const ad: BusinessFormValues = {
  scheme: 'S44AD',
  businessName: 'General store',
  natureOfBusiness: '09028',
  receiptsDigital: '2000000.00',
  receiptsOther: '500000.00',
  declaredIncome: '',
  financials: blankFinancials,
  vehicles: [],
  sourceDocumentId: '',
  sourceReference: 'Books summary',
  description: '',
};

const ae: BusinessFormValues = {
  ...ad,
  scheme: 'S44AE',
  natureOfBusiness: '11008',
  receiptsDigital: '',
  receiptsOther: '',
  vehicles: [
    { registrationNo: 'KA01AA0001', ownership: 'OWN', grossWeightKg: '16000', months: '12' },
  ],
};

describe('business form schema', () => {
  it('accepts a s.44AD entry and a s.44AE entry', () => {
    expect(businessFormSchema.safeParse(ad).success).toBe(true);
    expect(businessFormSchema.safeParse(ae).success).toBe(true);
  });

  it('needs receipts for s.44AD and a vehicle for s.44AE', () => {
    expect(
      businessFormSchema.safeParse({ ...ad, receiptsDigital: '', receiptsOther: '' }).success,
    ).toBe(false);
    expect(businessFormSchema.safeParse({ ...ae, vehicles: [] }).success).toBe(false);
  });

  it('limits s.44AE to ten carriages and months to 1-12', () => {
    const many = Array.from({ length: 11 }, () => ae.vehicles[0]!);
    expect(businessFormSchema.safeParse({ ...ae, vehicles: many }).success).toBe(false);
    for (const months of ['0', '13', 'x']) {
      expect(
        businessFormSchema.safeParse({ ...ae, vehicles: [{ ...ae.vehicles[0]!, months }] }).success,
      ).toBe(false);
    }
  });

  it('rejects a business code that is not five digits', () => {
    expect(businessFormSchema.safeParse({ ...ad, natureOfBusiness: '9028' }).success).toBe(false);
  });
});

describe('business payload', () => {
  it('records turnover as the gross amount and keeps the figures in details for the engine', () => {
    const payload = buildBusinessPayload(ad);
    expect(payload).toMatchObject({
      headCode: 'BUSINESS_PROFESSION',
      subheadCode: 'S44AD',
      grossAmount: '2500000.00',
      exemptAmount: '0.00',
      details: {
        scheme: 'S44AD',
        natureOfBusiness: '09028',
        receiptsDigital: '2000000.00',
        receiptsOther: '500000.00',
      },
    });
  });

  it('sends months as a number and no receipts for s.44AE', () => {
    const payload = buildBusinessPayload(ae);
    expect(payload.grossAmount).toBe('0.00');
    expect(payload.details).toMatchObject({
      scheme: 'S44AE',
      vehicles: [
        { registrationNo: 'KA01AA0001', ownership: 'OWN', grossWeightKg: '16000', months: 12 },
      ],
    });
    expect(payload.details).not.toHaveProperty('receiptsDigital');
  });

  it('round-trips through a saved item', () => {
    const saved = buildBusinessPayload(ae);
    const back = businessDefaults({
      sourceName: saved.sourceName,
      subheadCode: saved.subheadCode,
      details: saved.details,
      sourceReference: saved.sourceReference,
    });
    expect(back.scheme).toBe('S44AE');
    expect(back.vehicles).toEqual(ae.vehicles);
  });

  it('resends details only when a figure changed', () => {
    expect(businessPatchForChanges(ad, ad)).toBeNull();
    const patch = businessPatchForChanges(ad, { ...ad, receiptsOther: '600000.00' });
    expect(patch?.grossAmount).toBe('2600000.00');
    expect(patch?.details).toMatchObject({ receiptsOther: '600000.00' });
    expect(businessPatchForChanges(ad, { ...ad, description: 'note' })).toEqual({
      description: 'note',
    });
  });
});

describe('financial particulars', () => {
  it('are sent only for turnover-based entries and only when filled in', () => {
    expect(buildBusinessPayload(ad).details).not.toHaveProperty('financials');
    const withFin = buildBusinessPayload({
      ...ad,
      financials: { ...blankFinancials, sundryCreditors: '150000.00', cashInHand: '0.00' },
    });
    expect(withFin.details).toMatchObject({
      financials: { sundryCreditors: '150000.00', cashInHand: '0.00' },
    });
    const goods = buildBusinessPayload({
      ...ae,
      financials: { ...blankFinancials, sundryCreditors: '1.00' },
    });
    expect(goods.details).not.toHaveProperty('financials');
  });

  it('read back from a saved item', () => {
    const saved = buildBusinessPayload({
      ...ad,
      financials: { ...blankFinancials, inventories: '250000.00' },
    });
    const back = businessDefaults({
      sourceName: 'x',
      subheadCode: 'S44AD',
      details: saved.details,
    });
    expect(back.financials.inventories).toBe('250000.00');
    expect(back.financials.sundryDebtors).toBe('');
  });

  it('reject a malformed amount', () => {
    expect(
      businessFormSchema.safeParse({
        ...ad,
        financials: { ...blankFinancials, cashInHand: 'abc' },
      }).success,
    ).toBe(false);
  });
});

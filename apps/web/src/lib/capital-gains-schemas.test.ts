import { describe, expect, it } from 'vitest';
import {
  CAPITAL_ASSET_CATEGORIES,
  CAPITAL_TRANSACTION_TYPES,
  MANUAL_ENTRY_REFERENCE,
  ZERO_AMOUNT,
  buildCapitalTransactionPayload,
  capitalTransactionFormSchema,
  capitalTransactionPatchForChanges,
  capitalTransactionProvenance,
  formatPaise,
  isCalendarDate,
  sumOptionalAmountPaise,
  type CapitalTransactionFormValues,
} from './capital-gains-schemas';

const baseForm: CapitalTransactionFormValues = {
  assetClass: 'LISTED_EQUITY',
  transactionType: 'TRANSFER',
  assetDescription: 'Reliance Industries Ltd',
  assetIdentifier: 'INE002A01018',
  acquisitionDate: '2017-06-15',
  transferDate: '2025-11-10',
  quantity: '100.0000',
  grossConsideration: '295000.00',
  acquisitionCost: '140000.00',
  improvementCost: '0.00',
  transferExpenses: '450.25',
  sttAmount: '295.00',
  fmv31Jan2018: '962.00',
  buyerName: '',
  buyerPan: '',
  buyerSharePercent: '',
  buyerAddress: '',
  buyerPin: '',
  buyerStateCode: '',
  buyerCountryCode: '',
  stampDutyValue: '',
  fmv50CA: '',
  cgasDepositDate: '',
  cgasAccountNo: '',
  cgasIfsc: '',
  usedForAgriculture: '',
  compulsoryAcquisition: '',
  usedForIndustry: '',
  shiftedFromUrbanArea: '',
  shiftingExpenses: '',
  exemptionSection: '',
  propertyKind: '',
  newAssetCost: '',
  newAssetDate: '',
  newAssetKind: 'PURCHASE',
  cgasDeposit: '',
  ownsOtherHouse: '',
  sourceDocumentId: '',
  sourceReference: 'Zerodha Tax P&L FY25-26',
  note: 'Pre-31-Jan-2018 lot',
};

describe('capital gains form schema', () => {
  it('accepts all six asset categories and transaction types', () => {
    for (const category of CAPITAL_ASSET_CATEGORIES) {
      expect(
        capitalTransactionFormSchema.safeParse({ ...baseForm, assetClass: category.code }).success,
      ).toBe(true);
    }
    for (const txType of CAPITAL_TRANSACTION_TYPES) {
      expect(
        capitalTransactionFormSchema.safeParse({
          ...baseForm,
          transactionType: txType.code,
        }).success,
      ).toBe(true);
    }
    expect(CAPITAL_ASSET_CATEGORIES.map((c) => c.code)).toEqual([
      'LISTED_EQUITY',
      'EQUITY_MF',
      'DEBT_OTHER_MF',
      'IMMOVABLE_PROPERTY',
      'UNLISTED_SHARES',
      'VDA_CRYPTO',
    ]);
  });

  it('rejects impossible calendar dates and transfer dates earlier than acquisition date', () => {
    expect(isCalendarDate('2025-02-29')).toBe(false);
    expect(isCalendarDate('2024-02-29')).toBe(true);

    expect(
      capitalTransactionFormSchema.safeParse({ ...baseForm, acquisitionDate: '2025-02-30' })
        .success,
    ).toBe(false);
    expect(
      capitalTransactionFormSchema.safeParse({
        ...baseForm,
        acquisitionDate: '2025-12-01',
        transferDate: '2025-11-01',
      }).success,
    ).toBe(false);
  });

  it('requires grossConsideration for TRANSFER transactions and allows omitting it for ACQUISITION', () => {
    expect(
      capitalTransactionFormSchema.safeParse({
        ...baseForm,
        transactionType: 'TRANSFER',
        grossConsideration: '',
      }).success,
    ).toBe(false);

    expect(
      capitalTransactionFormSchema.safeParse({
        ...baseForm,
        transactionType: 'ACQUISITION',
        grossConsideration: '',
        transferDate: '',
      }).success,
    ).toBe(true);
  });

  it('validates quantity up to 8 decimals and money up to 2 decimals without separators', () => {
    expect(
      capitalTransactionFormSchema.safeParse({ ...baseForm, quantity: '12.34567890' }).success,
    ).toBe(true);
    expect(
      capitalTransactionFormSchema.safeParse({ ...baseForm, quantity: '12.345678901' }).success,
    ).toBe(false);
    expect(
      capitalTransactionFormSchema.safeParse({ ...baseForm, grossConsideration: '2,95,000.00' })
        .success,
    ).toBe(false);
    expect(
      capitalTransactionFormSchema.safeParse({ ...baseForm, fmv31Jan2018: '962.123' }).success,
    ).toBe(false);
  });
});

describe('capital transaction payload builder', () => {
  it('builds a full payload and keeps FMV 31-Jan-2018 for listed equity / equity MF', () => {
    const payload = buildCapitalTransactionPayload(baseForm);
    expect(payload).toEqual({
      assetClass: 'LISTED_EQUITY',
      assetIdentifier: 'INE002A01018',
      transactionType: 'TRANSFER',
      acquisitionDate: '2017-06-15',
      transferDate: '2025-11-10',
      quantity: '100.0000',
      grossConsideration: '295000.00',
      acquisitionCost: '140000.00',
      improvementCost: '0.00',
      transferExpenses: '450.25',
      sttAmount: '295.00',
      sourceDocumentId: null,
      sourceReference: 'Zerodha Tax P&L FY25-26',
      details: {
        assetDescription: 'Reliance Industries Ltd',
        fmv31Jan2018: '962.00',
        note: 'Pre-31-Jan-2018 lot',
      },
    });
  });

  it('defaults blank required fee fields to 0.00 and omits FMV for non-grandfathered assets', () => {
    const payload = buildCapitalTransactionPayload({
      ...baseForm,
      assetClass: 'IMMOVABLE_PROPERTY',
      assetIdentifier: '',
      quantity: '',
      improvementCost: '',
      transferExpenses: '',
      sttAmount: '',
      sourceReference: '',
      note: '',
    });
    expect(payload.transferExpenses).toBe(ZERO_AMOUNT);
    expect(payload.improvementCost).toBe(ZERO_AMOUNT);
    expect(payload.sttAmount).toBe(ZERO_AMOUNT);
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
    expect('assetIdentifier' in payload).toBe(false);
    expect('quantity' in payload).toBe(false);
    expect(payload.details).toEqual({ assetDescription: 'Reliance Industries Ltd' });
  });
});

describe('capital transaction autosave patch', () => {
  it('returns null when nothing changed', () => {
    expect(capitalTransactionPatchForChanges(baseForm, { ...baseForm })).toBeNull();
  });

  it('sends only changed fields', () => {
    expect(
      capitalTransactionPatchForChanges(baseForm, {
        ...baseForm,
        grossConsideration: '300000.00',
      }),
    ).toEqual({ grossConsideration: '300000.00' });
  });

  it('resends full details when FMV or assetClass changes', () => {
    expect(
      capitalTransactionPatchForChanges(baseForm, {
        ...baseForm,
        assetClass: 'VDA_CRYPTO',
      }),
    ).toEqual({
      assetClass: 'VDA_CRYPTO',
      details: {
        assetDescription: 'Reliance Industries Ltd',
        note: 'Pre-31-Jan-2018 lot',
      },
    });
  });

  it('sends explicit null when optional fields are cleared and 0.00 when expenses are cleared', () => {
    expect(
      capitalTransactionPatchForChanges(baseForm, {
        ...baseForm,
        assetIdentifier: '',
        transferExpenses: '',
        sourceReference: '',
      }),
    ).toEqual({
      assetIdentifier: null,
      transferExpenses: '0.00',
      sourceReference: MANUAL_ENTRY_REFERENCE,
    });
  });
});

describe('capital gains provenance and exact totals', () => {
  it('resolves provenance from document/reference cleanly', () => {
    expect(
      capitalTransactionProvenance({ sourceDocumentId: 'doc-1', sourceReference: 'CAMS CAS' }),
    ).toBe('CAMS CAS');
    expect(capitalTransactionProvenance({ sourceDocumentId: 'doc-1', sourceReference: null })).toBe(
      'Linked source document',
    );
    expect(capitalTransactionProvenance({ sourceDocumentId: null, sourceReference: null })).toBe(
      MANUAL_ENTRY_REFERENCE,
    );
  });

  it('sums decimal strings in exact BigInt paise without floating point', () => {
    const total = sumOptionalAmountPaise(['0.10', '0.20', null, undefined, '295000.00']);
    expect(formatPaise(total)).toBe('295000.30');
  });
});

describe('reinvestment exemption details', () => {
  const house: CapitalTransactionFormValues = {
    ...baseForm,
    assetClass: 'IMMOVABLE_PROPERTY',
    propertyKind: 'RESIDENTIAL_HOUSE',
    exemptionSection: '54',
    newAssetCost: '1200000.00',
    newAssetDate: '2026-01-15',
    newAssetKind: 'PURCHASE',
    cgasDeposit: '50000.00',
  };

  it('writes the details the engine reads', () => {
    expect(buildCapitalTransactionPayload(house).details).toMatchObject({
      propertyKind: 'RESIDENTIAL_HOUSE',
      exemptionSection: '54',
      newAssetCost: '1200000.00',
      newAssetDate: '2026-01-15',
      newAssetKind: 'PURCHASE',
      cgasDeposit: '50000.00',
    });
    expect(buildCapitalTransactionPayload(baseForm).details).not.toHaveProperty('exemptionSection');
  });

  it('asks the questions each section needs', () => {
    const missingDate = capitalTransactionFormSchema.safeParse({ ...house, newAssetDate: '' });
    expect(missingDate.success).toBe(false);
    const notHouse = capitalTransactionFormSchema.safeParse({ ...house, propertyKind: '' });
    expect(notHouse.success).toBe(false);
    const unsaid = capitalTransactionFormSchema.safeParse({
      ...baseForm,
      exemptionSection: '54F',
      newAssetCost: '500000.00',
      newAssetDate: '2026-01-15',
    });
    expect(unsaid.success).toBe(false);
    const answered = capitalTransactionFormSchema.safeParse({
      ...baseForm,
      exemptionSection: '54F',
      newAssetCost: '500000.00',
      newAssetDate: '2026-01-15',
      ownsOtherHouse: 'false',
    });
    expect(answered.success).toBe(true);
  });

  it('resends the details when an exemption field changes', () => {
    expect(
      capitalTransactionPatchForChanges(house, { ...house, newAssetCost: '900000.00' }),
    ).toEqual({
      details: expect.objectContaining({ newAssetCost: '900000.00' }),
    });
  });
});

describe('transferee details on a property sale', () => {
  const sale: CapitalTransactionFormValues = {
    ...baseForm,
    assetClass: 'IMMOVABLE_PROPERTY',
    buyerName: 'Synthetic Buyer',
    buyerPan: 'abcde1234f',
    buyerSharePercent: '50',
    buyerAddress: '12 Example Road',
    buyerPin: '560001',
  };

  it('writes the buyer details for property only', () => {
    const parsed = capitalTransactionFormSchema.parse(sale);
    expect(buildCapitalTransactionPayload(parsed).details).toMatchObject({
      buyerName: 'Synthetic Buyer',
      buyerPan: 'ABCDE1234F',
      buyerSharePercent: '50',
      buyerPin: '560001',
    });
    expect(
      buildCapitalTransactionPayload({ ...parsed, assetClass: 'LISTED_EQUITY' }).details,
    ).not.toHaveProperty('buyerName');
  });

  it('rejects a malformed PAN, share or PIN code', () => {
    expect(capitalTransactionFormSchema.safeParse({ ...sale, buyerPan: 'ABC' }).success).toBe(
      false,
    );
    expect(
      capitalTransactionFormSchema.safeParse({ ...sale, buyerSharePercent: '150' }).success,
    ).toBe(false);
    expect(capitalTransactionFormSchema.safeParse({ ...sale, buyerPin: '5600' }).success).toBe(
      false,
    );
  });
});

describe('ss.54B, 54D and 54G details', () => {
  const property: CapitalTransactionFormValues = {
    ...baseForm,
    assetClass: 'IMMOVABLE_PROPERTY',
    newAssetCost: '600000.00',
    newAssetDate: '2026-03-01',
  };

  it('asks the question each section turns on and the matching property kind', () => {
    const farm = {
      ...property,
      exemptionSection: '54B' as const,
      propertyKind: 'AGRICULTURAL_LAND' as const,
    };
    expect(capitalTransactionFormSchema.safeParse(farm).success).toBe(false);
    expect(
      capitalTransactionFormSchema.safeParse({ ...farm, usedForAgriculture: 'true' }).success,
    ).toBe(true);
    expect(
      capitalTransactionFormSchema.safeParse({
        ...farm,
        propertyKind: 'RESIDENTIAL_HOUSE',
        usedForAgriculture: 'true',
      }).success,
    ).toBe(false);
    const industrial = {
      ...property,
      exemptionSection: '54D' as const,
      propertyKind: 'INDUSTRIAL_UNDERTAKING' as const,
      compulsoryAcquisition: 'true' as const,
    };
    expect(capitalTransactionFormSchema.safeParse(industrial).success).toBe(false);
    expect(
      capitalTransactionFormSchema.safeParse({ ...industrial, usedForIndustry: 'true' }).success,
    ).toBe(true);
  });

  it('writes only the answers that belong to the chosen section', () => {
    const shifting = capitalTransactionFormSchema.parse({
      ...property,
      exemptionSection: '54G',
      propertyKind: 'INDUSTRIAL_UNDERTAKING',
      shiftedFromUrbanArea: 'true',
      shiftingExpenses: '100000.00',
      usedForAgriculture: 'true',
    });
    const details = buildCapitalTransactionPayload(shifting).details;
    expect(details).toMatchObject({
      exemptionSection: '54G',
      shiftedFromUrbanArea: 'true',
      shiftingExpenses: '100000.00',
      newAssetCost: '600000.00',
    });
    expect(details).not.toHaveProperty('usedForAgriculture');
    expect(details).not.toHaveProperty('newAssetKind');
  });
});

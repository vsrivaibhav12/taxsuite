import { describe, expect, it } from 'vitest';
import {
  HOUSE_PROPERTY_EXEMPT_AMOUNT,
  HOUSE_PROPERTY_SUBHEADS,
  MANUAL_ENTRY_REFERENCE,
  buildHousePropertyPayload,
  formatPaise,
  housePropertyFormSchema,
  housePropertyPatchForChanges,
  housePropertyDetailDefaults,
  housePropertyProvenance,
  isValidCoOwnerPercent,
  subheadForItem,
  sumDetailAmountPaise,
  sumGrossPaise,
  type HousePropertyFormValues,
} from './house-property-schemas';

const blankDetails = housePropertyDetailDefaults({});

const baseForm: HousePropertyFormValues = {
  ...blankDetails,
  subheadCode: 'LET_OUT',
  propertyName: 'Flat 402, Sea View Apartments',
  coOwnerSharePercent: '50.00',
  grossAmount: '480000.00',
  municipalTaxesPaid: '18500.00',
  housingLoanInterest: '240000.00',
  lenderReference: 'HDFC Home Loan XXXX8912',
  sourceDocumentId: '',
  sourceReference: 'Rent agreement + Interest certificate',
  description: '50% co-owned with spouse',
};

describe('house property form schema', () => {
  it('accepts all three occupancy subheads and decimal strings', () => {
    for (const subhead of HOUSE_PROPERTY_SUBHEADS) {
      expect(
        housePropertyFormSchema.safeParse({ ...baseForm, subheadCode: subhead.code }).success,
      ).toBe(true);
    }
    expect(HOUSE_PROPERTY_SUBHEADS.map((s) => s.code)).toEqual([
      'SELF_OCCUPIED',
      'LET_OUT',
      'DEEMED_LET_OUT',
    ]);
  });

  it.each(['0', '0.00', '100.01', '150', '-10', '50.123', 'abc', ''])(
    'rejects invalid co-owner share %j',
    (pct) => {
      expect(isValidCoOwnerPercent(pct)).toBe(false);
      expect(
        housePropertyFormSchema.safeParse({ ...baseForm, coOwnerSharePercent: pct }).success,
      ).toBe(false);
    },
  );

  it('accepts valid co-owner shares up to 100.00', () => {
    for (const pct of ['100', '100.00', '50.00', '33.33', '0.01']) {
      expect(isValidCoOwnerPercent(pct)).toBe(true);
      expect(
        housePropertyFormSchema.safeParse({ ...baseForm, coOwnerSharePercent: pct }).success,
      ).toBe(true);
    }
  });

  it.each(['4,80,000.00', '480000.123', '-100', '1e5', ''])(
    'rejects invalid grossAmount %j',
    (amount) => {
      expect(housePropertyFormSchema.safeParse({ ...baseForm, grossAmount: amount }).success).toBe(
        false,
      );
    },
  );

  it('treats municipal taxes and loan interest as optional decimal strings', () => {
    expect(
      housePropertyFormSchema.safeParse({
        ...baseForm,
        subheadCode: 'SELF_OCCUPIED',
        grossAmount: '0.00',
        municipalTaxesPaid: '',
        housingLoanInterest: '',
        lenderReference: '',
        description: '',
      }).success,
    ).toBe(true);

    expect(
      housePropertyFormSchema.safeParse({ ...baseForm, municipalTaxesPaid: '18,500' }).success,
    ).toBe(false);
    expect(
      housePropertyFormSchema.safeParse({ ...baseForm, housingLoanInterest: '-500' }).success,
    ).toBe(false);
  });

  it('requires a property name and valid sourceDocumentId UUID if provided', () => {
    expect(housePropertyFormSchema.safeParse({ ...baseForm, propertyName: '   ' }).success).toBe(
      false,
    );
    expect(
      housePropertyFormSchema.safeParse({ ...baseForm, sourceDocumentId: 'not-a-uuid' }).success,
    ).toBe(false);
    expect(
      housePropertyFormSchema.safeParse({
        ...baseForm,
        sourceDocumentId: '11111111-1111-4111-8111-111111111111',
      }).success,
    ).toBe(true);
  });
});

describe('house property payload builder', () => {
  it('builds a HOUSE_PROPERTY IncomeItem payload with fixed 0.00 exemptAmount', () => {
    const payload = buildHousePropertyPayload(baseForm);
    expect(payload).toEqual({
      headCode: 'HOUSE_PROPERTY',
      subheadCode: 'LET_OUT',
      sourceName: 'Flat 402, Sea View Apartments',
      grossAmount: '480000.00',
      exemptAmount: HOUSE_PROPERTY_EXEMPT_AMOUNT,
      description: '50% co-owned with spouse',
      sourceDocumentId: null,
      sourceReference: 'Rent agreement + Interest certificate',
      details: {
        propertyName: 'Flat 402, Sea View Apartments',
        occupancyType: 'LET_OUT',
        coOwnerSharePercent: '50.00',
        municipalTaxesPaid: '18500.00',
        housingLoanInterest: '240000.00',
        lenderReference: 'HDFC Home Loan XXXX8912',
      },
    });
  });

  it('omits empty optional details and defaults cleared sourceReference to Manual entry', () => {
    const payload = buildHousePropertyPayload({
      ...baseForm,
      municipalTaxesPaid: '',
      housingLoanInterest: '',
      lenderReference: '',
      sourceReference: '',
      description: '',
    });
    expect(payload.sourceReference).toBe(MANUAL_ENTRY_REFERENCE);
    expect('description' in payload).toBe(false);
    expect(payload.details).toEqual({
      propertyName: 'Flat 402, Sea View Apartments',
      occupancyType: 'LET_OUT',
      coOwnerSharePercent: '50.00',
    });
  });
});

describe('house property autosave patch', () => {
  it('returns null when nothing changed', () => {
    expect(housePropertyPatchForChanges(baseForm, { ...baseForm })).toBeNull();
  });

  it('sends only grossAmount when only gross rent changed', () => {
    expect(
      housePropertyPatchForChanges(baseForm, { ...baseForm, grossAmount: '500000.00' }),
    ).toEqual({ grossAmount: '500000.00' });
  });

  it('resends subheadCode and full details when occupancy changes', () => {
    expect(
      housePropertyPatchForChanges(baseForm, { ...baseForm, subheadCode: 'DEEMED_LET_OUT' }),
    ).toEqual({
      subheadCode: 'DEEMED_LET_OUT',
      details: {
        propertyName: 'Flat 402, Sea View Apartments',
        occupancyType: 'DEEMED_LET_OUT',
        coOwnerSharePercent: '50.00',
        municipalTaxesPaid: '18500.00',
        housingLoanInterest: '240000.00',
        lenderReference: 'HDFC Home Loan XXXX8912',
      },
    });
  });

  it('clears emptied description and document with explicit null and defaults emptied reference', () => {
    const before: HousePropertyFormValues = {
      ...baseForm,
      sourceDocumentId: '11111111-1111-4111-8111-111111111111',
    };
    expect(
      housePropertyPatchForChanges(before, {
        ...before,
        description: '',
        sourceDocumentId: '',
        sourceReference: '',
      }),
    ).toEqual({
      description: null,
      sourceDocumentId: null,
      sourceReference: MANUAL_ENTRY_REFERENCE,
    });
  });
});

describe('house property resolution and BigInt totals', () => {
  it('resolves occupancy from subheadCode then details.occupancyType', () => {
    expect(subheadForItem({ subheadCode: 'SELF_OCCUPIED' })).toBe('SELF_OCCUPIED');
    expect(
      subheadForItem({ subheadCode: null, details: { occupancyType: 'DEEMED_LET_OUT' } }),
    ).toBe('DEEMED_LET_OUT');
    expect(subheadForItem({ subheadCode: 'UNKNOWN', details: {} })).toBeNull();
  });

  it('reports provenance cleanly', () => {
    expect(
      housePropertyProvenance({ sourceDocumentId: 'doc-1', sourceReference: 'Bank cert' }),
    ).toBe('Bank cert');
    expect(housePropertyProvenance({ sourceDocumentId: 'doc-1', sourceReference: null })).toBe(
      'Linked source document',
    );
    expect(housePropertyProvenance({ sourceDocumentId: null, sourceReference: null })).toBe(
      MANUAL_ENTRY_REFERENCE,
    );
  });

  it('sums gross, municipal tax, and interest amounts in exact BigInt paise', () => {
    const items = [
      {
        grossAmount: '0.10',
        details: { municipalTaxesPaid: '100.25', housingLoanInterest: '200000.00' },
      },
      {
        grossAmount: '0.20',
        details: { municipalTaxesPaid: '50.75', housingLoanInterest: '40000.50' },
      },
    ];
    expect(formatPaise(sumGrossPaise(items))).toBe('0.30');
    expect(formatPaise(sumDetailAmountPaise(items, 'municipalTaxesPaid'))).toBe('151.00');
    expect(formatPaise(sumDetailAmountPaise(items, 'housingLoanInterest'))).toBe('240000.50');
  });
});

describe('house property details carried into the return', () => {
  it('nests address and loan details only when something was entered', () => {
    const bare = buildHousePropertyPayload({ ...baseForm });
    expect(bare.details).not.toHaveProperty('address');
    expect(bare.details).not.toHaveProperty('loan');
    const full = buildHousePropertyPayload({
      ...baseForm,
      tenantName: 'Ravi Kumar',
      rentNotRealized: '10000.00',
      addrDetail: '14 Park Street',
      addrCity: 'Pune',
      addrStateCode: '27',
      addrCountryCode: '91',
      addrPinCode: '411001',
      loanLender: 'B',
      loanLenderName: 'Example Bank',
      loanAccountNo: 'LN12345',
      loanDate: '2020-06-15',
      loanTotalAmount: '3000000.00',
      loanOutstandingAmount: '2500000.00',
    });
    expect(full.details).toMatchObject({
      tenantName: 'Ravi Kumar',
      rentNotRealized: '10000.00',
      address: { addrDetail: '14 Park Street', cityOrTownOrDistrict: 'Pune', stateCode: '27' },
      loan: { lender: 'B', accountNo: 'LN12345', totalLoanAmount: '3000000.00' },
    });
  });

  it('reads a saved item back into the form and resends details when one changes', () => {
    const saved = buildHousePropertyPayload({ ...baseForm, tenantName: 'Ravi Kumar' });
    const back = housePropertyDetailDefaults(saved.details);
    expect(back.tenantName).toBe('Ravi Kumar');
    expect(back.addrCountryCode).toBe('91');
    const patch = housePropertyPatchForChanges(baseForm, { ...baseForm, tenantName: 'Asha' });
    expect(patch?.details).toMatchObject({ tenantName: 'Asha' });
  });

  it('rejects a malformed tenant PAN, PIN and loan date', () => {
    for (const bad of [{ tenantPan: 'ABC' }, { addrPinCode: '0123' }, { loanDate: '15/06/2020' }]) {
      expect(housePropertyFormSchema.safeParse({ ...baseForm, ...bad }).success).toBe(false);
    }
  });
});

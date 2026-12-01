import { describe, expect, it } from 'vitest';
import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { routeItrForm, type ItrFormRouteResult, type SupportedItrForm } from './form-router';
import { syntheticInput } from './test-support';

function baseInput(overrides: Partial<TaxCaseInput> = {}): TaxCaseInput {
  return syntheticInput({
    incomeItems: [],
    capitalTransactions: [],
    facts: [],
    ...overrides,
  });
}

function baseComputation(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
  return {
    caseId: '00000000-0000-4000-8000-0000000000c1',
    ruleRelease: {
      id: '00000000-0000-4000-8000-0000000000r1',
      releaseCode: 'ACT1961.AY2026-27.R1',
      framework: 'ACT_1961',
      engineCompatibility: '0.1.0',
      sourceManifestHash: 'a'.repeat(64),
      status: 'RELEASED',
    },
    engineVersion: '0.1.0',
    computationMode: 'FINAL',
    snapshotId: '00000000-0000-4000-8000-0000000000e1',
    snapshotSha256: 'a'.repeat(64),
    selectedRegimeCode: 'NEW_REGIME',
    incomeByHead: {},
    grossTotalIncome: '0.00',
    deductionsAllowed: '0.00',
    totalIncome: '0.00',
    normalRateTax: '0.00',
    specialRateTax: '0.00',
    rebate: '0.00',
    surcharge: '0.00',
    cess: '0.00',
    interest: { status: 'NOT_COMPUTED', components: [] },
    trace: [],
    warnings: [],
    computedAt: '2026-06-01T10:00:00Z',
    ...overrides,
  } as TaxComputationOutput;
}

function hpDetail(
  propertiesCount = 0,
  lossCarriedForward = '0.00',
): NonNullable<TaxComputationOutput['selectedRegimeDetail']>['houseProperty'] {
  return {
    properties: Array.from({ length: propertiesCount }, (_, index) => ({
      itemId: `00000000-0000-4000-8000-0000000000hp${index}`,
      propertyType: 'SELF_OCCUPIED' as const,
      annualLetableValue: '0.00',
      rentNotRealized: '0.00',
      localTaxes: '0.00',
      balanceAlv: '0.00',
      sharePercent: '100',
      annualValueOfPropertyOwned: '0.00',
      thirtyPercent: '0.00',
      interestAllowed: '0.00',
      arrearsAfterDeduction: '0.00',
      income: '0.00',
    })),
    incomeBeforeSetOff: '0.00',
    broughtForwardSetOff: '0.00',
    lossSetOffAgainstOtherHeads: '0.00',
    lossCarriedForward,
    contribution: '0.00',
  };
}

function assertRoute(
  result: ItrFormRouteResult,
  expected: SupportedItrForm | 'UNSUPPORTED',
  eligibleForms: SupportedItrForm[],
): void {
  expect(result.formCode).toBe(expected);
  expect(result.eligibleForms).toEqual(eligibleForms);
}

describe('routeItrForm', () => {
  it('routes salary-only to ITR-1', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s1',
          headCode: 'SALARY',
          grossAmount: '1200000.00',
          exemptAmount: '0.00',
          taxableAmount: '1200000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '1200000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-1', ['ITR-1', 'ITR-2']);
    expect(result.reasons.some((reason) => reason.includes('ITR-1'))).toBe(true);
  });

  it('routes one house property to ITR-1', () => {
    const input = baseInput();
    const computation = baseComputation({
      totalIncome: '500000.00',
      selectedRegimeDetail: {
        salaryGross: '0.00',
        standardDeduction: '0.00',
        professionalTax: '0.00',
        deductionsAllowedByCode: {},
        deductionsClaimedByCode: {},
        presumptive: { lines: [], income: '0.00' },
        houseProperty: hpDetail(1),
      },
    });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-1', ['ITR-1', 'ITR-2']);
  });

  it('routes more than one house property to ITR-2', () => {
    const input = baseInput();
    const computation = baseComputation({
      totalIncome: '500000.00',
      selectedRegimeDetail: {
        salaryGross: '0.00',
        standardDeduction: '0.00',
        professionalTax: '0.00',
        deductionsAllowedByCode: {},
        deductionsClaimedByCode: {},
        presumptive: { lines: [], income: '0.00' },
        houseProperty: hpDetail(2),
      },
    });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes house-property loss carry-forward to ITR-2', () => {
    const input = baseInput();
    const computation = baseComputation({
      totalIncome: '0.00',
      selectedRegimeDetail: {
        salaryGross: '0.00',
        standardDeduction: '0.00',
        professionalTax: '0.00',
        deductionsAllowedByCode: {},
        deductionsClaimedByCode: {},
        presumptive: { lines: [], income: '0.00' },
        houseProperty: hpDetail(1, '100000.00'),
      },
    });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes capital gains to ITR-2', () => {
    const input = baseInput({
      capitalTransactions: [
        {
          id: '00000000-0000-4000-8000-0000000000cg1',
          assetClass: 'EQUITY_SHARE',
          transactionType: 'TRANSFER',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '1000000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes eligible presumptive income to ITR-4', () => {
    const input = baseInput();
    const computation = baseComputation({
      totalIncome: '300000.00',
      selectedRegimeDetail: {
        salaryGross: '0.00',
        standardDeduction: '0.00',
        professionalTax: '0.00',
        deductionsAllowedByCode: {},
        deductionsClaimedByCode: {},
        presumptive: {
          lines: [
            {
              itemId: '00000000-0000-4000-8000-0000000000pgbp1',
              scheme: 'S44AD',
              natureOfBusiness: 'Retail',
              receiptsDigital: '0.00',
              receiptsOther: '1000000.00',
              totalReceipts: '1000000.00',
              presumptiveIncome: '60000.00',
              incomeAtDigitalRate: '0.00',
              incomeAtOtherRate: '60000.00',
              declaredIncome: '60000.00',
              vehicles: [],
            },
          ],
          income: '60000.00',
        },
        houseProperty: hpDetail(0),
      },
    });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-4', ['ITR-4']);
  });

  it('routes total income above Rs 50 lakh away from ITR-1', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s1',
          headCode: 'SALARY',
          grossAmount: '5200000.00',
          exemptAmount: '0.00',
          taxableAmount: '5200000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '5200000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes agricultural income above threshold to ITR-2', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          headCode: 'AGRICULTURAL',
          grossAmount: '10000.00',
          exemptAmount: '0.00',
          taxableAmount: '10000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '10000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes special-rate income to ITR-2', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000sp1',
          headCode: 'SPECIAL_RATE',
          grossAmount: '50000.00',
          exemptAmount: '0.00',
          taxableAmount: '50000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '50000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-2', ['ITR-2']);
  });

  it('routes foreign income to unsupported', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000f1',
          headCode: 'SALARY',
          grossAmount: '2000000.00',
          exemptAmount: '0.00',
          taxableAmount: '2000000.00',
          currencyCode: 'INR',
          foreignCurrency: {
            originalCurrencyCode: 'USD',
            originalGrossAmount: '25000.00',
            exchangeRateToInr: '83.00',
            exchangeRateDate: '2025-04-01',
            exchangeRateSource: 'RBI',
            conversionRuleReference: 'SBI_CARD',
          },
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '2000000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'UNSUPPORTED', []);
  });

  it('routes regular business income to unsupported', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000b1',
          headCode: 'BUSINESS_PROFESSION',
          grossAmount: '500000.00',
          exemptAmount: '0.00',
          taxableAmount: '500000.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '500000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'UNSUPPORTED', []);
  });

  it('routes business income on regular books to ITR-3', () => {
    const input = baseInput({
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000b2',
          headCode: 'BUSINESS_PROFESSION',
          grossAmount: '0.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: { scheme: 'BOOKS', netProfitPerBooks: '500000.00' },
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '500000.00' });
    const result = routeItrForm(input, computation);
    assertRoute(result, 'ITR-3', ['ITR-3']);
  });

  describe('presumptive income combined with other items', () => {
    const presumptiveComputation = (totalIncome: string) =>
      baseComputation({
        totalIncome,
        selectedRegimeDetail: {
          salaryGross: '0.00',
          standardDeduction: '0.00',
          professionalTax: '0.00',
          deductionsAllowedByCode: {},
          deductionsClaimedByCode: {},
          presumptive: {
            lines: [
              {
                itemId: '00000000-0000-4000-8000-0000000000pgbp2',
                scheme: 'S44AD',
                natureOfBusiness: 'Retail',
                receiptsDigital: '0.00',
                receiptsOther: '1000000.00',
                totalReceipts: '1000000.00',
                presumptiveIncome: '60000.00',
                incomeAtDigitalRate: '0.00',
                incomeAtOtherRate: '60000.00',
                declaredIncome: '60000.00',
                vehicles: [],
              },
            ],
            income: '60000.00',
          },
          houseProperty: hpDetail(0),
        },
      });

    it('routes presumptive income with capital gains to ITR-3, not UNSUPPORTED', () => {
      const input = baseInput({
        capitalTransactions: [
          {
            id: '00000000-0000-4000-8000-0000000000cg2',
            assetClass: 'EQUITY_SHARE',
            transactionType: 'TRANSFER',
            transferExpenses: '0.00',
            improvementCost: '0.00',
            sttAmount: '0.00',
            details: {},
          },
        ],
      });
      assertRoute(routeItrForm(input, presumptiveComputation('400000.00')), 'ITR-3', ['ITR-3']);
    });

    it('routes presumptive income above Rs 50 lakh to ITR-3', () => {
      assertRoute(routeItrForm(baseInput(), presumptiveComputation('5200000.00')), 'ITR-3', [
        'ITR-3',
      ]);
    });

    it('routes presumptive income beside regular-books business to ITR-3', () => {
      const input = baseInput({
        incomeItems: [
          {
            id: '00000000-0000-4000-8000-0000000000b3',
            headCode: 'BUSINESS_PROFESSION',
            grossAmount: '0.00',
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: { scheme: 'BOOKS', netProfitPerBooks: '300000.00' },
          },
        ],
      });
      assertRoute(routeItrForm(input, presumptiveComputation('400000.00')), 'ITR-3', ['ITR-3']);
    });
  });

  it.each(['NR', 'RNOR', 'NON_RESIDENT'])('rules ITR-1 out for a confirmed %s status', (status) => {
    const input = baseInput({
      facts: [
        {
          id: '00000000-0000-4000-8000-0000000000rs2',
          caseId: '00000000-0000-4000-8000-0000000000c1',
          factCode: 'RESIDENTIAL_STATUS',
          value: status,
          status: 'CONFIRMED',
          provenance: {},
          version: 1,
        },
      ],
    });
    assertRoute(routeItrForm(input, baseComputation({ totalIncome: '500000.00' })), 'ITR-2', [
      'ITR-2',
    ]);
  });

  it('flags missing residential status as evidence gap', () => {
    const input = baseInput();
    const computation = baseComputation({ totalIncome: '0.00' });
    const result = routeItrForm(input, computation);
    expect(result.missingEvidence).toContain(
      'Confirmed residential status (resident/non-resident)',
    );
  });

  it('does not flag residential status when confirmed', () => {
    const input = baseInput({
      facts: [
        {
          id: '00000000-0000-4000-8000-0000000000rs1',
          caseId: '00000000-0000-4000-8000-0000000000c1',
          factCode: 'RESIDENTIAL_STATUS',
          value: 'RESIDENT',
          status: 'CONFIRMED',
          provenance: {},
          version: 1,
        },
      ],
    });
    const computation = baseComputation({ totalIncome: '0.00' });
    const result = routeItrForm(input, computation);
    expect(result.missingEvidence).not.toContain(
      'Confirmed residential status (resident/non-resident)',
    );
  });
});

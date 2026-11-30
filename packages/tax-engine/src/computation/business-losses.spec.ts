import { describe, expect, it } from 'vitest';
import type { CapitalTransaction, IncomeItem, LossBalance } from '@taxsuite/domain';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { parseMoney } from '../money';
import { settleBusinessLosses, type BusinessLossBalance } from './business-losses';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Hand-worked checks of the business-loss settlement (ss.32(2), 71, 72, 73) in release
 * ACT1961.AY2026-27.R1. Owner-unverified; see docs/ASSUMPTION_REGISTER.md A-092.
 */
const d = (value: string) => parseMoney(value);
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function balance(
  n: number,
  kind: BusinessLossBalance['kind'],
  origin: string,
  amount: string,
  lapsed = false,
): BusinessLossBalance {
  return {
    lossId: ID(n),
    kind,
    originPeriodCode: origin,
    opening: d(amount),
    used: d('0'),
    remaining: lapsed ? d('0') : d(amount),
    lapsed,
  };
}

function settle(overrides: Partial<Parameters<typeof settleBusinessLosses>[0]>) {
  return settleBusinessLosses({
    incomeBeforeDepreciation: d('0'),
    depreciation: d('0'),
    speculativeIncome: d('0'),
    balances: [],
    otherRoom: d('0'),
    currentPeriodCode: 'FY2025-26',
    ...overrides,
  });
}

const fixed = (value: { toFixed(places: number): string }) => value.toFixed(2);

describe('settling business losses', () => {
  it('sets the year loss off against other heads and carries the rest forward (ss.71, 72)', () => {
    const result = settle({ incomeBeforeDepreciation: d('-100000'), otherRoom: d('60000') });
    expect(fixed(result.lossAgainstOtherHeads)).toBe('60000.00');
    expect(fixed(result.contribution)).toBe('-60000.00');
    expect(fixed(result.carryForward.businessLoss)).toBe('40000.00');
    expect(fixed(result.unabsorbedAgainstGains)).toBe('40000.00');
  });

  it('carries depreciation that the profit cannot absorb, without calling it a loss (s.32(2))', () => {
    const result = settle({ incomeBeforeDepreciation: d('50000'), depreciation: d('80000') });
    expect(fixed(result.businessIncome)).toBe('0.00');
    expect(fixed(result.currentYearLoss)).toBe('0.00');
    expect(fixed(result.currentYearUnabsorbedDepreciation)).toBe('30000.00');
    expect(fixed(result.carryForward.unabsorbedDepreciation)).toBe('30000.00');
  });

  it('keeps depreciation and a loss apart when the business loses money before depreciation', () => {
    const result = settle({ incomeBeforeDepreciation: d('-20000'), depreciation: d('30000') });
    expect(fixed(result.currentYearLoss)).toBe('20000.00');
    expect(fixed(result.currentYearUnabsorbedDepreciation)).toBe('30000.00');
  });

  it('sets a brought-forward business loss off against business income only (s.72)', () => {
    const result = settle({
      incomeBeforeDepreciation: d('100000'),
      balances: [balance(1, 'BUSINESS', 'FY2023-24', '70000')],
      otherRoom: d('500000'),
    });
    expect(fixed(result.businessIncome)).toBe('30000.00');
    expect(fixed(result.broughtForward[0]!.remaining)).toBe('0.00');
    expect(fixed(result.lossAgainstOtherHeads)).toBe('0.00');
  });

  it('leaves a brought-forward business loss unused when there is no business income', () => {
    const result = settle({
      balances: [balance(1, 'BUSINESS', 'FY2023-24', '70000')],
      otherRoom: d('500000'),
    });
    expect(fixed(result.carryForward.businessLoss)).toBe('70000.00');
  });

  it('never uses a lapsed balance', () => {
    const result = settle({
      incomeBeforeDepreciation: d('100000'),
      balances: [balance(1, 'BUSINESS', 'FY2016-17', '70000', true)],
    });
    expect(fixed(result.businessIncome)).toBe('100000.00');
  });

  it('restricts speculative losses to speculative income (s.73)', () => {
    const result = settle({
      incomeBeforeDepreciation: d('200000'),
      speculativeIncome: d('25000'),
      balances: [balance(1, 'SPECULATIVE', 'FY2024-25', '15000')],
    });
    expect(fixed(result.speculativeIncome)).toBe('10000.00');
    expect(fixed(result.businessIncome)).toBe('200000.00');
    const loss = settle({ incomeBeforeDepreciation: d('200000'), speculativeIncome: d('-20000') });
    expect(fixed(loss.carryForward.speculativeLoss)).toBe('20000.00');
    expect(fixed(loss.businessIncome)).toBe('200000.00');
  });

  it('sets unabsorbed depreciation off against business income, then other heads (s.32(2))', () => {
    const first = settle({
      incomeBeforeDepreciation: d('100000'),
      balances: [balance(1, 'DEPRECIATION', 'FY2020-21', '40000')],
    });
    expect(fixed(first.businessIncome)).toBe('60000.00');
    const second = settle({
      incomeBeforeDepreciation: d('10000'),
      balances: [balance(1, 'DEPRECIATION', 'FY2020-21', '40000')],
      otherRoom: d('25000'),
    });
    expect(fixed(second.businessIncome)).toBe('0.00');
    expect(fixed(second.depreciationAgainstOtherHeads)).toBe('25000.00');
    expect(fixed(second.carryForward.unabsorbedDepreciation)).toBe('5000.00');
    expect(fixed(second.contribution)).toBe('-25000.00');
  });

  it('does not carry the year loss forward when the return is late, but keeps depreciation (ss.72(3), 80)', () => {
    const late = settle({
      incomeBeforeDepreciation: d('-100000'),
      depreciation: d('30000'),
      speculativeIncome: d('-5000'),
      carryForwardAllowed: false,
    });
    expect(fixed(late.carryForward.businessLoss)).toBe('0.00');
    expect(fixed(late.carryForward.speculativeLoss)).toBe('0.00');
    expect(fixed(late.carryForward.unabsorbedDepreciation)).toBe('30000.00');
    expect(fixed(late.currentYearLoss)).toBe('100000.00');
  });

  it('does not let unabsorbed depreciation lapse however old', () => {
    const result = settle({
      incomeBeforeDepreciation: d('100000'),
      balances: [balance(1, 'DEPRECIATION', 'FY2005-06', '10000')],
    });
    expect(fixed(result.businessIncome)).toBe('90000.00');
  });
});

function books(details: Record<string, unknown>): IncomeItem {
  return {
    id: ID(1),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: 'Business',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { scheme: 'BOOKS', natureOfBusiness: '09028', ...details },
  } as IncomeItem;
}

function loss(n: number, head: string, origin: string, amount: string): LossBalance {
  return {
    id: ID(n),
    lossHeadCode: head,
    lossTypeCode: 'BROUGHT_FORWARD',
    originPeriodCode: origin,
    openingAmount: amount,
    utilisedAmount: '0.00',
    closingAmount: amount,
    verified: true,
  };
}

function compute(
  items: IncomeItem[],
  losses: LossBalance[] = [],
  capitalTransactions: CapitalTransaction[] = [],
) {
  const input = withFyPeriodCode(syntheticInput());
  return computeTaxCase(
    syntheticRequest({
      input: {
        ...input,
        incomeItems: items,
        capitalTransactions,
        losses,
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    }),
  );
}

describe('business losses in a full computation', () => {
  it('carries a loss forward when nothing else can absorb it', () => {
    const output = compute([books({ netProfitPerBooks: '-100000.00' })]);
    expect(output.incomeByHead['BUSINESS_PROFESSION']).toBe('0.00');
    const booksDetail = output.selectedRegimeDetail?.businessBooks;
    expect(booksDetail?.settlement.carryForward.businessLoss).toBe('100000.00');
  });

  it('drops the year loss when the confirmed filing date is after the due date, and says so', () => {
    const run = (filed: string) => {
      const input = withFyPeriodCode(syntheticInput());
      const fact = (n: number, factCode: string, value: string) =>
        ({
          id: ID(n),
          factCode,
          value,
          valueType: 'DATE',
          status: 'CONFIRMED',
          version: 1,
        }) as never;
      return computeTaxCase(
        syntheticRequest({
          input: {
            ...input,
            incomeItems: [books({ netProfitPerBooks: '-100000.00' })],
            capitalTransactions: [],
            losses: [],
            deductions: [],
            credits: [],
            facts: [fact(90, 'ITR_DUE_DATE', '2026-07-31'), fact(91, 'ITR_FILING_DATE', filed)],
          },
          rules: createAy202627Bundle(),
        }),
      );
    };
    const late = run('2026-08-05');
    expect(late.selectedRegimeDetail?.businessBooks?.settlement.carryForward.businessLoss).toBe(
      '0.00',
    );
    expect(JSON.stringify(late.warnings)).toContain('LOSS_NOT_CARRIED_FORWARD_LATE_RETURN');
    const inTime = run('2026-07-31');
    expect(inTime.selectedRegimeDetail?.businessBooks?.settlement.carryForward.businessLoss).toBe(
      '100000.00',
    );
    expect(JSON.stringify(inTime.warnings)).not.toContain('LATE_RETURN');
  });

  it('uses a recorded brought-forward business loss against the year profit', () => {
    const output = compute(
      [books({ netProfitPerBooks: '300000.00' })],
      [loss(2, 'BUSINESS_LOSS', 'FY2023-24', '120000.00')],
    );
    expect(output.incomeByHead['BUSINESS_PROFESSION']).toBe('180000.00');
    expect(output.selectedRegimeDetail?.businessBooks?.settlement.broughtForward[0]?.used).toBe(
      '120000.00',
    );
  });

  it('refuses a loss head it does not know', () => {
    expect(() =>
      compute(
        [books({ netProfitPerBooks: '1000.00' })],
        [loss(2, 'LOTTERY_LOSS', 'FY2023-24', '1.00')],
      ),
    ).toThrow(/loss rule/);
  });

  it('blocks a loss that capital gains would absorb', () => {
    const gain: CapitalTransaction = {
      id: ID(9),
      assetClass: 'LISTED_EQUITY',
      transactionType: 'TRANSFER',
      transferExpenses: '0.00',
      improvementCost: '0.00',
      sttAmount: '500.00',
      details: {},
      acquisitionDate: '2025-05-01',
      transferDate: '2025-09-01',
      grossConsideration: '500000.00',
      acquisitionCost: '300000.00',
    };
    expect(() => compute([books({ netProfitPerBooks: '-100000.00' })], [], [gain])).toThrow(
      /capital gains that would absorb/,
    );
  });
});

describe('business loss together with a house-property loss (item 7 guardrail)', () => {
  const salary: IncomeItem = {
    id: ID(20),
    headCode: 'SALARY',
    sourceName: 'Employer A',
    grossAmount: '1400000.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { employerName: 'Employer A', professionalTax: '0.00' },
  };
  // Business loss cannot be set off against salary (s.71(2A)), so it needs other-source income.
  const interest: IncomeItem = {
    id: ID(22),
    headCode: 'OTHER_SOURCES',
    subheadCode: 'BANK_INTEREST',
    sourceName: 'Bank',
    grossAmount: '300000.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {},
  } as IncomeItem;
  const selfOccupied: IncomeItem = {
    id: ID(21),
    headCode: 'HOUSE_PROPERTY',
    sourceName: 'Home',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { propertyType: 'SELF_OCCUPIED', interestOnBorrowedCapital: '250000.00' },
  } as IncomeItem;

  it('blocks when both losses need other income, because their order is not in this release', () => {
    expect(() =>
      compute([salary, interest, selfOccupied, books({ netProfitPerBooks: '-100000.00' })]),
    ).toThrow(/BUSINESS_AND_HOUSE_LOSS_TOGETHER/);
  });

  it('computes either loss on its own, and the same result every time', () => {
    const businessOnly = compute([salary, books({ netProfitPerBooks: '-100000.00' })]);
    const houseOnly = compute([salary, selfOccupied]);
    expect(businessOnly.grossTotalIncome).toBe('1325000.00');
    expect(houseOnly.incomeByHead['HOUSE_PROPERTY']).toBeDefined();
    expect(JSON.stringify(compute([salary, selfOccupied]))).toBe(JSON.stringify(houseOnly));
  });
});

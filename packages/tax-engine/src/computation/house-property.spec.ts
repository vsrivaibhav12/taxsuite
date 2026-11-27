import { describe, expect, it } from 'vitest';
import type { IncomeItem, LossBalance } from '@taxsuite/domain';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle } from '../ay2026-27-release';
import { parseMoney } from '../money';
import { computeHouseProperty } from './house-property';
import { syntheticInput, syntheticRequest, testContext, withFyPeriodCode } from './test-support';

/**
 * Hand-worked checks of income from house property in release ACT1961.AY2026-27.R1
 * (ss.22-27, s.71(3A), s.71B). Owner-unverified; see docs/ASSUMPTION_REGISTER.md A-025, A-026.
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function property(
  n: number,
  propertyType: string,
  gross: string,
  details: Record<string, string> = {},
): IncomeItem {
  return {
    id: ID(n),
    headCode: 'HOUSE_PROPERTY',
    sourceName: `Property ${n}`,
    grossAmount: gross,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { propertyType, ...details },
  } as IncomeItem;
}

function run(
  regime: 'OLD' | 'NEW',
  items: IncomeItem[],
  options: { otherIncome?: string; losses?: LossBalance[] } = {},
) {
  const context = testContext(createAy202627Bundle());
  const input = {
    ...withFyPeriodCode(syntheticInput()),
    incomeItems: items,
    losses: options.losses ?? [],
  };
  const result = computeHouseProperty({
    input,
    regime,
    otherIncome: parseMoney(options.otherIncome ?? '1000000'),
    reader: context.reader,
    trace: context.trace,
    issues: context.issues,
  });
  return { result, issues: context.issues };
}

const amounts = (result: ReturnType<typeof run>['result']) => ({
  income: result.incomeBeforeSetOff.toFixed(2),
  contribution: result.contribution.toFixed(2),
  setOff: result.lossSetOffAgainstOtherHeads.toFixed(2),
  carried: result.lossCarriedForward.toFixed(2),
  bf: result.broughtForwardSetOff.toFixed(2),
});

describe('income from house property', () => {
  it('let-out: annual value less municipal tax, 30% and interest', () => {
    // 3,60,000 - 20,000 = 3,40,000; 30% = 1,02,000; interest 1,00,000 -> 1,38,000.
    const { result } = run('NEW', [
      property(1, 'LET_OUT', '360000.00', {
        localTaxes: '20000.00',
        interestOnBorrowedCapital: '100000.00',
      }),
    ]);
    expect(amounts(result)).toMatchObject({ income: '138000.00', contribution: '138000.00' });
    expect(result.lines[0]?.balanceAlv.toFixed(2)).toBe('340000.00');
    expect(result.lines[0]?.thirtyPercent.toFixed(2)).toBe('102000.00');
  });

  it('self-occupied: interest capped at Rs 2,00,000 in the old regime, nil in the new', () => {
    const items = [
      property(1, 'SELF_OCCUPIED', '0.00', { interestOnBorrowedCapital: '250000.00' }),
    ];
    expect(amounts(run('OLD', items).result)).toMatchObject({
      income: '-200000.00',
      contribution: '-200000.00',
      setOff: '200000.00',
      carried: '0.00',
    });
    expect(amounts(run('NEW', items).result)).toMatchObject({
      income: '0.00',
      contribution: '0.00',
    });
  });

  it('a let-out loss is set off up to Rs 2,00,000 in the old regime and carried forward above it', () => {
    // 1,20,000 - 36,000 - 4,00,000 = -3,16,000.
    const items = [property(1, 'LET_OUT', '120000.00', { interestOnBorrowedCapital: '400000.00' })];
    expect(amounts(run('OLD', items).result)).toMatchObject({
      income: '-316000.00',
      contribution: '-200000.00',
      setOff: '200000.00',
      carried: '116000.00',
    });
  });

  it('a let-out loss is not set off against other heads in the new regime and is carried forward whole', () => {
    const items = [property(1, 'LET_OUT', '120000.00', { interestOnBorrowedCapital: '400000.00' })];
    expect(amounts(run('NEW', items).result)).toMatchObject({
      income: '-316000.00',
      contribution: '0.00',
      setOff: '0.00',
      carried: '316000.00',
    });
  });

  it('a loss cannot be set off beyond the income it is set off against', () => {
    const items = [property(1, 'LET_OUT', '120000.00', { interestOnBorrowedCapital: '400000.00' })];
    expect(amounts(run('OLD', items, { otherIncome: '50000' }).result)).toMatchObject({
      setOff: '50000.00',
      carried: '266000.00',
    });
  });

  it('a brought-forward loss is set off only against house property income (s.71B)', () => {
    const items = [
      property(1, 'LET_OUT', '360000.00', {
        localTaxes: '20000.00',
        interestOnBorrowedCapital: '100000.00',
      }),
    ];
    const losses = [
      {
        id: ID(90),
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode: 'FY2023-24',
        openingAmount: '50000.00',
        utilisedAmount: '0.00',
        closingAmount: '50000.00',
        verified: true,
      },
    ] as LossBalance[];
    expect(amounts(run('NEW', items, { losses }).result)).toMatchObject({
      income: '138000.00',
      bf: '50000.00',
      contribution: '88000.00',
      carried: '0.00',
    });
    // No house property income: nothing to set it against, so it stays carried forward.
    expect(amounts(run('NEW', [], { losses }).result)).toMatchObject({
      bf: '0.00',
      carried: '50000.00',
    });
  });

  it('a co-owned property takes the assessee share of value and interest', () => {
    // 50%: 2,00,000 -> 1,00,000; 30% = 30,000; interest 60,000 x 50% = 30,000 -> 40,000.
    const { result } = run('NEW', [
      property(1, 'LET_OUT', '200000.00', {
        assesseeSharePercent: '50',
        interestOnBorrowedCapital: '60000.00',
      }),
    ]);
    expect(amounts(result).income).toBe('40000.00');
  });

  it('arrears of rent are taxed after a 30% deduction', () => {
    const { result } = run('NEW', [
      property(1, 'LET_OUT', '0.00', { arrearsRentReceived: '100000.00' }),
    ]);
    expect(amounts(result).income).toBe('70000.00');
  });

  it('blocks a property with no type instead of guessing', () => {
    const { issues } = run('NEW', [property(1, '', '100000.00')]);
    expect(issues.list().map((issue) => issue.code)).toContain('HOUSE_PROPERTY_TYPE_REQUIRED');
  });
});

describe('house property in the full computation (new regime)', () => {
  it('adds the property income to gross total income and reports the head', () => {
    const base = withFyPeriodCode(syntheticInput());
    const request = syntheticRequest({
      input: {
        ...base,
        incomeItems: [
          {
            id: ID(1),
            headCode: 'SALARY',
            sourceName: 'Employer A',
            grossAmount: '1500000.00',
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: { employerName: 'Employer A', professionalTax: '0.00' },
          } as IncomeItem,
          property(2, 'LET_OUT', '360000.00', {
            localTaxes: '20000.00',
            interestOnBorrowedCapital: '100000.00',
          }),
        ],
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    });
    const output = computeTaxCase(request);
    // Salary 15,00,000 - 75,000 = 14,25,000; property 1,38,000; GTI 15,63,000.
    expect(output.incomeByHead['HOUSE_PROPERTY']).toBe('138000.00');
    expect(output.grossTotalIncome).toBe('1563000.00');
    expect(output.selectedRegimeDetail?.houseProperty.contribution).toBe('138000.00');
  });
});

describe('house property entered on the workspace canvas', () => {
  it('computes from the schedule\u2019s own field names and the item subhead', () => {
    // Same figures as the let-out case above, spelled the way the canvas form saves them.
    const item = {
      id: ID(1),
      headCode: 'HOUSE_PROPERTY',
      subheadCode: 'LET_OUT',
      sourceName: 'Flat',
      grossAmount: '360000.00',
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {
        occupancyType: 'LET_OUT',
        municipalTaxesPaid: '20000.00',
        housingLoanInterest: '100000.00',
        coOwnerSharePercent: '100.00',
      },
    } as unknown as IncomeItem;
    const { result } = run('NEW', [item]);
    expect(amounts(result).income).toBe('138000.00');
    // The subhead alone is enough to name the type.
    const bare = { ...item, details: {} } as unknown as IncomeItem;
    expect(amounts(run('NEW', [bare]).result).income).toBe('252000.00');
  });
});

describe('brought-forward house property loss by year', () => {
  it('sets off the earliest year first and reports what each year keeps', () => {
    // Property income 1,38,000; balances 50,000 (FY2022-23) and 1,00,000 (FY2023-24).
    // 1,38,000 uses 50,000 of the first and 88,000 of the second, leaving 12,000.
    const items = [
      property(1, 'LET_OUT', '360000.00', {
        localTaxes: '20000.00',
        interestOnBorrowedCapital: '100000.00',
      }),
    ];
    const losses = [
      {
        id: ID(92),
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode: 'FY2023-24',
        openingAmount: '100000.00',
        utilisedAmount: '0.00',
        closingAmount: '100000.00',
        verified: true,
      },
      {
        id: ID(91),
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode: 'FY2022-23',
        openingAmount: '50000.00',
        utilisedAmount: '0.00',
        closingAmount: '50000.00',
        verified: true,
      },
    ] as LossBalance[];
    const { result } = run('NEW', items, { losses });
    expect(
      result.broughtForwardLines.map((line) => [
        line.originPeriodCode,
        line.setOff.toFixed(2),
        line.closing.toFixed(2),
      ]),
    ).toEqual([
      ['FY2022-23', '50000.00', '0.00'],
      ['FY2023-24', '88000.00', '12000.00'],
    ]);
    expect(amounts(result)).toMatchObject({ bf: '138000.00', carried: '12000.00' });
  });

  describe('s.71B eight-year carry-forward limit (A-026)', () => {
    const letOut = [
      property(1, 'LET_OUT', '360000.00', {
        localTaxes: '20000.00',
        interestOnBorrowedCapital: '100000.00',
      }),
    ];
    const loss = (n: number, originPeriodCode: string, amount: string): LossBalance =>
      ({
        id: ID(n),
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode,
        openingAmount: amount,
        utilisedAmount: '0.00',
        closingAmount: amount,
        verified: true,
      }) as LossBalance;

    it('still sets off a loss of the eighth earlier year (FY2017-18 for FY2025-26)', () => {
      const { result, issues } = run('NEW', letOut, {
        losses: [loss(93, 'FY2017-18', '50000.00')],
      });
      expect(amounts(result)).toMatchObject({ bf: '50000.00', carried: '0.00' });
      expect(result.lapsedLosses).toEqual([]);
      expect(issues.list().map((issue) => issue.code)).not.toContain('HP_LOSS_LAPSED');
    });

    it('lapses a loss of the ninth earlier year: not set off, not carried forward', () => {
      const { result, issues } = run('NEW', letOut, {
        losses: [loss(94, 'FY2016-17', '50000.00'), loss(95, 'FY2023-24', '20000.00')],
      });
      expect(amounts(result)).toMatchObject({ bf: '20000.00', carried: '0.00' });
      expect(result.lapsedLosses.map((l) => [l.originPeriodCode, l.amount.toFixed(2)])).toEqual([
        ['FY2016-17', '50000.00'],
      ]);
      expect(issues.list().map((issue) => issue.code)).toContain('HP_LOSS_LAPSED');
    });

    it('blocks instead of guessing when the loss year cannot be read', () => {
      const { issues } = run('NEW', letOut, { losses: [loss(96, '2019', '10000.00')] });
      expect(issues.list().map((issue) => issue.code)).toContain('LOSS_YEAR_UNREADABLE');
    });
  });
});

import type { CapitalTransaction, IncomeItem, LossBalance } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { addMonths, financialYearOf } from './capital-gains';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Hand-worked expectations for AY 2026-27 capital gains (assumptions A-060 to A-066).
 * Engineering-derived and owner-unverified; none replaces a verified golden case.
 */
const SALARY: IncomeItem = {
  id: '00000000-0000-4000-8000-0000000000s1',
  headCode: 'SALARY',
  sourceName: 'Employer A',
  grossAmount: '1400000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: { employerName: 'Employer A', professionalTax: '0.00' },
};

function txn(id: string, overrides: Partial<CapitalTransaction>): CapitalTransaction {
  return {
    id: `00000000-0000-4000-8000-0000000000${id}`,
    assetClass: 'LISTED_EQUITY',
    transactionType: 'TRANSFER',
    transferExpenses: '0.00',
    improvementCost: '0.00',
    sttAmount: '500.00',
    details: {},
    ...overrides,
  };
}

function lossBalance(id: string, type: string, origin: string, amount: string): LossBalance {
  return {
    id: `00000000-0000-4000-8000-0000000000${id}`,
    lossHeadCode: 'CAPITAL_GAINS',
    lossTypeCode: type,
    originPeriodCode: origin,
    openingAmount: amount,
    utilisedAmount: '0.00',
    closingAmount: amount,
    verified: true,
  };
}

function run(transactions: CapitalTransaction[], withSalary = true, losses: LossBalance[] = []) {
  const input = withFyPeriodCode(syntheticInput());
  return computeTaxCase(
    syntheticRequest({
      input: {
        ...input,
        incomeItems: withSalary ? [SALARY] : [],
        capitalTransactions: transactions,
        losses,
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    }),
  );
}

describe('date helpers', () => {
  it('adds whole months and clamps to month end', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-06-01', 12)).toBe('2026-06-01');
    expect(financialYearOf('2025-03-31')).toBe('2024-25');
    expect(financialYearOf('2025-04-01')).toBe('2025-26');
  });
});

describe('capital gains in the AY 2026-27 release', () => {
  it('taxes a short-term listed-equity gain at 20% on top of slab tax (s.111A)', () => {
    const output = run([
      txn('c1', {
        acquisitionDate: '2025-06-01',
        transferDate: '2025-12-01',
        grossConsideration: '500000.00',
        acquisitionCost: '300000.00',
      }),
    ]);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('200000.00');
    // Salary 14,00,000 - 75,000 = 13,25,000: slab tax 78,750; gain 2,00,000 x 20% = 40,000.
    expect(output.normalRateTax).toBe('78750.00');
    expect(output.specialRateTax).toBe('40000.00');
    expect(output.cess).toBe('4750.00');
    expect(output.totalIncome).toBe('1525000.00');
    expect(output.regimeComparison?.find((r) => r.regimeCode === 'NEW')?.taxBeforeInterest).toBe(
      '123500.00',
    );
  });

  it('applies the Rs 1,25,000 exemption then 12.5% to a long-term listed-equity gain (s.112A)', () => {
    const output = run([
      txn('c2', {
        acquisitionDate: '2024-01-01',
        transferDate: '2025-08-01',
        grossConsideration: '600000.00',
        acquisitionCost: '400000.00',
      }),
    ]);
    // Head income is the whole 2,00,000 (s.112A(1) taxes only the part above 1,25,000):
    // 75,000 x 12.5% = 9,375.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('200000.00');
    expect(output.specialRateTax).toBe('9375.00');
  });

  it('grandfathers cost to the 31 January 2018 value for shares bought before 1 February 2018', () => {
    const output = run([
      txn('c3', {
        acquisitionDate: '2016-05-01',
        transferDate: '2025-08-01',
        grossConsideration: '1000000.00',
        acquisitionCost: '200000.00',
        details: { fmv31Jan2018: '700000.00' },
      }),
    ]);
    // Cost becomes min(FMV, consideration) = 7,00,000: gain 3,00,000 - 1,25,000 = 1,75,000.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('300000.00');
  });

  it('blocks a pre-2018 purchase without the 31 January 2018 value', () => {
    expect(() =>
      run([
        txn('c4', {
          acquisitionDate: '2016-05-01',
          transferDate: '2025-08-01',
          grossConsideration: '1000000.00',
          acquisitionCost: '200000.00',
        }),
      ]),
    ).toThrow();
  });

  it('uses the indexed 20% option for old land when it gives the lower tax (s.112 proviso)', () => {
    const output = run([
      txn('c5', {
        assetClass: 'IMMOVABLE_PROPERTY',
        sttAmount: '0.00',
        acquisitionDate: '2018-04-01',
        transferDate: '2025-10-01',
        grossConsideration: '5500000.00',
        acquisitionCost: '4000000.00',
      }),
    ]);
    // Unindexed gain 15,00,000 is in total income (A-081); tax 1,87,500 less relief 1,61,785.71 equals
    // the indexed result: indexed cost 40,00,000 x 376/280 = 53,71,428.57, gain 1,28,571.43 at 20%.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('1500000.00');
    expect(output.specialRateTax).toBe('25714.29');
  });

  it('uses the unindexed 12.5% option when it gives the lower tax', () => {
    const output = run([
      txn('c6', {
        assetClass: 'IMMOVABLE_PROPERTY',
        sttAmount: '0.00',
        acquisitionDate: '2020-06-01',
        transferDate: '2025-10-01',
        grossConsideration: '5000000.00',
        acquisitionCost: '2000000.00',
      }),
    ]);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('3000000.00');
    expect(output.specialRateTax).toBe('375000.00');
  });

  it('replaces the price with the stamp-duty value when it exceeds 110% of the price (s.50C, A-089)', () => {
    const property = (stamp: string) =>
      run([
        txn('c7', {
          assetClass: 'IMMOVABLE_PROPERTY',
          sttAmount: '0.00',
          acquisitionDate: '2020-06-01',
          transferDate: '2025-10-01',
          grossConsideration: '5000000.00',
          acquisitionCost: '2000000.00',
          details: { stampDutyValue: stamp },
        }),
      ]);
    // 60,00,000 > 110% of 50,00,000: the gain is 60,00,000 - 20,00,000.
    expect(property('6000000.00').incomeByHead['CAPITAL_GAINS']).toBe('4000000.00');
    // 54,00,000 is within 110%: the price stands.
    expect(property('5400000.00').incomeByHead['CAPITAL_GAINS']).toBe('3000000.00');
  });

  it('replaces the price of unquoted shares with their fair market value when it is higher (s.50CA, A-089)', () => {
    const shares = (fmv?: string) =>
      run([
        txn('c8', {
          assetClass: 'UNLISTED_SHARES',
          sttAmount: '0.00',
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '1000000.00',
          acquisitionCost: '600000.00',
          details: fmv ? { fmv50CA: fmv } : {},
        }),
      ]);
    expect(shares().incomeByHead['CAPITAL_GAINS']).toBe('400000.00');
    expect(shares('1300000.00').incomeByHead['CAPITAL_GAINS']).toBe('700000.00');
    expect(shares('900000.00').incomeByHead['CAPITAL_GAINS']).toBe('400000.00');
  });

  it('taxes a short-term gain on an unlisted asset at slab rates', () => {
    const output = run([
      txn('c7', {
        assetClass: 'UNLISTED_SHARES',
        sttAmount: '0.00',
        acquisitionDate: '2025-05-01',
        transferDate: '2025-09-01',
        grossConsideration: '500000.00',
        acquisitionCost: '300000.00',
      }),
    ]);
    expect(output.specialRateTax).toBe('0.00');
    // Normal income 13,25,000 + 2,00,000 = 15,25,000: 20,000 + 40,000 + 15% x 3,25,000 = 108,750.
    expect(output.totalIncome).toBe('1525000.00');
    expect(output.normalRateTax).toBe('108750.00');
  });

  it('sets a short-term loss off against a long-term gain before the exemption', () => {
    const output = run([
      txn('c8', {
        acquisitionDate: '2024-01-01',
        transferDate: '2025-08-01',
        grossConsideration: '600000.00',
        acquisitionCost: '400000.00',
      }),
      txn('c9', {
        assetClass: 'UNLISTED_SHARES',
        sttAmount: '0.00',
        acquisitionDate: '2025-05-01',
        transferDate: '2025-09-01',
        grossConsideration: '300000.00',
        acquisitionCost: '400000.00',
      }),
    ]);
    // 2,00,000 long-term gain - 1,00,000 short-term loss = 1,00,000, wholly inside the exemption.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('100000.00');
    expect(output.specialRateTax).toBe('0.00');
  });

  it('uses unused basic exemption against special-rate gains when other income is low', () => {
    const output = run(
      [
        txn('c10', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ],
      false,
    );
    // No other income: the Rs 4,00,000 new-regime exemption covers the whole 2,00,000 gain.
    expect(output.specialRateTax).toBe('0.00');
  });

  it('taxes a virtual digital asset at a flat 30% with no loss set-off or exemption (s.115BBH)', () => {
    const vda = (id: string, gross: string, cost: string) =>
      txn(id, {
        assetClass: 'VDA_CRYPTO',
        sttAmount: '0.00',
        transferExpenses: '10000.00',
        acquisitionDate: '2025-05-01',
        transferDate: '2025-09-01',
        grossConsideration: gross,
        acquisitionCost: cost,
      });
    const gain = run([vda('c13', '500000.00', '300000.00')], false);
    // Expenses are not deducted: 2,00,000 x 30% = 60,000, with no basic-exemption relief.
    expect(gain.incomeByHead['CAPITAL_GAINS']).toBe('200000.00');
    expect(gain.specialRateTax).toBe('60000.00');
    // A loss on another VDA does not reduce the gain, and a listed-equity loss does not either.
    const mixed = run(
      [
        vda('c14', '500000.00', '300000.00'),
        vda('c15', '100000.00', '250000.00'),
        txn('c16', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '100000.00',
          acquisitionCost: '300000.00',
        }),
      ],
      false,
    );
    expect(mixed.incomeByHead['CAPITAL_GAINS']).toBe('200000.00');
    expect(mixed.specialRateTax).toBe('60000.00');
    expect(mixed.selectedRegimeDetail?.capitalGains?.carryForward.shortTerm).toBe('200000.00');
  });

  it('blocks a transfer outside FY 2025-26', () => {
    expect(() =>
      run([
        txn('c11', {
          acquisitionDate: '2023-06-01',
          transferDate: '2026-04-02',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ]),
    ).toThrow();
  });

  it('treats a debt fund bought after 1 April 2023 as short-term at slab rates (s.50AA)', () => {
    const output = run([
      txn('c12', {
        assetClass: 'DEBT_OTHER_MF',
        sttAmount: '0.00',
        acquisitionDate: '2023-06-01',
        transferDate: '2025-10-01',
        grossConsideration: '300000.00',
        acquisitionCost: '200000.00',
      }),
    ]);
    expect(output.specialRateTax).toBe('0.00');
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('100000.00');
  });
});

describe('capital losses carried forward and brought forward (s.74)', () => {
  const bigGain = txn('d1', {
    acquisitionDate: '2024-01-01',
    transferDate: '2025-08-01',
    grossConsideration: '800000.00',
    acquisitionCost: '400000.00',
  });

  it('sets a brought-forward long-term loss off before the s.112A exemption', () => {
    const output = run([bigGain], true, [lossBalance('l1', 'LONG_TERM', 'FY2022-23', '100000.00')]);
    // 4,00,000 - 1,00,000 = 3,00,000; less the 1,25,000 exemption = 1,75,000 x 12.5% = 21,875.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('300000.00');
    expect(output.specialRateTax).toBe('21875.00');
    const detail = output.selectedRegimeDetail?.capitalGains;
    expect(detail?.broughtForward[0]).toMatchObject({ used: '100000.00', remaining: '0.00' });
  });

  it('sets a brought-forward short-term loss off against a short-term gain at 20%', () => {
    const output = run(
      [
        txn('d2', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ],
      true,
      [lossBalance('l2', 'SHORT_TERM', 'FY2023-24', '50000.00')],
    );
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('150000.00');
    expect(output.specialRateTax).toBe('30000.00');
  });

  it('reads a loss entered in the web form (head CAPITAL_GAINS_STCL, type BROUGHT_FORWARD)', () => {
    const formLoss: LossBalance = {
      ...lossBalance('l4', 'BROUGHT_FORWARD', 'FY2023-24', '50000.00'),
      lossHeadCode: 'CAPITAL_GAINS_STCL',
    };
    const output = run(
      [
        txn('d4', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ],
      true,
      [formLoss],
    );
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('150000.00');
    expect(output.specialRateTax).toBe('30000.00');
  });

  it('does not use a long-term loss against a short-term gain', () => {
    const output = run(
      [
        txn('d3', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ],
      true,
      [lossBalance('l3', 'LONG_TERM', 'FY2023-24', '50000.00')],
    );
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('200000.00');
    expect(output.selectedRegimeDetail?.capitalGains?.broughtForward[0]).toMatchObject({
      used: '0.00',
      remaining: '50000.00',
    });
  });

  it('lets a loss older than eight assessment years lapse and says so', () => {
    const output = run([bigGain], true, [lossBalance('l4', 'LONG_TERM', 'FY2016-17', '100000.00')]);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('400000.00');
    expect(output.selectedRegimeDetail?.capitalGains?.broughtForward[0]).toMatchObject({
      lapsed: true,
      used: '0.00',
      remaining: '0.00',
    });
    expect(output.warnings.some((warning) => warning.code === 'CAPITAL_LOSS_LAPSED')).toBe(true);
  });

  it('reports what is still carried forward after a brought-forward loss is used up', () => {
    const output = run([bigGain], true, [lossBalance('l5', 'LONG_TERM', 'FY2023-24', '500000.00')]);
    expect(output.selectedRegimeDetail?.capitalGains?.broughtForward[0]).toMatchObject({
      used: '400000.00',
      remaining: '100000.00',
    });
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('0.00');
  });

  it("reports the year's own unabsorbed loss for carry-forward", () => {
    const output = run([
      txn('d6', {
        assetClass: 'UNLISTED_SHARES',
        sttAmount: '0.00',
        acquisitionDate: '2022-01-01',
        transferDate: '2025-09-01',
        grossConsideration: '300000.00',
        acquisitionCost: '400000.00',
      }),
    ]);
    expect(output.selectedRegimeDetail?.capitalGains?.carryForward).toEqual({
      shortTerm: '0.00',
      longTerm: '100000.00',
    });
    expect(output.warnings.some((warning) => warning.code === 'CAPITAL_LOSS_CARRY_FORWARD')).toBe(
      true,
    );
  });
});

describe('reinvestment exemptions (ss.54, 54F, 54EC; assumptions A-070 to A-072)', () => {
  const house = (details: Record<string, unknown>) =>
    txn('e1', {
      assetClass: 'IMMOVABLE_PROPERTY',
      sttAmount: '0.00',
      acquisitionDate: '2023-09-01',
      transferDate: '2025-10-01',
      grossConsideration: '8000000.00',
      acquisitionCost: '6000000.00',
      details: { propertyKind: 'RESIDENTIAL_HOUSE', exemptionSection: '54', ...details },
    });

  it('s.54 exempts the lower of the gain and the new house cost', () => {
    const output = run([house({ newAssetCost: '1200000.00', newAssetDate: '2026-01-15' })]);
    // Gain 20,00,000 less 12,00,000 reinvested.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('800000.00');
    expect(output.selectedRegimeDetail?.capitalGains?.lines[0]?.exemption).toEqual({
      section: '54',
      amount: '1200000.00',
    });
  });

  it('s.54 exempts the whole gain when the new house costs more, and counts a deposit', () => {
    const full = run([house({ newAssetCost: '2500000.00', newAssetDate: '2026-01-15' })]);
    expect(full.incomeByHead['CAPITAL_GAINS']).toBe('0.00');
    const deposit = run([house({ cgasDeposit: '500000.00' })]);
    expect(deposit.incomeByHead['CAPITAL_GAINS']).toBe('1500000.00');
  });

  it('gives no s.54 exemption for a house bought after the two-year window', () => {
    const output = run([house({ newAssetCost: '1200000.00', newAssetDate: '2028-01-01' })]);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('2000000.00');
  });

  it('allows construction up to three years after the transfer', () => {
    const output = run([
      house({
        newAssetCost: '1200000.00',
        newAssetDate: '2028-09-30',
        newAssetKind: 'CONSTRUCTION',
      }),
    ]);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('800000.00');
  });

  it('s.54F scales the exemption by the share of net consideration reinvested', () => {
    const output = run([
      txn('e2', {
        acquisitionDate: '2023-01-01',
        transferDate: '2025-08-01',
        grossConsideration: '1000000.00',
        acquisitionCost: '400000.00',
        details: {
          exemptionSection: '54F',
          newAssetCost: '500000.00',
          newAssetDate: '2026-01-15',
          ownsOtherHouse: 'false',
        },
      }),
    ]);
    // Gain 6,00,000 x 5,00,000 / 10,00,000 = 3,00,000 exempt; 3,00,000 left less 1,25,000 under s.112A.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('300000.00');
  });

  it('s.54F is refused when other houses are owned and blocked when that is not stated', () => {
    const base = {
      acquisitionDate: '2023-01-01',
      transferDate: '2025-08-01',
      grossConsideration: '1000000.00',
      acquisitionCost: '400000.00',
    };
    const owned = run([
      txn('e3', {
        ...base,
        details: {
          exemptionSection: '54F',
          newAssetCost: '900000.00',
          newAssetDate: '2026-01-15',
          ownsOtherHouse: 'true',
        },
      }),
    ]);
    expect(owned.incomeByHead['CAPITAL_GAINS']).toBe('600000.00');
    expect(() =>
      run([
        txn('e4', {
          ...base,
          details: {
            exemptionSection: '54F',
            newAssetCost: '900000.00',
            newAssetDate: '2026-01-15',
          },
        }),
      ]),
    ).toThrow();
  });

  it('s.54EC is limited to Rs 50 lakh and to land or buildings', () => {
    const land = (details: Record<string, unknown>) =>
      txn('e5', {
        assetClass: 'LAND',
        sttAmount: '0.00',
        acquisitionDate: '2023-09-01',
        transferDate: '2025-10-01',
        grossConsideration: '14000000.00',
        acquisitionCost: '6000000.00',
        details: { exemptionSection: '54EC', ...details },
      });
    const output = run([land({ newAssetCost: '7000000.00', newAssetDate: '2026-02-01' })]);
    // Gain 80,00,000 less the 50,00,000 limit.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('3000000.00');
    const late = run([land({ newAssetCost: '7000000.00', newAssetDate: '2026-06-01' })]);
    expect(late.incomeByHead['CAPITAL_GAINS']).toBe('8000000.00');
    expect(() =>
      run([
        txn('e6', {
          acquisitionDate: '2023-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '1000000.00',
          acquisitionCost: '400000.00',
          details: {
            exemptionSection: '54EC',
            newAssetCost: '500000.00',
            newAssetDate: '2025-09-01',
          },
        }),
      ]),
    ).toThrow();
  });
});

describe('tax interplay with capital gains (assumptions A-074 to A-076)', () => {
  const regime = (output: ReturnType<typeof run>, code: 'OLD' | 'NEW') =>
    output.regimeComparison?.find((entry) => entry.regimeCode === code);

  it('sets a house-property loss off against short-term equity gains in the old regime (s.71(3A))', () => {
    const input = withFyPeriodCode(syntheticInput());
    const output = computeTaxCase(
      syntheticRequest({
        input: {
          ...input,
          incomeItems: [
            {
              id: '00000000-0000-4000-8000-0000000000h1',
              headCode: 'HOUSE_PROPERTY',
              sourceName: 'Self-occupied',
              grossAmount: '0.00',
              exemptAmount: '0.00',
              currencyCode: 'INR',
              details: { propertyType: 'SELF_OCCUPIED', interestOnBorrowedCapital: '200000.00' },
            },
          ],
          capitalTransactions: [
            txn('h2', {
              acquisitionDate: '2025-06-01',
              transferDate: '2025-12-01',
              grossConsideration: '800000.00',
              acquisitionCost: '300000.00',
            }),
          ],
          losses: [],
          deductions: [],
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
    // Old regime: 5,00,000 gain less the 2,00,000 loss = 3,00,000; the 2,50,000 basic exemption is
    // unused by normal income and covers part of it, leaving 50,000 at 20% = 10,000, with cess 10,400.
    expect(regime(output, 'OLD')?.taxBeforeInterest).toBe('10400.00');
    // The new regime allows no such set-off: 5,00,000 less 4,00,000 exemption = 1,00,000 at 20%.
    expect(regime(output, 'NEW')?.taxBeforeInterest).toBe('20800.00');
  });

  it('limits the whole tax, special-rate tax included, to the income above Rs 12,00,000 (s.87A relief)', () => {
    const withSalary = computeTaxCase(
      syntheticRequest({
        input: {
          ...withFyPeriodCode(syntheticInput()),
          incomeItems: [{ ...SALARY, grossAmount: '779441.00' }],
          capitalTransactions: [
            txn('r2', {
              assetClass: 'UNLISTED_SHARES',
              sttAmount: '0.00',
              acquisitionDate: '2022-01-01',
              transferDate: '2025-10-01',
              grossConsideration: '965297.00',
              acquisitionCost: '409518.00',
            }),
          ],
          losses: [],
          deductions: [],
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
    // Total income 12,60,220: slab tax 15,222 and special tax 69,472 against 60,220 of excess income,
    // so the slab tax is relieved in full and 69,472 x 1.04 = 72,250 remains.
    expect(regime(withSalary, 'NEW')?.totalIncome).toBe('1260220.00');
    expect(regime(withSalary, 'NEW')?.taxBeforeInterest).toBe('72250.00');
  });

  it('gives surcharge marginal relief on a mixed income just over Rs 50 lakh', () => {
    const output = run(
      [
        txn('s1', {
          acquisitionDate: '2023-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '5500010.00',
          acquisitionCost: '500000.00',
        }),
      ],
      false,
    );
    // Total income 50,00,010 (the s.112A gain counts in full); tax and surcharge are limited to the
    // tax at 50 lakh plus the 10 above it: (5,59,375 + 10) x 1.04 = 5,81,760.
    expect(regime(output, 'NEW')?.totalIncome).toBe('5000010.00');
    expect(regime(output, 'NEW')?.taxBeforeInterest).toBe('581760.00');
  });
});

describe('use-based exemptions (ss.54B, 54D, 54G; assumptions A-077 to A-079)', () => {
  const land = (overrides: Partial<CapitalTransaction>, details: Record<string, unknown>) =>
    txn('u1', {
      assetClass: 'IMMOVABLE_PROPERTY',
      sttAmount: '0.00',
      acquisitionDate: '2023-09-01',
      transferDate: '2025-10-01',
      grossConsideration: '8000000.00',
      acquisitionCost: '6000000.00',
      ...overrides,
      details,
    });

  it('s.54B exempts a short-term agricultural-land gain up to the cost of the new land', () => {
    const output = run([
      land(
        {
          assetClass: 'LAND',
          acquisitionDate: '2025-05-01',
          transferDate: '2025-09-01',
          grossConsideration: '3000000.00',
          acquisitionCost: '2000000.00',
        },
        {
          exemptionSection: '54B',
          propertyKind: 'AGRICULTURAL_LAND',
          usedForAgriculture: 'true',
          newAssetCost: '600000.00',
          newAssetDate: '2026-03-01',
        },
      ),
    ]);
    // Short-term gain 10,00,000 less 6,00,000 reinvested.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('400000.00');
    expect(output.selectedRegimeDetail?.capitalGains?.lines[0]?.exemption?.section).toBe('54B');
  });

  it('asks whether the land was farmed, and gives nothing when it was not', () => {
    const base = {
      exemptionSection: '54B',
      propertyKind: 'AGRICULTURAL_LAND',
      newAssetCost: '600000.00',
      newAssetDate: '2026-03-01',
    };
    expect(() => run([land({ assetClass: 'LAND' }, base)])).toThrow();
    const notFarmed = run([land({ assetClass: 'LAND' }, { ...base, usedForAgriculture: 'false' })]);
    expect(notFarmed.incomeByHead['CAPITAL_GAINS']).toBe('2000000.00');
    expect(() =>
      run([land({}, { ...base, usedForAgriculture: 'true', propertyKind: 'RESIDENTIAL_HOUSE' })]),
    ).toThrow();
  });

  it('s.54D exempts a long-term gain on industrial land that was compulsorily acquired', () => {
    const output = run([
      land(
        {},
        {
          exemptionSection: '54D',
          propertyKind: 'INDUSTRIAL_UNDERTAKING',
          compulsoryAcquisition: 'true',
          usedForIndustry: 'true',
          newAssetCost: '5000000.00',
          newAssetDate: '2027-06-01',
        },
      ),
    ]);
    // The new land costs more than the 20,00,000 gain, so all of it is exempt.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('0.00');
  });

  it('s.54G counts assets bought a year before and the shifting expenses', () => {
    const details = {
      exemptionSection: '54G',
      propertyKind: 'INDUSTRIAL_UNDERTAKING',
      shiftedFromUrbanArea: 'true',
      newAssetCost: '1200000.00',
      shiftingExpenses: '100000.00',
    };
    const inWindow = run([land({}, { ...details, newAssetDate: '2025-06-01' })]);
    // Gain 20,00,000 less 12,00,000 of assets and 1,00,000 of shifting expenses.
    expect(inWindow.incomeByHead['CAPITAL_GAINS']).toBe('700000.00');
    const tooEarly = run([land({}, { ...details, newAssetDate: '2024-06-01' })]);
    // Bought more than a year before: only the shifting expenses count.
    expect(tooEarly.incomeByHead['CAPITAL_GAINS']).toBe('1900000.00');
  });
});

describe('loss set-off matrix and indexation figures for the return (ITR-2 mapping, A-083)', () => {
  it('reports the gain per bucket before set-off and each loss absorbed', () => {
    const output = run(
      [
        txn('p1', {
          acquisitionDate: '2024-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '600000.00',
          acquisitionCost: '400000.00',
        }),
        txn('p2', {
          assetClass: 'UNLISTED_SHARES',
          sttAmount: '0.00',
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '400000.00',
          acquisitionCost: '500000.00',
        }),
      ],
      true,
      [lossBalance('p3', 'LONG_TERM', 'FY2023-24', '60000.00')],
    );
    const setOff = output.selectedRegimeDetail?.capitalGains?.setOff;
    expect(setOff?.grossByBucket['LTCG_112A']).toBe('200000.00');
    expect(setOff?.currentYearLoss).toEqual({ shortTerm: '100000.00', longTerm: '0.00' });
    // The 1,00,000 short-term loss, then the 60,000 brought-forward long-term loss, both against 112A.
    expect(setOff?.cells).toEqual([
      { source: 'CURRENT_YEAR', lossTerm: 'SHORT_TERM', bucket: 'LTCG_112A', amount: '100000.00' },
      { source: 'BROUGHT_FORWARD', lossTerm: 'LONG_TERM', bucket: 'LTCG_112A', amount: '60000.00' },
    ]);
  });

  it('keeps both options for property bought before the rate change', () => {
    const output = run([
      txn('p4', {
        assetClass: 'IMMOVABLE_PROPERTY',
        sttAmount: '0.00',
        acquisitionDate: '2023-03-01',
        transferDate: '2025-10-01',
        grossConsideration: '5000000.00',
        acquisitionCost: '2000000.00',
      }),
    ]);
    const line = output.selectedRegimeDetail?.capitalGains?.lines[0];
    expect(line?.bucket).toBe('LTCG_112');
    expect(line?.indexation?.chosen).toBe(false);
    expect(line?.indexation?.plainGain).toBe('3000000.00');
  });
});

describe('netting inside a rate category and excess-tax relief (A-081, A-083)', () => {
  it('nets a s.111A loss against s.111A gains before it touches a slab-rate gain', () => {
    const output = run([
      txn('n1', {
        acquisitionDate: '2025-06-01',
        transferDate: '2025-12-01',
        grossConsideration: '300000.00',
        acquisitionCost: '200000.00',
      }),
      txn('n2', {
        acquisitionDate: '2025-06-01',
        transferDate: '2025-12-01',
        grossConsideration: '100000.00',
        acquisitionCost: '150000.00',
      }),
      txn('n3', {
        assetClass: 'UNLISTED_SHARES',
        sttAmount: '0.00',
        acquisitionDate: '2025-06-01',
        transferDate: '2025-12-01',
        grossConsideration: '400000.00',
        acquisitionCost: '300000.00',
      }),
    ]);
    const buckets = output.selectedRegimeDetail?.capitalGains?.buckets ?? [];
    // 1,00,000 less 50,000 stays at 20%; the 1,00,000 slab-rate gain is untouched.
    expect(buckets.find((bucket) => bucket.code === 'STCG_111A')?.gain).toBe('50000.00');
    expect(buckets.find((bucket) => bucket.code === 'STCG_SLAB')?.gain).toBe('100000.00');
    expect(output.selectedRegimeDetail?.capitalGains?.setOff?.cells).toEqual([]);
  });

  it('keeps the unindexed gain in income and gives the saving as relief', () => {
    const output = run([
      txn('n4', {
        assetClass: 'IMMOVABLE_PROPERTY',
        sttAmount: '0.00',
        acquisitionDate: '2018-04-01',
        transferDate: '2025-10-01',
        grossConsideration: '5500000.00',
        acquisitionCost: '4000000.00',
      }),
    ]);
    const line = output.selectedRegimeDetail?.capitalGains?.lines[0];
    expect(line?.bucket).toBe('LTCG_112');
    expect(line?.indexation?.chosen).toBe(true);
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('1500000.00');
    expect(output.specialRateTax).toBe('25714.29');
  });
});

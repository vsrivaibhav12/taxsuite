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
    // Gain 2,00,000 - 1,25,000 exemption = 75,000 x 12.5% = 9,375.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('75000.00');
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
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('175000.00');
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
    // Indexed cost 40,00,000 x 376/280 = 53,71,428.57; indexed gain 1,28,571.43 at 20% = 25,714.29.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('128571.43');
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
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('0.00');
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

  it('blocks a virtual digital asset until s.115BBH is released', () => {
    expect(() =>
      run([
        txn('c13', {
          assetClass: 'VDA_CRYPTO',
          sttAmount: '0.00',
          acquisitionDate: '2025-05-01',
          transferDate: '2025-09-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ]),
    ).toThrow();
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
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('175000.00');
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
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('275000.00');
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

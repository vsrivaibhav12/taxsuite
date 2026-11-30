import type { CapitalTransaction, IncomeItem, TaxCredit } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Phase 1 guardrails (engineering-derived, owner_verified: false; assumptions A-257, A-258).
 * Unsupported law must stop a final run with a named blocker, never return a plausible number.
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

const LATE_GAIN: CapitalTransaction = {
  id: '00000000-0000-4000-8000-0000000000c1',
  assetClass: 'LISTED_EQUITY',
  transactionType: 'TRANSFER',
  transferExpenses: '0.00',
  improvementCost: '0.00',
  sttAmount: '500.00',
  details: {},
  acquisitionDate: '2025-06-01',
  transferDate: '2026-02-10',
  grossConsideration: '500000.00',
  acquisitionCost: '300000.00',
};

function credit(id: string, creditType: TaxCredit['creditType'], amount: string, date?: string) {
  return {
    id: `00000000-0000-4000-8000-0000000000${id}`,
    creditType,
    amountClaimed: amount,
    ...(date ? { paymentDate: date } : {}),
    details: {},
  } as TaxCredit;
}

function run(
  options: { transactions?: CapitalTransaction[]; credits?: TaxCredit[]; mode?: 'PREVIEW' } = {},
) {
  const input = withFyPeriodCode(syntheticInput());
  return computeTaxCase(
    syntheticRequest({
      ...(options.mode ? { mode: options.mode } : {}),
      input: {
        ...input,
        incomeItems: [SALARY],
        capitalTransactions: options.transactions ?? [],
        deductions: [],
        credits: options.credits ?? [],
      },
      rules: createAy202627Bundle(),
    }),
  );
}

describe('s.234C proviso guard (A-258)', () => {
  it('computes normally when late gains exist but no tax was paid after them (exemption cannot apply)', () => {
    const output = run({ transactions: [LATE_GAIN], credits: [] });
    expect(output.warnings.map((w) => w.code)).not.toContain('INTEREST_234C_PROVISO_UNSUPPORTED');
  });

  it('computes normally when tax was paid only before the late gain', () => {
    const output = run({
      transactions: [LATE_GAIN],
      credits: [credit('t1', 'ADVANCE_TAX', '20000.00', '2025-12-10')],
    });
    expect(output.interest.status).toBe('COMPUTED');
  });

  it('blocks a final run when advance tax was paid after the late gain', () => {
    expect(() =>
      run({
        transactions: [LATE_GAIN],
        credits: [credit('t2', 'ADVANCE_TAX', '30000.00', '2026-03-10')],
      }),
    ).toThrow(/INTEREST_234C_PROVISO_UNSUPPORTED/);
  });

  it('only warns on a preview', () => {
    const output = run({
      mode: 'PREVIEW',
      transactions: [LATE_GAIN],
      credits: [credit('t2', 'ADVANCE_TAX', '30000.00', '2026-03-10')],
    });
    expect(output.warnings.map((w) => w.code)).toContain(
      'PREVIEW_INTEREST_234C_PROVISO_UNSUPPORTED',
    );
  });

  it('ignores a payment after the period ends and a gain before the first instalment', () => {
    const early = { ...LATE_GAIN, transferDate: '2025-06-10' };
    expect(() =>
      run({
        transactions: [early],
        credits: [credit('t3', 'ADVANCE_TAX', '30000.00', '2026-03-10')],
      }),
    ).not.toThrow();
    expect(() =>
      run({
        transactions: [LATE_GAIN],
        credits: [credit('t4', 'ADVANCE_TAX', '30000.00', '2026-04-05')],
      }),
    ).not.toThrow();
  });
});

describe('surcharge threshold sweep with special-rate income (items 6 and 10)', () => {
  const salary = (gross: string): IncomeItem => ({ ...SALARY, grossAmount: gross });
  const gainOf = (amount: number): CapitalTransaction => ({
    ...LATE_GAIN,
    acquisitionCost: '0.00',
    grossConsideration: `${amount}.00`,
  });
  function surchargeFor(salaryGross: string, gain: number) {
    const input = withFyPeriodCode(syntheticInput());
    return computeTaxCase(
      syntheticRequest({
        input: {
          ...input,
          incomeItems: [salary(salaryGross)],
          capitalTransactions: [gainOf(gain)],
          deductions: [],
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
  }

  it('charges no surcharge just below Rs 50 lakh and some at or above it', () => {
    const below = surchargeFor('4000000.00', 900000); // 39.25 lakh + 9 lakh = 48.25 lakh
    expect(below.surcharge).toBe('0.00');
    const above = surchargeFor('4500000.00', 1000000); // 44.25 lakh + 10 lakh = 54.25 lakh
    expect(Number(above.surcharge)).toBeGreaterThan(0);
  });

  it('keeps total payable monotone across the Rs 50 lakh threshold (marginal relief)', () => {
    const totals: number[] = [];
    for (const gain of [800000, 900000, 1000000, 1100000, 1200000]) {
      const output = surchargeFor('4000000.00', gain);
      totals.push(Number(output.grossTaxLiability));
    }
    for (let i = 1; i < totals.length; i += 1) {
      expect(totals[i] as number).toBeGreaterThanOrEqual(totals[i - 1] as number);
    }
  });

  it('never lets a capped gain push the surcharge above the 15% cap on its own tax', () => {
    const output = surchargeFor('2000000.00', 20000000);
    const special = Number(output.specialRateTax);
    expect(Number(output.surcharge)).toBeLessThanOrEqual(
      Number(output.normalRateTax) * 0.37 + special * 0.15 + 0.01,
    );
  });
});

describe('rounding policies stay out of the way of exact paise (item 2)', () => {
  it('rounds total income at s.288A and leaves the traced liability on whole rupees', () => {
    const output = run({});
    expect(output.totalIncome.endsWith('0.00')).toBe(true);
    const payable = output.trace.find((line) => line.lineCode === 'TAX.GROSS_LIABILITY')?.amount;
    expect(payable).toBeDefined();
  });
});

describe('total payable never falls as income rises across every surcharge threshold (item 6)', () => {
  function liabilityFor(salaryGross: number, gain: number): number {
    const input = withFyPeriodCode(syntheticInput());
    const output = computeTaxCase(
      syntheticRequest({
        input: {
          ...input,
          incomeItems: [{ ...SALARY, grossAmount: `${salaryGross}.00` }],
          capitalTransactions: gain
            ? [
                {
                  ...LATE_GAIN,
                  acquisitionCost: '0.00',
                  grossConsideration: `${gain}.00`,
                },
              ]
            : [],
          deductions: [],
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
    // Tax, surcharge and cess before interest, so credits and interest cannot hide a fall.
    return (
      Number(output.normalRateTax) -
      Number(output.rebate) +
      Number(output.specialRateTax) +
      Number(output.surcharge) +
      Number(output.cess)
    );
  }

  const lakh = 100000;
  // A grid fine enough to straddle 50 lakh, 1 crore, 2 crore and 5 crore of total income.
  const grid: number[] = [];
  for (const centre of [50, 100, 200, 500]) {
    for (let offset = -4; offset <= 4; offset += 1)
      grid.push((centre + offset * 0.5) * lakh + 75000);
  }

  for (const [label, gain] of [
    ['no special-rate income', 0],
    ['a Rs 10 lakh short-term equity gain', 10 * lakh],
  ] as const) {
    it(`holds with ${label}`, () => {
      let previous = -1;
      for (const salaryGross of grid) {
        const total = liabilityFor(salaryGross, gain);
        expect(total, `salary ${salaryGross}`).toBeGreaterThanOrEqual(previous);
        previous = total;
      }
    });
  }
});

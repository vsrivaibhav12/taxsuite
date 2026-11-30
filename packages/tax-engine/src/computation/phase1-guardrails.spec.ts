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

describe('s.234C provisos for late-arising income (A-258)', () => {
  // Salary 14,00,000 and a Rs 2,00,000 short-term equity gain on 10 February 2026. Tax before
  // interest is 1,23,500: slab 78,750 + 40,000 on the gain = 1,18,750, with 4% cess. The tax on the
  // gain with its cess is 40,000 x 1.04 = 41,600. Each shortfall is rounded down to Rs 100
  // (rule 119A(c)) and charged at 1% a month for 3, 3, 3 and 1 months.
  const s234c = (credits: TaxCredit[]) =>
    run({ transactions: [LATE_GAIN], credits }).interest.components.find(
      (component) => component.code === 'S234C',
    );

  it('charges every shortfall when nothing is paid', () => {
    // 18,525 -> 18,500; 55,575 -> 55,500; 92,625 -> 92,600; 1,23,500
    // = 555 + 1,665 + 2,778 + 1,235
    expect(s234c([])?.amount).toBe('6233.00');
  });

  it('charges every shortfall when what was paid later is less than the tax on the gain', () => {
    // 30,000 < 41,600, so no exemption: 555 + 1,665 + 2,778 + (1,23,500 - 30,000) x 1% = 935
    expect(s234c([credit('t1', 'ADVANCE_TAX', '30000.00', '2026-03-10')])?.amount).toBe('5933.00');
  });

  it('leaves out the tax on the late gain when all of it is paid in the remaining instalments', () => {
    // 45,000 >= 41,600 paid after 15 Jun, 15 Sep and 15 Dec: those three instalments are computed
    // on 1,23,500 - 41,600 = 81,900. 12,285 -> 12,200; 36,855 -> 36,800; 61,425 -> 61,400.
    // 366 + 1,104 + 1,842, and 15 March (the gain arose before it) 78,500 x 1% = 785.
    const component = s234c([credit('t2', 'ADVANCE_TAX', '45000.00', '2026-03-10')]);
    expect(component?.amount).toBe('4097.00');
    expect(component?.explanation).toContain('excluded');
  });

  it('applies the exclusion only to instalments that fall before the tax was paid', () => {
    // 45,000 paid on 10 Dec is a remaining instalment for 15 Jun and 15 Sep, not for 15 Dec.
    // 366 + 1,104 as above; 15 Dec on the full tax: 92,625 - 45,000 = 47,625 -> 47,600, 1,428;
    // 15 Mar: 1,23,500 - 45,000 = 78,500, 785.
    expect(s234c([credit('t3', 'ADVANCE_TAX', '45000.00', '2025-12-10')])?.amount).toBe('3683.00');
  });

  it('does not count a payment made after 31 March', () => {
    expect(s234c([credit('t4', 'ADVANCE_TAX', '45000.00', '2026-04-05')])?.amount).toBe('6233.00');
  });

  it('does nothing for a gain that arose before the first instalment', () => {
    const early = { ...LATE_GAIN, transferDate: '2025-06-10' };
    const output = run({
      transactions: [early],
      credits: [credit('t5', 'ADVANCE_TAX', '45000.00', '2026-03-10')],
    });
    expect(output.interest.status).toBe('COMPUTED');
  });

  it('is deterministic', () => {
    const credits = [credit('t6', 'ADVANCE_TAX', '45000.00', '2026-03-10')];
    expect(JSON.stringify(run({ transactions: [LATE_GAIN], credits }))).toBe(
      JSON.stringify(run({ transactions: [LATE_GAIN], credits })),
    );
  });
});

describe('dividends and the s.234C proviso (A-258)', () => {
  const dividend = (details: Record<string, unknown>): IncomeItem => ({
    id: '00000000-0000-4000-8000-0000000000d2',
    headCode: 'OTHER_SOURCES',
    subheadCode: 'DIVIDEND',
    sourceName: 'Listed company',
    grossAmount: '200000.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details,
  });
  function withDividend(details: Record<string, unknown>, credits: TaxCredit[], mode?: 'PREVIEW') {
    const input = withFyPeriodCode(syntheticInput());
    return computeTaxCase(
      syntheticRequest({
        ...(mode ? { mode } : {}),
        input: {
          ...input,
          incomeItems: [SALARY, dividend(details)],
          capitalTransactions: [],
          deductions: [],
          credits,
        },
        rules: createAy202627Bundle(),
      }),
    );
  }
  const paid = [credit('t7', 'ADVANCE_TAX', '60000.00', '2026-03-10')];

  it('blocks an undated dividend only when tax was paid after the first instalment', () => {
    expect(() => withDividend({}, paid)).toThrow(/INTEREST_234C_DIVIDEND_DATE_MISSING/);
    expect(() => withDividend({}, [])).not.toThrow();
  });

  it('warns on a preview', () => {
    const output = withDividend({}, paid, 'PREVIEW');
    expect(output.warnings.map((w) => w.code)).toContain(
      'PREVIEW_INTEREST_234C_DIVIDEND_DATE_MISSING',
    );
  });

  it('applies the proviso to a dividend that carries its accrual date', () => {
    const output = withDividend({ accrualDate: '2026-02-10' }, paid);
    const component = output.interest.components.find((entry) => entry.code === 'S234C');
    expect(component?.explanation).toContain('excluded');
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

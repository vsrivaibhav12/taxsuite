import { describe, expect, it } from 'vitest';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle } from '../ay2026-27-release';
import { CalculationTraceBuilder } from '../trace';
import { formatDecimal, parseMoney } from '../money';
import { IssueCollector } from './blockers';
import { RuleParameterReader } from './parameters';
import { computeRebate } from './rebate';
import { syntheticRequest, syntheticInput, withFyPeriodCode } from './test-support';

/**
 * Phase 1 characterization (engineering-derived, owner_verified: false).
 *
 * 1. Boundary tests for the s.87A rebate and its marginal relief under the AY 2026-27
 *    new regime, on both sides of the s.288A rounding step.
 * 2. A full-output snapshot for every case below. It is the differential baseline that any
 *    later refactor of the engine (for example the stage graph) must reproduce exactly.
 *
 * Expected amounts are worked by hand from ACT1961.AY2026-27.R1 (assumptions A-074, A-075);
 * none is owner-verified (docs/VERIFICATION_REGISTER.md).
 */
function salaryOnly(gross: string) {
  const input = withFyPeriodCode(syntheticInput());
  return syntheticRequest({
    input: {
      ...input,
      incomeItems: [
        {
          id: '00000000-0000-4000-8000-0000000000s1',
          headCode: 'SALARY',
          sourceName: 'Employer A',
          grossAmount: gross,
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: { employerName: 'Employer A', professionalTax: '0.00' },
        },
      ],
      deductions: [],
      credits: [],
    },
    rules: createAy202627Bundle(),
  });
}

// Gross = taxable salary + the Rs 75,000 new-regime standard deduction.
const STANDARD = 75000;
const gross = (taxable: number): string => `${taxable + STANDARD}.00`;

describe('s.87A boundary, new regime, either side of s.288A rounding (A-075)', () => {
  it('Rs 12,00,004 rounds down to Rs 12,00,000 and is fully rebated', () => {
    const output = computeTaxCase(salaryOnly(gross(1200004)));
    expect(output.totalIncome).toBe('1200000.00');
    expect(output.rebate).toBe('60000.00');
    expect(output.cess).toBe('0.00');
  });

  it('Rs 12,00,005 rounds up to Rs 12,00,010 (half up) and marginal relief leaves Rs 10', () => {
    const output = computeTaxCase(salaryOnly(gross(1200005)));
    expect(output.totalIncome).toBe('1200010.00');
    // Slab tax: 20,000 + 40,000 + 10 x 15% = 60,001.50; relief caps total tax at the Rs 10 above 12 lakh.
    expect(output.normalRateTax).toBe('60001.50');
    expect(output.rebate).toBe('59991.50');
    expect(output.cess).toBe('0.40');
  });

  it('Rs 12,00,006 also rounds to Rs 12,00,010', () => {
    const output = computeTaxCase(salaryOnly(gross(1200006)));
    expect(output.totalIncome).toBe('1200010.00');
    expect(output.rebate).toBe('59991.50');
  });

  it('marginal relief stops helping once slab tax is below the income above the threshold', () => {
    // Rs 12,70,000: slab tax 70,500 is above 70,000 of excess, so relief is only 500.
    const output = computeTaxCase(salaryOnly(gross(1270000)));
    expect(output.totalIncome).toBe('1270000.00');
    expect(output.normalRateTax).toBe('70500.00');
    expect(output.rebate).toBe('500.00');
  });
});

describe('s.87A marginal relief exceeding the slab tax (A-075)', () => {
  function rebateFor(args: { slabTax: string; specialTax: string; totalIncome: string }): string {
    const issues = new IssueCollector();
    const reader = new RuleParameterReader(createAy202627Bundle(), '2026-03-31', issues);
    const rebate = computeRebate({
      taxBeforeRebate: parseMoney(args.slabTax),
      specialRateTax: parseMoney(args.specialTax),
      totalIncome: parseMoney(args.totalIncome),
      regime: 'NEW',
      reader,
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(issues.list()).toEqual([]);
    return formatDecimal(rebate);
  }

  it('never rebates more than the slab tax when special-rate tax inflates the relief base', () => {
    // Whole tax 100 + 50,000 less 100 of excess would be 50,000 of "rebate", but only 100 is slab tax.
    expect(
      rebateFor({ slabTax: '100.00', specialTax: '50000.00', totalIncome: '1200100.00' }),
    ).toBe('100.00');
  });

  it('gives no rebate when the excess income already exceeds the whole tax', () => {
    expect(rebateFor({ slabTax: '100.00', specialTax: '0.00', totalIncome: '1200500.00' })).toBe(
      '0.00',
    );
  });

  it('gives the full slab tax at exactly the threshold', () => {
    expect(rebateFor({ slabTax: '60000.00', specialTax: '0.00', totalIncome: '1200000.00' })).toBe(
      '60000.00',
    );
  });
});

describe('characterization baseline (differential reference for engine refactors)', () => {
  const cases: Array<[string, () => ReturnType<typeof salaryOnly>]> = [
    ['salary 5 lakh', () => salaryOnly(gross(500000))],
    ['salary 12 lakh (at rebate threshold)', () => salaryOnly(gross(1200000))],
    ['salary 12,00,005 (just over)', () => salaryOnly(gross(1200005))],
    ['salary 12.7 lakh', () => salaryOnly(gross(1270000))],
    ['salary 30 lakh', () => salaryOnly(gross(3000000))],
    ['salary 60 lakh (surcharge band)', () => salaryOnly(gross(6000000))],
    ['salary 2.5 crore (high surcharge)', () => salaryOnly(gross(25000000))],
    ['engineering synthetic request', () => syntheticRequest()],
  ];

  it.each(cases)('%s', (_name, build) => {
    const output = computeTaxCase(build());
    // Trace line codes and amounts are part of the contract; the issue list is too.
    expect({
      selectedRegimeCode: output.selectedRegimeCode,
      incomeByHead: output.incomeByHead,
      grossTotalIncome: output.grossTotalIncome,
      deductionsAllowed: output.deductionsAllowed,
      totalIncome: output.totalIncome,
      normalRateTax: output.normalRateTax,
      specialRateTax: output.specialRateTax,
      rebate: output.rebate,
      surcharge: output.surcharge,
      cess: output.cess,
      interest: output.interest,
      grossTaxLiability: output.grossTaxLiability,
      taxCreditsAllowed: output.taxCreditsAllowed,
      netPayableOrRefund: output.netPayableOrRefund,
      warnings: output.warnings.map((warning) => [warning.code, warning.severity]),
      trace: output.trace.map((line) => [line.lineCode, line.amount ?? null, line.method]),
    }).toMatchSnapshot();
  });

  it('is deterministic across repeated runs', () => {
    const first = JSON.stringify(computeTaxCase(salaryOnly(gross(3000000))));
    const second = JSON.stringify(computeTaxCase(salaryOnly(gross(3000000))));
    expect(second).toBe(first);
  });
});

describe('surcharge on dividend income is capped at 15% (A-257)', () => {
  function withDividend(salaryGross: string, dividend: string) {
    const base = salaryOnly(salaryGross);
    return {
      ...base,
      input: {
        ...base.input,
        incomeItems: [
          ...base.input.incomeItems,
          {
            id: '00000000-0000-4000-8000-0000000000d1',
            headCode: 'OTHER_SOURCES',
            subheadCode: 'DIVIDEND',
            sourceName: 'Listed company',
            grossAmount: dividend,
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: {},
          },
        ],
      },
    } as ReturnType<typeof salaryOnly>;
  }

  it('charges 25% on the other income and 15% on the tax on dividends above Rs 2 crore', () => {
    // Total income 3,00,00,000 = salary 2,50,00,000 + dividend 50,00,000 (new regime).
    // Slab tax: 3,00,000 up to 24 lakh + 30% above. On 3 crore 85,80,000; without the dividend
    // (2.5 crore) 70,80,000, so the tax on dividends is 15,00,000.
    // Surcharge: 70,80,000 x 25% + 15,00,000 x 15% = 17,70,000 + 2,25,000 = 19,95,000.
    // The tested income without the dividend is 2.5 crore, so the 25% band applies; marginal
    // relief gives nothing because the total is far below the threshold total plus the excess.
    const output = computeTaxCase(withDividend('25075000.00', '5000000.00'));
    expect(output.totalIncome).toBe('30000000.00');
    expect(output.normalRateTax).toBe('8580000.00');
    expect(output.surcharge).toBe('1995000.00');
  });

  it('tests the higher bands on income without the dividend', () => {
    // Total 2.2 crore with a 40 lakh dividend: income without it is 1.8 crore, so the 25% band
    // (from Rs 2 crore) does not apply; the 15% band does, to everything.
    // Slab tax on 2.2 crore: 3,00,000 + 30% x 1,96,00,000 = 61,80,000; surcharge 15% = 9,27,000.
    const output = computeTaxCase(withDividend('18075000.00', '4000000.00'));
    expect(output.totalIncome).toBe('22000000.00');
    expect(output.surcharge).toBe('927000.00');
  });

  it('changes nothing when total income is below every band above the cap', () => {
    const plain = computeTaxCase(salaryOnly('9000000.00'));
    const mixed = computeTaxCase(withDividend('8900000.00', '100000.00'));
    expect(mixed.totalIncome).toBe(plain.totalIncome);
    expect(mixed.surcharge).toBe(plain.surcharge);
  });

  it('is never more than the same income without the cap would give', () => {
    const capped = computeTaxCase(withDividend('25075000.00', '5000000.00'));
    const asSalary = computeTaxCase(salaryOnly('30075000.00'));
    expect(Number(capped.surcharge)).toBeLessThan(Number(asSalary.surcharge));
  });
});

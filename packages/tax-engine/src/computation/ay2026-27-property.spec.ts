import { describe, expect, it } from 'vitest';
import type {
  DeductionClaim,
  IncomeItem,
  TaxCaseInput,
  TaxComputationOutput,
  TaxCredit,
  TaxElection,
} from '@taxsuite/domain';
import { computeTaxCase } from '../compute';
import { AY2026_27_RELEASE_CODE, createAy202627Bundle } from '../ay2026-27-release';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Deterministic property tests for ACT1961.AY2026-27.R1. These cases are
 * generated from a fixed seed and use only supported salary, other-source,
 * deduction, credit and house-property inputs. They test mechanism invariants;
 * they are not owner-verified expected tax results.
 */

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function id(suffix: string): string {
  return `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;
}

function rupees(next: () => number, minimum: number, maximum: number): string {
  return `${minimum + Math.floor(next() * (maximum - minimum + 1))}.00`;
}

function chance(next: () => number, percent: number): boolean {
  return next() * 100 < percent;
}

interface GeneratedCase {
  input: TaxCaseInput;
  salary: string;
}

function generatedCase(next: () => number, index: number, salaryOverride?: string): GeneratedCase {
  const salary = salaryOverride ?? rupees(next, 0, 5_000_000);
  const incomeItems: IncomeItem[] = [
    {
      id: id(`s${index}`),
      headCode: 'SALARY',
      sourceName: 'Synthetic Employer',
      grossAmount: salary,
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {
        employerName: 'Synthetic Employer',
        professionalTax: rupees(next, 0, 5_000),
      },
    },
    {
      id: id(`b${index}`),
      headCode: 'OTHER_SOURCES',
      subheadCode: 'BANK_INTEREST',
      sourceName: 'Synthetic Bank',
      grossAmount: rupees(next, 0, 150_000),
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {},
    },
  ];

  if (chance(next, 50)) {
    incomeItems.push({
      id: id(`f${index}`),
      headCode: 'OTHER_SOURCES',
      subheadCode: 'FIXED_DEPOSIT_INTEREST',
      sourceName: 'Synthetic Bank',
      grossAmount: rupees(next, 0, 100_000),
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {},
    });
  }

  const propertyRoll = next();
  if (propertyRoll < 0.35) {
    incomeItems.push({
      id: id(`h${index}`),
      headCode: 'HOUSE_PROPERTY',
      sourceName: 'Synthetic Let-out Property',
      grossAmount: rupees(next, 0, 600_000),
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {
        propertyType: 'LET_OUT',
        localTaxes: rupees(next, 0, 60_000),
        interestOnBorrowedCapital: rupees(next, 0, 500_000),
      },
    });
  } else if (propertyRoll < 0.65) {
    incomeItems.push({
      id: id(`h${index}`),
      headCode: 'HOUSE_PROPERTY',
      sourceName: 'Synthetic Self-occupied Property',
      grossAmount: '0.00',
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: {
        propertyType: 'SELF_OCCUPIED',
        interestOnBorrowedCapital: rupees(next, 0, 300_000),
      },
    });
  }

  const deductions: DeductionClaim[] = [];
  const addDeduction = (suffix: string, provisionCode: string, maximum: number): void => {
    const amount = rupees(next, 0, maximum);
    if (amount !== '0.00') {
      deductions.push({
        id: id(suffix),
        provisionCode,
        claimedAmount: amount,
        evidenceStatus: 'SUPPORTED',
        details: {},
      });
    }
  };
  addDeduction(`c${index}`, '80C', 200_000);
  addDeduction(`d${index}`, '80D', 60_000);
  addDeduction(`t${index}`, '80TTA', 30_000);

  const credits: TaxCredit[] = [];
  const tds = rupees(next, 0, 500_000);
  if (tds !== '0.00') {
    credits.push({
      id: id(`r${index}`),
      creditType: 'TDS',
      amountClaimed: tds,
      details: {},
    });
  }

  const elections: TaxElection[] = [];
  const electionRoll = next();
  if (electionRoll < 0.25) {
    elections.push({
      id: id(`e${index}`),
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'OLD_REGIME',
    });
  } else if (electionRoll < 0.5) {
    elections.push({
      id: id(`e${index}`),
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'NEW_REGIME',
    });
  }

  const base = withFyPeriodCode(syntheticInput());
  return {
    salary,
    input: {
      ...base,
      incomeItems,
      deductions,
      credits,
      elections,
      capitalTransactions: [],
      losses: [],
    },
  };
}

function compute(input: TaxCaseInput): TaxComputationOutput {
  return computeTaxCase(
    syntheticRequest({
      input,
      rules: createAy202627Bundle(),
      computedAt: '2026-07-28T10:00:00Z',
    }),
  );
}

function decimal(value: string | undefined, field: string): Decimal {
  if (value === undefined) throw new Error(`${field} is absent`);
  return parseMoney(value, field);
}

function selected(output: TaxComputationOutput) {
  const entry = output.regimeComparison?.find(
    (candidate) => candidate.regimeCode === output.selectedRegimeCode,
  );
  if (!entry) throw new Error('selected regime is missing from the comparison');
  return entry;
}

function expectReconciled(output: TaxComputationOutput): void {
  expect(output.ruleRelease.releaseCode).toBe(AY2026_27_RELEASE_CODE);
  expect(output.regimeComparison?.map((entry) => entry.regimeCode)).toEqual(['OLD', 'NEW']);
  expect(output.regimeComparison?.filter((entry) => entry.applied)).toHaveLength(1);

  const applied = selected(output);
  expect(applied.totalIncome).toBe(output.totalIncome);
  expect(decimal(output.totalIncome, 'totalIncome').mod(10).isZero()).toBe(true);
  expect(decimal(output.deductionsAllowed, 'deductionsAllowed').gte(0)).toBe(true);
  expect(
    decimal(output.totalIncome, 'totalIncome')
      .minus(decimal(output.grossTotalIncome, 'gti'))
      .lte(5),
  ).toBe(true);

  const normalTax = decimal(output.normalRateTax, 'normalRateTax');
  const rebate = decimal(output.rebate, 'rebate');
  const surcharge = decimal(output.surcharge, 'surcharge');
  const cess = decimal(output.cess, 'cess');
  expect(normalTax.gte(0)).toBe(true);
  expect(rebate.gte(0)).toBe(true);
  expect(rebate.lte(normalTax)).toBe(true);
  expect(surcharge.gte(0)).toBe(true);
  expect(cess.gte(0)).toBe(true);

  const unroundedLiability = normalTax.minus(rebate).plus(surcharge).plus(cess);
  expect(
    unroundedLiability.minus(decimal(applied.taxBeforeInterest, 'taxBeforeInterest')).abs().lte(5),
  ).toBe(true);
  const cessBase = normalTax.minus(rebate).plus(surcharge);
  expect(cess.minus(cessBase.times('0.04')).abs().lte('0.01')).toBe(true);

  expect(output.interest.status).toBe('COMPUTED');
  const grossLiability = decimal(output.grossTaxLiability, 'grossTaxLiability');
  const credits = decimal(output.taxCreditsAllowed, 'taxCreditsAllowed');
  const net = decimal(output.netPayableOrRefund, 'netPayableOrRefund');
  expect(grossLiability.minus(credits).minus(net).abs().lte(5)).toBe(true);
}

describe(`${AY2026_27_RELEASE_CODE} deterministic property checks`, () => {
  it('reconciles 200 generated supported cases and is byte-deterministic', () => {
    const next = lcg(20261127);
    for (let index = 0; index < 200; index += 1) {
      const { input } = generatedCase(next, index);
      const first = compute(input);
      const second = compute(input);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      expectReconciled(first);
    }
  }, 15000);

  it('does not reduce tax before interest when salary rises by Rs 1,000', () => {
    const next = lcg(20261128);
    for (let index = 0; index < 100; index += 1) {
      const salary = 100_000 + Math.floor(next() * 4_800_000);
      const lower = generatedCase(next, index, `${salary}.00`);
      const higherInput: TaxCaseInput = {
        ...lower.input,
        incomeItems: lower.input.incomeItems.map((item) =>
          item.headCode === 'SALARY' ? { ...item, grossAmount: `${salary + 1_000}.00` } : item,
        ),
      };
      const lowerTax = decimal(selected(compute(lower.input)).taxBeforeInterest, 'lower tax');
      const higherTax = decimal(selected(compute(higherInput)).taxBeforeInterest, 'higher tax');
      expect(higherTax.gte(lowerTax)).toBe(true);
    }
  });

  it('keeps generated amounts exact decimal strings rather than binary floats', () => {
    const next = lcg(20261129);
    const { input } = generatedCase(next, 999, '1234567.89');
    const output = compute(input);
    const serialized = JSON.stringify(output);
    expect(serialized).not.toMatch(/NaN|Infinity/);
    expect(formatDecimal(decimal(output.totalIncome, 'totalIncome'))).toBe(output.totalIncome);
  });
});

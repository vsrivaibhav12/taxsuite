import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { IssueCollector } from '../computation/blockers';
import { RuleParameterReader } from '../computation/parameters';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from '../computation/test-support';
import { buildNormalTaxChain } from './tax-chain';

/**
 * Differential test (item 1): the graph chain must agree with computeTaxCase, to the paisa,
 * for every salary-only income below. Expected values come from the engine, not from the graph.
 */
function engineFor(gross: string) {
  const input = withFyPeriodCode(syntheticInput());
  return computeTaxCase(
    syntheticRequest({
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
    }),
  );
}

const reader = () =>
  new RuleParameterReader(createAy202627Bundle(), '2026-03-31', new IssueCollector());

const SALARIES = [
  '300000.00',
  '775000.00',
  '1275000.00',
  '1275005.00',
  '1300000.00',
  '1345000.00',
  '1600000.00',
  '2500000.00',
  '5100000.00',
  '5200000.00',
  '10100000.00',
  '20100000.00',
  '25000000.00',
];

describe('normal-rate tax chain agrees with computeTaxCase', () => {
  it.each(SALARIES)('salary %s', (gross) => {
    const output = engineFor(gross);
    const graph = buildNormalTaxChain({
      reader: reader(),
      regime: output.selectedRegimeCode,
      totalIncome: output.totalIncome,
    });
    const { values } = graph.evaluate();
    expect(values['slabTax']).toBe(output.normalRateTax);
    expect(values['rebate']).toBe(output.rebate);
    expect(values['surcharge']).toBe(output.surcharge);
    expect(values['cess']).toBe(output.cess);
  });

  it('reuses unchanged stages on a live edit and still matches the engine', () => {
    const before = engineFor('1300000.00');
    const after = engineFor('1345000.00');
    const graph = buildNormalTaxChain({
      reader: reader(),
      regime: before.selectedRegimeCode,
      totalIncome: before.totalIncome,
    });
    const first = graph.evaluate();
    const second = graph.reevaluate(first, { totalIncome: after.totalIncome });
    expect(second.values['slabTax']).toBe(after.normalRateTax);
    expect(second.values['rebate']).toBe(after.rebate);
    // Re-entering the same income recomputes nothing.
    const third = graph.reevaluate(second, { totalIncome: after.totalIncome });
    expect(third.computed).toEqual([]);
  });
});

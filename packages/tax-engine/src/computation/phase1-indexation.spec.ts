import type { CapitalTransaction, IncomeItem } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Item 9: the pre-23 July 2024 property dual calculation (A-065, A-081). Engineering-derived,
 * owner_verified: false. The relief is a saving on tax, never a loss and never a carry-forward.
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

function property(overrides: Partial<CapitalTransaction>): CapitalTransaction {
  return {
    id: '00000000-0000-4000-8000-0000000000c9',
    assetClass: 'IMMOVABLE_PROPERTY',
    transactionType: 'TRANSFER',
    transferExpenses: '0.00',
    improvementCost: '0.00',
    sttAmount: '0.00',
    details: {},
    ...overrides,
  };
}

function run(transaction: CapitalTransaction) {
  const input = withFyPeriodCode(syntheticInput());
  return computeTaxCase(
    syntheticRequest({
      input: {
        ...input,
        incomeItems: [SALARY],
        capitalTransactions: [transaction],
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    }),
  );
}

describe('indexed versus unindexed property gain (item 9)', () => {
  // Bought 2018-04-01 for 40,00,000, sold 2025-10-01: CII 376/280, indexed cost 53,71,428.57.
  const OLD = { acquisitionDate: '2018-04-01', transferDate: '2025-10-01' };

  it('gives the whole tax as relief when indexation turns the gain into a loss, and no loss results', () => {
    const output = run(
      property({ ...OLD, grossConsideration: '5000000.00', acquisitionCost: '4000000.00' }),
    );
    // Unindexed gain 10,00,000 stays in total income; the indexed option shows a 3,71,428.57 loss,
    // so tax is nil: the relief equals the whole 12.5% tax and cannot go further.
    expect(output.incomeByHead['CAPITAL_GAINS']).toBe('1000000.00');
    expect(output.specialRateTax).toBe('0.00');
    expect(Number(output.specialRateTax)).toBeGreaterThanOrEqual(0);
    // Nothing is created for carry-forward: the working shows no loss at all.
    expect(output.warnings.map((w) => w.code)).not.toContain('CAPITAL_LOSS_CARRIED_FORWARD');
    expect(JSON.stringify(output.trace)).not.toMatch(/carry.?forward/i);
  });

  it('shows both calculations in the working note', () => {
    const output = run(
      property({ ...OLD, grossConsideration: '5500000.00', acquisitionCost: '4000000.00' }),
    );
    const note = output.trace
      .filter(
        (line) => /indexed/i.test(line.method ?? '') || /indexed/i.test(line.explanation ?? ''),
      )
      .map((line) => `${line.method} ${line.explanation}`)
      .join(' ');
    expect(note).toContain('indexed');
    expect(note).toContain('376.00/280.00');
  });

  it('gives no relief for a short-term property gain: it is taxed at slab rates with no indexed option', () => {
    const output = run(
      property({
        acquisitionDate: '2024-08-01',
        transferDate: '2025-10-01',
        grossConsideration: '6000000.00',
        acquisitionCost: '4000000.00',
      }),
    );
    // Held 14 months, so short-term: no special-rate tax and so nothing for relief to reduce.
    expect(output.specialRateTax).toBe('0.00');
    expect(JSON.stringify(output.trace)).not.toMatch(/excess-tax relief/);
  });

  it('never lets the relief take special-rate tax below zero or above the unrelieved tax', () => {
    for (const price of ['4500000.00', '5000000.00', '5500000.00', '7000000.00', '9000000.00']) {
      const output = run(
        property({ ...OLD, grossConsideration: price, acquisitionCost: '4000000.00' }),
      );
      const unrelieved = (Number(price) - 4000000) * 0.125;
      expect(Number(output.specialRateTax)).toBeGreaterThanOrEqual(0);
      expect(Number(output.specialRateTax)).toBeLessThanOrEqual(unrelieved + 0.01);
    }
  });

  it('is deterministic', () => {
    const tx = property({
      ...OLD,
      grossConsideration: '5500000.00',
      acquisitionCost: '4000000.00',
    });
    expect(JSON.stringify(run(tx))).toBe(JSON.stringify(run(tx)));
  });
});

import { describe, expect, it } from 'vitest';
import type { IncomeItem } from '@taxsuite/domain';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { computeBooksIncome } from './business-books';
import { syntheticInput, syntheticRequest, testContext, withFyPeriodCode } from './test-support';

/**
 * Hand-worked checks of business income on regular books (ss.28-43D, s.32) in release
 * ACT1961.AY2026-27.R1. Owner-unverified; see docs/ASSUMPTION_REGISTER.md A-090 and A-091.
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function books(n: number, details: Record<string, unknown>): IncomeItem {
  return {
    id: ID(n),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: `Business ${n}`,
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { scheme: 'BOOKS', natureOfBusiness: '09028', ...details },
  } as IncomeItem;
}

function run(items: IncomeItem[]) {
  const context = testContext(createAy202627Bundle());
  const input = { ...withFyPeriodCode(syntheticInput()), incomeItems: items };
  const result = computeBooksIncome({
    input,
    reader: context.reader,
    trace: context.trace,
    issues: context.issues,
  });
  return { result, codes: context.issues.list().map((issue) => issue.code) };
}

const income = (items: IncomeItem[]) => run(items).result.income.toFixed(2);

describe('business income on regular books', () => {
  it('starts from the book profit', () => {
    expect(income([books(1, { netProfitPerBooks: '850000.00' })])).toBe('850000.00');
  });

  it('adds back disallowances and allows earlier-year payments', () => {
    // 8,00,000 + 40,000 (s.40(a)(ia)) + 25,000 (s.40A(3)) - 15,000 (s.43B paid) = 8,50,000.
    expect(
      income([
        books(1, {
          netProfitPerBooks: '800000.00',
          additions: [
            { section: 'S40A_IA', amount: '40000.00' },
            { section: 'S40A_3', amount: '25000.00' },
          ],
          deductions: [{ section: 'S43B_PAID', amount: '15000.00' }],
        }),
      ]),
    ).toBe('850000.00');
  });

  it('replaces book depreciation with depreciation on the block', () => {
    // Plant: (10,00,000 + 2,00,000) x 15% + 1,00,000 x 15% / 2 = 1,80,000 + 7,500.
    // Book depreciation of 1,50,000 is added back: 5,00,000 + 1,50,000 - 1,87,500 = 4,62,500.
    const { result } = run([
      books(1, {
        netProfitPerBooks: '500000.00',
        bookDepreciation: '150000.00',
        depreciationBlocks: [
          {
            code: 'PLANT_MACHINERY_GENERAL',
            openingWdv: '1000000.00',
            additionsFull: '200000.00',
            additionsHalf: '100000.00',
          },
        ],
      }),
    ]);
    expect(result.lines[0]?.taxDepreciation.toFixed(2)).toBe('187500.00');
    expect(result.income.toFixed(2)).toBe('462500.00');
    expect(result.lines[0]?.blocks[0]?.closingWdv.toFixed(2)).toBe('1112500.00');
  });

  it('takes a sale from the full-rate base first', () => {
    // Block 40% computers: opening 3,00,000, sale 1,00,000, half-year addition 50,000:
    // 2,00,000 x 40% + 50,000 x 40% / 2 = 80,000 + 10,000.
    const { result } = run([
      books(1, {
        netProfitPerBooks: '0.00',
        depreciationBlocks: [
          {
            code: 'COMPUTERS_SOFTWARE',
            openingWdv: '300000.00',
            additionsHalf: '50000.00',
            saleProceeds: '100000.00',
          },
        ],
      }),
    ]);
    expect(result.lines[0]?.taxDepreciation.toFixed(2)).toBe('90000.00');
  });

  it('blocks a sale larger than the block (s.50 capital gain)', () => {
    const { codes } = run([
      books(1, {
        netProfitPerBooks: '0.00',
        depreciationBlocks: [
          { code: 'FURNITURE_FITTINGS', openingWdv: '100000.00', saleProceeds: '150000.00' },
        ],
      }),
    ]);
    expect(codes).toContain('BLOCK_NEGATIVE_WDV_SECTION_50');
  });

  it('blocks an unknown block, a repeated block and an unknown section', () => {
    expect(
      run([
        books(1, {
          netProfitPerBooks: '1.00',
          depreciationBlocks: [{ code: 'SPACESHIPS', openingWdv: '1.00' }],
        }),
      ]).codes,
    ).toContain('DEPRECIATION_BLOCK_UNKNOWN');
    expect(
      run([
        books(1, {
          netProfitPerBooks: '1.00',
          depreciationBlocks: [
            { code: 'FURNITURE_FITTINGS', openingWdv: '1.00' },
            { code: 'FURNITURE_FITTINGS', openingWdv: '1.00' },
          ],
        }),
      ]).codes,
    ).toContain('DEPRECIATION_BLOCK_DUPLICATE');
    expect(
      run([
        books(1, { netProfitPerBooks: '1.00', additions: [{ section: 'S99', amount: '1.00' }] }),
      ]).codes,
    ).toContain('BOOKS_ADJUSTMENT_UNKNOWN');
  });

  it('needs a profit figure and a nature of business', () => {
    expect(run([books(1, {})]).codes).toContain('BOOKS_PROFIT_REQUIRED');
    expect(run([books(1, { netProfitPerBooks: '1.00', natureOfBusiness: '' })]).codes).toContain(
      'BUSINESS_NATURE_REQUIRED',
    );
  });

  it('keeps speculative income apart', () => {
    const { result } = run([
      books(1, { netProfitPerBooks: '300000.00' }),
      books(2, { netProfitPerBooks: '50000.00', speculative: true }),
    ]);
    expect(result.income.toFixed(2)).toBe('350000.00');
    expect(result.speculativeIncome.toFixed(2)).toBe('50000.00');
    expect(result.nonSpeculativeIncome.toFixed(2)).toBe('300000.00');
  });

  it('explains every step in the trace', () => {
    const context = testContext(createAy202627Bundle());
    computeBooksIncome({
      input: {
        ...withFyPeriodCode(syntheticInput()),
        incomeItems: [
          books(1, {
            netProfitPerBooks: '100000.00',
            additions: [{ section: 'S37', amount: '5000.00' }],
          }),
        ],
      },
      reader: context.reader,
      trace: context.trace,
      issues: context.issues,
    });
    const codes = context.trace.build().map((line) => line.lineCode);
    expect(codes).toEqual(
      expect.arrayContaining([
        `BP.BOOKS.${ID(1)}.PROFIT`,
        `BP.BOOKS.${ID(1)}.ADD.S37`,
        `BP.BOOKS.${ID(1)}.INCOME`,
      ]),
    );
  });
});

describe('books income in a full computation', () => {
  it('flows into the business head and the total income', () => {
    const input = withFyPeriodCode(syntheticInput());
    const output = computeTaxCase(
      syntheticRequest({
        input: {
          ...input,
          incomeItems: [books(1, { netProfitPerBooks: '900000.00' })],
          capitalTransactions: [],
          deductions: [],
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
    expect(output.incomeByHead['BUSINESS_PROFESSION']).toBe('900000.00');
  });

  it('blocks a business loss until its set-off is built', () => {
    const input = withFyPeriodCode(syntheticInput());
    expect(() =>
      computeTaxCase(
        syntheticRequest({
          input: {
            ...input,
            incomeItems: [books(1, { netProfitPerBooks: '-100000.00' })],
            capitalTransactions: [],
            deductions: [],
            credits: [],
          },
          rules: createAy202627Bundle(),
        }),
      ),
    ).toThrow(/business loss/);
  });
});

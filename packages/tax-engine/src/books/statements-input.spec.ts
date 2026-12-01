import type { IncomeItem, TaxCaseInput, TaxFact } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { IssueCollector } from '../computation/blockers';
import { syntheticInput, withFyPeriodCode } from '../computation/test-support';
import {
  reconcileBooksWithStatements,
  statementsFromInput,
  withDerivedBooksFigures,
} from './statements-input';

/**
 * One source of profit (assumption A-097, owner-unverified): with a confirmed trial balance in the
 * case, the typed book profit and depreciation must equal the statements' own.
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

const ledger = (
  ledgerName: string,
  line: string | null,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
) => ({
  ledgerName,
  tallyGroup: 'Group',
  primaryGroup: 'Group',
  closingAmount,
  closingSide,
  line,
});

const LEDGERS = [
  ledger('Owner Capital', 'BS_CAPITAL', '400000.00', 'CR'),
  ledger('Bank Loan', 'BS_LOAN_SECURED_BANK', '150000.00', 'CR'),
  ledger('Sundry Creditors', 'BS_CREDITORS', '100000.00', 'CR'),
  ledger('Furniture', 'BS_FIXED_ASSET_NET', '300000.00', 'DR'),
  ledger('Cash', 'BS_CASH', '90000.00', 'DR'),
  ledger('Sundry Debtors', 'BS_DEBTORS', '360000.00', 'DR'),
  ledger('Sales', 'PL_SALES_GOODS', '1000000.00', 'CR'),
  ledger('Interest Received', 'PL_INCOME_INTEREST', '20000.00', 'CR'),
  ledger('Purchases', 'PL_PURCHASES', '600000.00', 'DR'),
  ledger('Salaries', 'PL_EXP_SALARY_WAGES', '270000.00', 'DR'),
  ledger('Rent', 'PL_EXP_RENT', '50000.00', 'DR'),
];

function fact(n: number, factCode: string, value: string): TaxFact {
  return {
    id: ID(n),
    caseId: ID(1),
    factCode,
    value,
    status: 'CONFIRMED',
    provenance: {},
    version: 1,
  };
}

const STOCK_FACTS = [
  fact(10, 'BOOKS_STOCK_OPENING_FINISHED', '0.00'),
  fact(11, 'BOOKS_STOCK_CLOSING_FINISHED', '0.00'),
];

function item(n: number, details: Record<string, unknown>): IncomeItem {
  return {
    id: ID(n),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: 'Business',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { scheme: 'BOOKS', natureOfBusiness: '09028', ...details },
  } as IncomeItem;
}

function input(overrides: Partial<TaxCaseInput>): TaxCaseInput {
  return {
    ...withFyPeriodCode(syntheticInput()),
    facts: STOCK_FACTS,
    incomeItems: [item(2, { netProfitPerBooks: '100000.00', bookDepreciation: '0.00' })],
    books: {
      importId: ID(900),
      snapshotSha256: 'c'.repeat(64),
      companyName: 'Synthetic Traders (test)',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      ledgers: LEDGERS,
    },
    ...overrides,
  };
}

function codes(overrides: Partial<TaxCaseInput>): string[] {
  const issues = new IssueCollector();
  reconcileBooksWithStatements({ input: input(overrides), issues });
  return issues.list().map((entry) => entry.code);
}

describe('derived book figures', () => {
  it('fills profit and depreciation from the trial balance when none were typed', () => {
    const bare = input({ incomeItems: [item(2, {})] });
    const derived = withDerivedBooksFigures(bare);
    expect(derived.incomeItems[0]?.details['netProfitPerBooks']).toBe('100000.00');
    expect(derived.incomeItems[0]?.details['bookDepreciation']).toBe('0.00');
    // Nothing typed twice, so nothing can differ.
    const issues = new IssueCollector();
    reconcileBooksWithStatements({ input: bare, issues });
    expect(issues.list().map((entry) => entry.code)).toEqual([]);
  });

  it('leaves a typed figure alone so a difference still blocks', () => {
    const typed = input({ incomeItems: [item(2, { netProfitPerBooks: '120000.00' })] });
    expect(withDerivedBooksFigures(typed).incomeItems[0]?.details['netProfitPerBooks']).toBe(
      '120000.00',
    );
    expect(codes({ incomeItems: [item(2, { netProfitPerBooks: '120000.00' })] })).toContain(
      'BOOKS_PROFIT_MISMATCH',
    );
  });
});

describe('one source of profit', () => {
  it('accepts a profit and depreciation that equal the statements', () => {
    expect(codes({})).toEqual([]);
  });

  it('builds the statements from the frozen books and the confirmed stock', () => {
    const built = statementsFromInput(input({}));
    expect(built?.statements.profitAndLoss.pbt.toFixed(2)).toBe('100000.00');
    expect(built?.missingStockFacts).toEqual([]);
  });

  it('blocks a typed profit that differs from the trial balance', () => {
    expect(
      codes({
        incomeItems: [item(2, { netProfitPerBooks: '120000.00', bookDepreciation: '0.00' })],
      }),
    ).toContain('BOOKS_PROFIT_MISMATCH');
  });

  it('blocks a typed depreciation that differs from the trial balance', () => {
    expect(
      codes({
        incomeItems: [item(2, { netProfitPerBooks: '100000.00', bookDepreciation: '5000.00' })],
      }),
    ).toContain('BOOKS_DEPRECIATION_MISMATCH');
  });

  it('blocks when the stock has not been confirmed', () => {
    expect(codes({ facts: [] })).toContain('BOOKS_STOCK_REQUIRED');
    expect(codes({ facts: [STOCK_FACTS[0]!] })).toContain('BOOKS_STOCK_REQUIRED');
  });

  it('blocks an unmapped ledger with a balance', () => {
    const books = input({}).books!;
    expect(
      codes({ books: { ...books, ledgers: [...LEDGERS, ledger('Mystery', null, '10.00', 'DR')] } }),
    ).toContain('BOOKS_LEDGER_UNMAPPED');
  });

  it('blocks more than one business, or a speculative one, against one trial balance', () => {
    expect(
      codes({
        incomeItems: [
          item(2, { netProfitPerBooks: '60000.00' }),
          item(3, { netProfitPerBooks: '40000.00' }),
        ],
      }),
    ).toContain('BOOKS_ONE_BUSINESS_PER_TRIAL_BALANCE');
    expect(
      codes({
        incomeItems: [item(2, { netProfitPerBooks: '100000.00', speculative: true })],
      }),
    ).toContain('BOOKS_ONE_BUSINESS_PER_TRIAL_BALANCE');
  });

  it('does nothing when the case holds no books', () => {
    const issues = new IssueCollector();
    const bare = input({});
    delete bare.books;
    expect(reconcileBooksWithStatements({ input: bare, issues })).toBeUndefined();
    expect(issues.list()).toEqual([]);
  });
});

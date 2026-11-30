import type { TaxCaseInput } from '@taxsuite/domain';
import { formatDecimal, parseMoney } from '../money';
import type { IssueCollector } from '../computation/blockers';
import {
  buildBooksStatements,
  type BooksFinancialStatements,
  type StatementStock,
} from './statements';

/** Confirmed facts that carry the stock a trial balance cannot (assumption A-095). */
export const STOCK_FACT_CODES = {
  openingFinishedGoods: 'BOOKS_STOCK_OPENING_FINISHED',
  closingFinishedGoods: 'BOOKS_STOCK_CLOSING_FINISHED',
  openingRawMaterial: 'BOOKS_STOCK_OPENING_RAW_MATERIAL',
  openingWorkInProgress: 'BOOKS_STOCK_OPENING_WIP',
  closingRawMaterial: 'BOOKS_STOCK_CLOSING_RAW_MATERIAL',
  closingWorkInProgress: 'BOOKS_STOCK_CLOSING_WIP',
  closingStores: 'BOOKS_STOCK_CLOSING_STORES',
} as const;

function fact(input: TaxCaseInput, code: string): unknown {
  return input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
}

/** The stock the case confirmed; the two finished-goods figures must be stated (zero is an answer). */
export function stockFromFacts(input: TaxCaseInput): {
  stock: StatementStock;
  missing: string[];
} {
  const missing: string[] = [];
  const read = (key: keyof typeof STOCK_FACT_CODES, required: boolean): string => {
    const value = fact(input, STOCK_FACT_CODES[key]);
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
    if (required) missing.push(STOCK_FACT_CODES[key]);
    return '0.00';
  };
  return {
    stock: {
      openingFinishedGoods: read('openingFinishedGoods', true),
      closingFinishedGoods: read('closingFinishedGoods', true),
      openingRawMaterial: read('openingRawMaterial', false),
      openingWorkInProgress: read('openingWorkInProgress', false),
      closingRawMaterial: read('closingRawMaterial', false),
      closingWorkInProgress: read('closingWorkInProgress', false),
      closingStores: read('closingStores', false),
    },
    missing,
  };
}

/** Builds the statements from the books frozen in the case input; undefined when it holds none. */
export function statementsFromInput(
  input: TaxCaseInput,
): { statements: BooksFinancialStatements; missingStockFacts: string[] } | undefined {
  if (!input.books) return undefined;
  const { stock, missing } = stockFromFacts(input);
  const statements = buildBooksStatements({
    ledgers: input.books.ledgers.map((ledger) => ({
      ledgerName: ledger.ledgerName,
      closingAmount: ledger.closingAmount,
      closingSide: ledger.closingSide,
      line: ledger.line ?? undefined,
    })),
    stock,
  });
  return { statements, missingStockFacts: missing };
}

/**
 * Fills `netProfitPerBooks` and `bookDepreciation` on the single regular-books business item from
 * the confirmed trial balance when the preparer has not stated them, so nothing is typed twice. A
 * figure the preparer did state is left alone and is checked by `reconcileBooksWithStatements`.
 * Returns the input unchanged when there is no trial balance or no single BOOKS item.
 */
export function withDerivedBooksFigures(input: TaxCaseInput): TaxCaseInput {
  const built = statementsFromInput(input);
  if (!built || !input.books) return input;
  const isBooks = (item: TaxCaseInput['incomeItems'][number]): boolean =>
    item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] === 'BOOKS';
  const books = input.incomeItems.filter(isBooks);
  if (books.length !== 1 || books[0]?.details['speculative'] === true) return input;
  const target = books[0]!;
  if (
    target.details['netProfitPerBooks'] !== undefined &&
    target.details['bookDepreciation'] !== undefined
  ) {
    return input;
  }
  const depreciation = built.statements.profitAndLoss.depreciation.plus(
    built.statements.manufacturing.depreciation,
  );
  const details = {
    ...target.details,
    ...(target.details['netProfitPerBooks'] === undefined
      ? { netProfitPerBooks: formatDecimal(built.statements.profitAndLoss.pbt) }
      : {}),
    ...(target.details['bookDepreciation'] === undefined
      ? { bookDepreciation: formatDecimal(depreciation) }
      : {}),
  };
  return {
    ...input,
    incomeItems: input.incomeItems.map((item) => (item === target ? { ...item, details } : item)),
  };
}

/**
 * One source of profit: when the case holds a confirmed trial balance, the book profit and the
 * book depreciation of the business item must be the statements' own, never a second figure typed
 * beside them. Differences, unplaced ledgers and missing stock block the run.
 */
export function reconcileBooksWithStatements(args: {
  input: TaxCaseInput;
  issues: IssueCollector;
}): BooksFinancialStatements | undefined {
  const { input, issues } = args;
  const built = statementsFromInput(input);
  if (!built || !input.books) return undefined;
  const items = input.incomeItems.filter(
    (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] === 'BOOKS',
  );
  if (items.length === 0) return built.statements;

  if (items.length > 1 || items.some((item) => item.details['speculative'] === true)) {
    issues.blocker(
      'BOOKS_ONE_BUSINESS_PER_TRIAL_BALANCE',
      'a confirmed trial balance covers one business; enter a single non-speculative BOOKS item (speculative income inside it is not split out)',
      '/incomeItems',
    );
    return built.statements;
  }
  if (built.missingStockFacts.length > 0) {
    issues.blocker(
      'BOOKS_STOCK_REQUIRED',
      `confirm the stock the trial balance cannot give (zero is an answer): ${built.missingStockFacts.join(', ')}`,
      '/facts',
    );
  }
  for (const issue of built.statements.issues) {
    if (issue.severity === 'BLOCKER') {
      issues.blocker(`BOOKS_${issue.code}`, issue.message, '/books');
    }
  }
  const item = items[0]!;
  // A figure the preparer left out is derived from the statements, so only a typed one can differ.
  const statedProfit = parseMoney(
    String(item.details['netProfitPerBooks'] ?? formatDecimal(built.statements.profitAndLoss.pbt)),
  );
  const statementProfit = built.statements.profitAndLoss.pbt;
  if (!statedProfit.minus(statementProfit).isZero()) {
    issues.blocker(
      'BOOKS_PROFIT_MISMATCH',
      `net profit per books ${formatDecimal(statedProfit)} differs from the profit before tax ${formatDecimal(statementProfit)} of the confirmed trial balance; remove the typed figure or correct the mapping`,
      `incomeItems[${item.id}].details.netProfitPerBooks`,
    );
  }
  const statementDepreciation = built.statements.profitAndLoss.depreciation.plus(
    built.statements.manufacturing.depreciation,
  );
  const statedDepreciation = parseMoney(
    String(item.details['bookDepreciation'] ?? formatDecimal(statementDepreciation)),
  );
  if (!statedDepreciation.minus(statementDepreciation).isZero()) {
    issues.blocker(
      'BOOKS_DEPRECIATION_MISMATCH',
      `book depreciation ${formatDecimal(statedDepreciation)} differs from the depreciation ${formatDecimal(statementDepreciation)} in the confirmed trial balance`,
      `incomeItems[${item.id}].details.bookDepreciation`,
    );
  }
  return built.statements;
}

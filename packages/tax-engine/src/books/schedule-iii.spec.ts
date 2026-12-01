import { describe, expect, it } from 'vitest';
import { scheduleIiiView } from './schedule-iii';
import { buildBooksStatements, type StatementLedger, type StatementStock } from './statements';

const ledger = (
  ledgerName: string,
  line: string,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
): StatementLedger => ({ ledgerName, line, closingAmount, closingSide });

const NO_STOCK: StatementStock = {
  openingFinishedGoods: '0.00',
  closingFinishedGoods: '0.00',
  closingRawMaterial: '0.00',
  closingWorkInProgress: '0.00',
  closingStores: '0.00',
};

const LEDGERS: StatementLedger[] = [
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

describe('Schedule III view', () => {
  const statements = buildBooksStatements({ ledgers: LEDGERS, stock: NO_STOCK });
  const view = scheduleIiiView(statements);
  const amountOf = (
    lines: { label: string; amount: { toFixed(n: number): string } }[],
    label: string,
  ) => lines.find((line) => line.label === label)?.amount.toFixed(2);

  it('balances exactly as the ITR balance sheet does', () => {
    expect(view.balanceSheet.balances).toBe(true);
    expect(view.balanceSheet.totalAssets.toFixed(2)).toBe(
      view.balanceSheet.totalEquityAndLiabilities.toFixed(2),
    );
  });

  it('places the figures under the Schedule III heads', () => {
    const owner = view.balanceSheet.equityAndLiabilities[0]!;
    // Capital 4,00,000 plus the year's profit 1,00,000 carried to the owner.
    expect(amountOf(owner.lines, 'Capital of proprietor or partners')).toBe('500000.00');
    const current = view.balanceSheet.equityAndLiabilities[2]!;
    expect(amountOf(current.lines, 'Trade payables')).toBe('100000.00');
    const currentAssets = view.balanceSheet.assets[1]!;
    expect(amountOf(currentAssets.lines, 'Trade receivables')).toBe('360000.00');
    expect(amountOf(currentAssets.lines, 'Cash and bank balances')).toBe('90000.00');
  });

  it('says which placement the trial balance cannot decide', () => {
    const borrowings = view.balanceSheet.equityAndLiabilities[1]!.lines[0]!;
    expect(borrowings.label).toBe('Borrowings');
    expect(borrowings.note).toMatch(/classify/);
    expect(borrowings.amount.toFixed(2)).toBe('150000.00');
  });

  it('ties the profit and loss to the statements profit before tax', () => {
    const pl = view.profitAndLoss;
    expect(pl.totalRevenue.minus(pl.expenses.total).toFixed(2)).toBe(pl.profitBeforeTax.toFixed(2));
    expect(pl.profitBeforeTax.toFixed(2)).toBe('100000.00');
    expect(pl.revenueFromOperations.toFixed(2)).toBe('1000000.00');
    expect(amountOf(pl.expenses.lines, 'Employee benefit expense')).toBe('270000.00');
  });
});

import type { TrialBalance, TrialBalanceLedger } from './books-trial-balance';

const ledger = (
  ledgerName: string,
  tallyGroup: string,
  primaryGroup: string,
  closingAmount: string,
  side: 'DR' | 'CR',
): TrialBalanceLedger => ({
  ledgerName,
  tallyGroup,
  primaryGroup,
  opening: { amount: '0.00', side },
  debit: side === 'DR' ? closingAmount : '0.00',
  credit: side === 'CR' ? closingAmount : '0.00',
  closing: { amount: closingAmount, side },
});

/**
 * Synthetic trial balance for tests; no real client. Hand-worked: liabilities 6,50,000 and assets
 * 7,50,000 differ by the profit of 1,00,000 (income 10,20,000 less expenses 9,20,000), and debits
 * and credits both total 16,70,000.
 */
export function syntheticTrialBalance(
  periodStart = '2025-04-01',
  periodEnd = '2026-03-31',
): TrialBalance {
  return {
    schemaVersion: 'svmd-tally-tb/1',
    company: { name: 'Synthetic Traders (test)' },
    periodStart,
    periodEnd,
    connectorVersion: 'test',
    ledgers: [
      ledger('Owner Capital', 'Capital Account', 'Capital Account', '400000.00', 'CR'),
      ledger('Bank Loan', 'Bank OD', 'Loans (Liability)', '150000.00', 'CR'),
      ledger('Sundry Creditors', 'Sundry Creditors', 'Current Liabilities', '100000.00', 'CR'),
      ledger('Furniture', 'Fixed Assets', 'Fixed Assets', '300000.00', 'DR'),
      ledger('Cash', 'Cash-in-hand', 'Current Assets', '90000.00', 'DR'),
      ledger('Sundry Debtors', 'Sundry Debtors', 'Current Assets', '360000.00', 'DR'),
      ledger('Sales', 'Sales Accounts', 'Sales Accounts', '1000000.00', 'CR'),
      ledger('Interest Received', 'Indirect Incomes', 'Indirect Incomes', '20000.00', 'CR'),
      ledger('Purchases', 'Purchase Accounts', 'Purchase Accounts', '600000.00', 'DR'),
      ledger('Salaries', 'Indirect Expenses', 'Indirect Expenses', '270000.00', 'DR'),
      ledger('Rent', 'Indirect Expenses', 'Indirect Expenses', '50000.00', 'DR'),
    ],
  };
}

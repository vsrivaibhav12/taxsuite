import { describe, expect, it } from 'vitest';
import { STATEMENT_LINES } from './statement-lines';
import { suggestForLedgers, suggestLedgerLine } from './ledger-suggestions';

const suggest = (ledgerName: string, tallyGroup: string, primaryGroup = tallyGroup) =>
  suggestLedgerLine({ ledgerName, tallyGroup, primaryGroup });

describe('ledger suggestions', () => {
  it('reads the same word differently under income and expense groups', () => {
    expect(suggest('Rent', 'Indirect Incomes')?.line).toBe('PL_INCOME_RENT');
    expect(suggest('Office Rent', 'Indirect Expenses')?.line).toBe('PL_EXP_RENT');
    expect(suggest('Interest on Loan', 'Indirect Expenses')?.line).toBe('PL_EXP_INTEREST');
    expect(suggest('Interest on FD', 'Indirect Incomes')?.line).toBe('PL_INCOME_INTEREST');
  });

  it('splits sales into goods, services and professional receipts', () => {
    expect(suggest('Sales - Goods', 'Sales Accounts')?.line).toBe('PL_SALES_GOODS');
    expect(suggest('Service Charges', 'Sales Accounts')?.line).toBe('PL_SALES_SERVICES');
    expect(suggest('Professional Fees Received', 'Sales Accounts')?.line).toBe(
      'PL_PROFESSION_RECEIPTS',
    );
  });

  it('puts the more specific rule first', () => {
    expect(suggest('Provision for Bad Debts', 'Indirect Expenses')?.line).toBe(
      'PL_EXP_BAD_DEBT_PROVISION',
    );
    expect(suggest('Bad Debts Written Off', 'Indirect Expenses')?.line).toBe('PL_EXP_BAD_DEBTS');
    expect(suggest('Professional Tax', 'Indirect Expenses')?.line).toBe('PL_EXP_RATES_TAXES');
    expect(suggest('Professional Charges', 'Indirect Expenses')?.line).toBe(
      'PL_EXP_PROFESSIONAL_FEES',
    );
  });

  it('suggests balance-sheet lines inside the right group only', () => {
    expect(suggest('GST Input Credit', 'Duties & Taxes')?.line).toBe(
      'BS_BALANCE_REVENUE_AUTHORITIES',
    );
    expect(suggest('HDFC Term Loan', 'Secured Loans')?.line).toBe('BS_LOAN_SECURED_BANK');
    expect(suggest('Provision for Income Tax', 'Provisions')?.line).toBe('BS_PROVISION_TAX');
    // The same words in an unrelated group are not suggested.
    expect(suggest('GST Input Credit', 'Sales Accounts')).toBeUndefined();
    expect(suggest('Rent', 'Sundry Debtors')).toBeUndefined();
  });

  it('only ever returns lines that exist, and says how sure it is', () => {
    const samples = [
      ['Salary', 'Indirect Expenses'],
      ['Telephone Expenses', 'Indirect Expenses'],
      ['Electricity', 'Indirect Expenses'],
      ['Mutual Fund Units', 'Investments'],
    ] as const;
    for (const [name, group] of samples) {
      const result = suggest(name, group);
      expect(result, name).toBeDefined();
      expect(result!.line in STATEMENT_LINES).toBe(true);
    }
    expect(suggest('Salary', 'Indirect Expenses')?.confidence).toBe('HIGH');
    expect(suggest('Mutual Fund Units', 'Investments')?.confidence).toBe('MEDIUM');
  });

  it('leaves ledgers the client already mapped alone, so year two needs no work', () => {
    const rows = suggestForLedgers(
      [
        {
          ledgerName: 'Salary',
          tallyGroup: 'Indirect Expenses',
          primaryGroup: 'Indirect Expenses',
        },
        {
          ledgerName: 'Telephone',
          tallyGroup: 'Indirect Expenses',
          primaryGroup: 'Indirect Expenses',
        },
        {
          ledgerName: 'Mystery',
          tallyGroup: 'Indirect Expenses',
          primaryGroup: 'Indirect Expenses',
        },
      ],
      [{ ledgerName: 'Salary' }],
    );
    expect(rows.map((row) => row.ledgerName)).toEqual(['Telephone']);
  });
});

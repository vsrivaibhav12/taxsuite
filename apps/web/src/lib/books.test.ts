import { describe, expect, it } from 'vitest';
import {
  BOOKS_LINES,
  BOOKS_LINE_LABELS,
  canConfirm,
  connectorMessage,
  formatFromFileName,
  statusLabel,
  tieOuts,
  unmappedLedgers,
  type BooksImportSummary,
  type BooksStatements,
  type TrialBalanceLedger,
} from './books';

const statements = (tb: string, bs: string): BooksStatements => ({
  trialBalance: { totalDebit: '10.00', totalCredit: '10.00', difference: tb },
  profitAndLoss: { income: '20.00', expense: '10.00', netProfit: '10.00' },
  balanceSheet: { assets: '10.00', liabilities: '0.00', difference: bs },
  unclassifiedGroups: [],
  ledgerCount: 2,
});

const summary = (s: BooksStatements, status: BooksImportSummary['status']) =>
  ({ status, statements: s }) as BooksImportSummary;

const ledger = (ledgerName: string) => ({ ledgerName }) as TrialBalanceLedger;

describe('books helpers', () => {
  it('derives the import format from the file name only for known types', () => {
    expect(formatFromFileName('TB.JSON')).toBe('JSON');
    expect(formatFromFileName('tb.csv')).toBe('CSV');
    expect(formatFromFileName('tb.xml')).toBeNull();
  });

  it('describes the connector honestly for every status', () => {
    expect(connectorMessage(null)).toMatch(/Checking/);
    expect(connectorMessage({ status: 'NOT_CONFIGURED' })).toMatch(/No Tally connector/);
    expect(connectorMessage({ status: 'UNREACHABLE' })).toMatch(/could not be reached/);
    expect(
      connectorMessage({ status: 'UNREACHABLE', reason: 'No company is open in TallyPrime' }),
    ).toMatch(/could not be reached\. No company is open in TallyPrime\. You can import/);
    expect(
      connectorMessage({
        status: 'AVAILABLE',
        reason: 'Several companies are open in Tally (A, B).',
      }),
    ).toMatch(/available\. Several companies are open in Tally \(A, B\)\./);
    expect(connectorMessage({ status: 'AVAILABLE', companyName: 'Acme' })).toMatch(/Acme/);
  });

  it('flags a tie-out only when its difference is not nil', () => {
    expect(tieOuts(statements('0.00', '0.00')).every((t) => t.ok)).toBe(true);
    const broken = tieOuts(statements('5.00', '0.00'));
    expect(broken[0]?.ok).toBe(false);
    expect(broken[2]?.ok).toBe(true);
  });

  it('allows confirmation only for a balanced proposal', () => {
    expect(canConfirm(summary(statements('0.00', '0.00'), 'REVIEW_REQUIRED'))).toBe(true);
    expect(canConfirm(summary(statements('5.00', '0.00'), 'REVIEW_REQUIRED'))).toBe(false);
    expect(canConfirm(summary(statements('0.00', '0.00'), 'IMPORTED'))).toBe(false);
    expect(statusLabel('IMPORTED')).toBe('Confirmed');
    expect(statusLabel('REVIEW_REQUIRED')).toMatch(/Proposal/);
  });

  it('lists ledgers without a saved classification, ignoring case', () => {
    const unmapped = unmappedLedgers(
      [ledger('Sales'), ledger('Rent'), ledger('Cash')],
      [{ ledgerName: ' sales ', line: 'TURNOVER' }],
    );
    expect(unmapped.map((l) => l.ledgerName)).toEqual(['Rent', 'Cash']);
  });

  it('labels every line the API accepts', () => {
    expect(BOOKS_LINES).toHaveLength(105);
    for (const line of BOOKS_LINES) expect(BOOKS_LINE_LABELS[line]).toBeTruthy();
  });
});

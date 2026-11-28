import type { components } from '@taxsuite/api-client';

export type BooksImportSummary = components['schemas']['BooksImportSummary'];
export type BooksImportDetail = components['schemas']['BooksImportDetail'];
export type BooksStatements = components['schemas']['BooksStatements'];
export type BooksLine = components['schemas']['BooksLine'];
export type LedgerMapping = components['schemas']['LedgerMapping'];
export type TallyHandshake = components['schemas']['TallyHandshake'];
export type TrialBalanceLedger = components['schemas']['TrialBalanceLedger'];

export const BOOKS_LINE_LABELS: Readonly<Record<BooksLine, string>> = Object.freeze({
  TURNOVER: 'Turnover / sales',
  OTHER_INCOME: 'Other income',
  PURCHASES: 'Purchases',
  DIRECT_EXPENSES: 'Direct expenses',
  INDIRECT_EXPENSES: 'Indirect expenses',
  DEPRECIATION: 'Depreciation',
  CAPITAL: 'Capital',
  LOANS: 'Loans',
  CURRENT_LIABILITIES: 'Current liabilities',
  FIXED_ASSETS: 'Fixed assets',
  INVESTMENTS: 'Investments',
  CURRENT_ASSETS: 'Current assets',
  NOT_APPLICABLE: 'Not applicable',
});

export const BOOKS_LINES = Object.freeze(Object.keys(BOOKS_LINE_LABELS) as BooksLine[]);

export function formatFromFileName(name: string): 'JSON' | 'CSV' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.csv')) return 'CSV';
  return null;
}

export function connectorMessage(handshake: TallyHandshake | null): string {
  if (!handshake) return 'Checking the Tally connector…';
  switch (handshake.status) {
    case 'AVAILABLE':
      return handshake.companyName
        ? `Connected to ${handshake.companyName}.`
        : 'The Tally connector is available.';
    case 'NOT_CONFIGURED':
      return 'No Tally connector is configured. Import an export file instead.';
    case 'PROTOCOL_PENDING':
      return 'A Tally connector address is set, but its protocol is not wired yet. Import an export file instead.';
    default:
      return 'The Tally connector could not be reached. Import an export file instead.';
  }
}

export interface TieOut {
  label: string;
  value: string;
  /** True when the check holds; a false tie-out blocks confirmation or warns. */
  ok: boolean;
}

/** The accounting tie-outs shown on a snapshot. Arithmetic over the book's own balances, not tax. */
export function tieOuts(statements: BooksStatements): TieOut[] {
  return [
    {
      label: 'Debits less credits',
      value: statements.trialBalance.difference,
      ok: statements.trialBalance.difference === '0.00',
    },
    {
      label: 'Net profit per ledgers',
      value: statements.profitAndLoss.netProfit,
      ok: true,
    },
    {
      label: 'Assets less liabilities less profit',
      value: statements.balanceSheet.difference,
      ok: statements.balanceSheet.difference === '0.00',
    },
  ];
}

export function canConfirm(summary: BooksImportSummary): boolean {
  return (
    summary.status === 'REVIEW_REQUIRED' && summary.statements.trialBalance.difference === '0.00'
  );
}

/** Ledgers with no saved classification, in snapshot order. */
export function unmappedLedgers(
  ledgers: readonly TrialBalanceLedger[],
  mappings: readonly LedgerMapping[],
): TrialBalanceLedger[] {
  const mapped = new Set(mappings.map((m) => m.ledgerName.trim().toLowerCase()));
  return ledgers.filter((ledger) => !mapped.has(ledger.ledgerName.trim().toLowerCase()));
}

export function statusLabel(status: BooksImportSummary['status']): string {
  if (status === 'IMPORTED') return 'Confirmed';
  if (status === 'FAILED') return 'Failed';
  return 'Proposal, awaiting confirmation';
}

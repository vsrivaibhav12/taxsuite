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
  PL_SALES_GOODS: 'Sale of goods',
  PL_SALES_SERVICES: 'Sale of services',
  PL_PROFESSION_RECEIPTS: 'Gross receipts from profession',
  PL_PURCHASES: 'Purchases',
  PL_CARRIAGE_INWARD: 'Carriage inward',
  PL_POWER_FUEL_DIRECT: 'Power and fuel (direct)',
  PL_OTHER_DIRECT_EXPENSES: 'Other direct expenses',
  PL_MFG_PURCHASES_RAW: 'Purchases of raw material (manufacturing)',
  PL_MFG_DIRECT_WAGES: 'Direct wages (manufacturing)',
  PL_MFG_CARRIAGE_INWARD: 'Carriage inward (manufacturing)',
  PL_MFG_POWER_FUEL: 'Power and fuel (manufacturing, direct)',
  PL_MFG_OTHER_DIRECT: 'Other direct expenses (manufacturing)',
  PL_MFG_INDIRECT_WAGES: 'Indirect wages (factory)',
  PL_MFG_FACTORY_RENT: 'Factory rent and rates',
  PL_MFG_FACTORY_INSURANCE: 'Factory insurance',
  PL_MFG_FACTORY_POWER: 'Factory fuel and power',
  PL_MFG_FACTORY_GENERAL: 'Factory general expenses',
  PL_MFG_DEPRECIATION: 'Depreciation of factory machinery',
  PL_INCOME_RENT: 'Rent received',
  PL_INCOME_COMMISSION: 'Commission received',
  PL_INCOME_DIVIDEND: 'Dividend received',
  PL_INCOME_INTEREST: 'Interest received',
  PL_INCOME_FIXED_ASSET_PROFIT: 'Profit on sale of fixed assets',
  PL_INCOME_OTHER: 'Other income',
  PL_EXP_FREIGHT: 'Freight and outward carriage',
  PL_EXP_STORES: 'Consumption of stores and spares',
  PL_EXP_POWER_FUEL: 'Power and fuel',
  PL_EXP_RENT: 'Rent',
  PL_EXP_REPAIRS_BUILDING: 'Repairs to buildings',
  PL_EXP_REPAIRS_MACHINERY: 'Repairs to machinery',
  PL_EXP_SALARY_WAGES: 'Salaries and wages',
  PL_EXP_BONUS: 'Bonus',
  PL_EXP_PF_CONTRIBUTION: 'Contribution to provident fund',
  PL_EXP_OTHER_FUND_CONTRIBUTION: 'Contribution to other funds (ESI, gratuity, superannuation)',
  PL_EXP_OTHER_EMPLOYEE_BENEFITS: 'Other employee benefits',
  PL_EXP_INSURANCE: 'Insurance',
  PL_EXP_STAFF_WELFARE: 'Staff welfare',
  PL_EXP_ENTERTAINMENT: 'Entertainment and hospitality',
  PL_EXP_ADVERTISEMENT: 'Advertisement and sales promotion',
  PL_EXP_COMMISSION: 'Commission paid',
  PL_EXP_ROYALTY: 'Royalty',
  PL_EXP_PROFESSIONAL_FEES: 'Professional and consultancy fees',
  PL_EXP_TRAVEL: 'Travelling and conveyance',
  PL_EXP_TELEPHONE: 'Telephone and communication',
  PL_EXP_RATES_TAXES: 'Rates, taxes and duties',
  PL_EXP_AUDIT_FEE: 'Audit fee',
  PL_EXP_DONATION: 'Donations',
  PL_EXP_BAD_DEBTS: 'Bad debts written off',
  PL_EXP_BAD_DEBT_PROVISION: 'Provision for bad and doubtful debts',
  PL_EXP_INTEREST: 'Interest paid',
  PL_EXP_DEPRECIATION: 'Depreciation and amortisation',
  PL_EXP_OTHER: 'Other expenses',
  PL_TAX_CURRENT: 'Provision for current tax',
  PL_TAX_DEFERRED: 'Provision for deferred tax',
  BS_CAPITAL: "Proprietor's capital",
  BS_RESERVE_REVENUE: 'Revenue reserves',
  BS_RESERVE_CAPITAL: 'Capital reserves',
  BS_RESERVE_OTHER: 'Other reserves and surplus',
  BS_LOAN_SECURED_BANK: 'Secured loans from banks (including overdraft)',
  BS_LOAN_SECURED_OTHER: 'Secured loans from others',
  BS_LOAN_UNSECURED_BANK: 'Unsecured loans from banks',
  BS_LOAN_UNSECURED_OTHER: 'Unsecured loans from others',
  BS_DEFERRED_TAX_LIABILITY: 'Deferred tax liability',
  BS_ADVANCE_RELATED: 'Advances from persons under s.40A(2)(b)',
  BS_ADVANCE_OTHER: 'Advances from others',
  BS_FIXED_ASSET_NET: 'Fixed assets (net of depreciation)',
  BS_FIXED_ASSET_GROSS: 'Fixed assets (gross block)',
  BS_ACCUMULATED_DEPRECIATION: 'Accumulated depreciation',
  BS_CAPITAL_WORK_IN_PROGRESS: 'Capital work in progress',
  BS_INVESTMENT_QUOTED: 'Long-term investments, quoted',
  BS_INVESTMENT_UNQUOTED: 'Long-term investments, unquoted',
  BS_INVESTMENT_TRADE_EQUITY: 'Short-term investment in equity shares',
  BS_INVESTMENT_TRADE_PREFERENCE: 'Short-term investment in preference shares',
  BS_INVESTMENT_TRADE_DEBENTURE: 'Short-term investment in debentures',
  BS_DEBTORS: 'Sundry debtors',
  BS_CASH: 'Cash in hand',
  BS_BANK: 'Bank balances',
  BS_OTHER_CURRENT_ASSET: 'Other current assets',
  BS_ADVANCES_RECOVERABLE: 'Advances recoverable in cash or in kind',
  BS_DEPOSITS: 'Deposits',
  BS_BALANCE_REVENUE_AUTHORITIES: 'Balances with revenue authorities (GST, TDS, advance tax)',
  BS_CREDITORS: 'Sundry creditors',
  BS_LEASE_LIABILITY: 'Liability for leased assets',
  BS_ACCRUED_INTEREST: 'Interest accrued but not due',
  BS_CURRENT_LIABILITY_OTHER: 'Other current liabilities',
  BS_PROVISION_TAX: 'Provision for income tax',
  BS_PROVISION_EMPLOYEE: 'Provision for leave, superannuation and gratuity',
  BS_PROVISION_OTHER: 'Other provisions',
  BS_MISC_EXPENDITURE: 'Miscellaneous expenditure not written off',
  BS_DEFERRED_TAX_ASSET: 'Deferred tax asset',
  BS_ACCUMULATED_LOSS: 'Accumulated losses',
  STOCK_LEDGER: 'Stock-in-hand ledger (replaced by the stock entered)',
});

export const BOOKS_LINES = Object.freeze(Object.keys(BOOKS_LINE_LABELS) as BooksLine[]);

/** Picker sections, in the order a preparer thinks of the statements; every line is in exactly one. */
const GROUP_RULES: ReadonlyArray<{ label: string; test: (code: string) => boolean }> = [
  { label: 'Manufacturing account', test: (c) => c.startsWith('PL_MFG') },
  {
    label: 'Trading account',
    test: (c) => /^PL_(SALES|PROFESSION|PURCHASES|CARRIAGE|POWER_FUEL_DIRECT|OTHER_DIRECT)/.test(c),
  },
  { label: 'Profit and loss: other income', test: (c) => c.startsWith('PL_INCOME') },
  { label: 'Profit and loss: expenses', test: (c) => c.startsWith('PL_EXP') },
  { label: 'Profit and loss: tax', test: (c) => c.startsWith('PL_TAX') },
  {
    label: 'Balance sheet: capital, reserves and loans',
    test: (c) => /^BS_(CAPITAL$|RESERVE|LOAN|DEFERRED_TAX_LIABILITY|ADVANCE_)/.test(c),
  },
  {
    label: 'Balance sheet: current liabilities and provisions',
    test: (c) => /^BS_(CREDITORS|LEASE|ACCRUED|CURRENT_LIABILITY|PROVISION)/.test(c),
  },
  {
    label: 'Balance sheet: fixed assets and investments',
    test: (c) => /^BS_(FIXED|ACCUMULATED_DEPRECIATION|CAPITAL_WORK|INVESTMENT)/.test(c),
  },
  {
    label: 'Balance sheet: current assets',
    test: (c) =>
      /^BS_(DEBTORS|CASH|BANK|OTHER_CURRENT|ADVANCES_RECOVERABLE|DEPOSITS|BALANCE_REVENUE|MISC|DEFERRED_TAX_ASSET|ACCUMULATED_LOSS)/.test(
        c,
      ),
  },
  { label: 'Stock and other', test: (c) => c === 'STOCK_LEDGER' || c === 'NOT_APPLICABLE' },
];
const COARSE_LABEL = 'Working labels (coarse)';

export interface BooksLineGroup {
  label: string;
  lines: BooksLine[];
}

/** The 94 lines as picker sections: the coarse working labels first, then the statement lines. */
export const BOOKS_LINE_GROUPS: readonly BooksLineGroup[] = Object.freeze(
  (() => {
    const groups: BooksLineGroup[] = [{ label: COARSE_LABEL, lines: [] }];
    for (const rule of GROUP_RULES) groups.push({ label: rule.label, lines: [] });
    for (const line of BOOKS_LINES) {
      if (!/^(PL_|BS_|STOCK_LEDGER|NOT_APPLICABLE)/.test(line)) {
        groups[0]?.lines.push(line);
        continue;
      }
      const index = GROUP_RULES.findIndex((rule) => rule.test(line));
      (index === -1 ? groups[0] : groups[index + 1])?.lines.push(line);
    }
    return groups.filter((group) => group.lines.length > 0);
  })(),
);

export function formatFromFileName(name: string): 'JSON' | 'CSV' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.csv')) return 'CSV';
  return null;
}

export function connectorMessage(handshake: TallyHandshake | null): string {
  if (!handshake) return 'Checking the Tally connector…';
  const reason = handshake.reason ? ` ${handshake.reason.replace(/\.?$/, '.')}` : '';
  switch (handshake.status) {
    case 'AVAILABLE':
      return handshake.companyName
        ? `Connected to ${handshake.companyName}.`
        : `The Tally connector is available.${reason}`;
    case 'NOT_CONFIGURED':
      return 'No Tally connector is configured. Import an export file instead.';
    default:
      return `The Tally connector could not be reached.${reason} You can import an export file instead.`;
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

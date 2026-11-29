/**
 * TaxSuite's own statement line codes for the balance sheet and profit and loss account of an
 * ITR-3 return (assumptions A-093 and A-094, owner-unverified). They are not the schema's property
 * names (R5): the ITR-3 adapter maps each code to a schema path, and nothing here knows the form.
 *
 * `side` is the side on which a ledger of this line normally sits. A ledger on the other side is
 * not an error in itself (a creditor in debit is real), but the statements builder reports it.
 */
export type StatementKind = 'PL' | 'BS' | 'STOCK' | 'NONE';
export type NormalSide = 'DR' | 'CR';

export interface StatementLineDefinition {
  label: string;
  kind: StatementKind;
  side: NormalSide;
}

const line = (label: string, kind: StatementKind, side: NormalSide): StatementLineDefinition => ({
  label,
  kind,
  side,
});

export const STATEMENT_LINES = {
  // Revenue and direct costs (Part A trading account).
  PL_SALES_GOODS: line('Sale of goods', 'PL', 'CR'),
  PL_SALES_SERVICES: line('Sale of services', 'PL', 'CR'),
  PL_PROFESSION_RECEIPTS: line('Gross receipts from profession', 'PL', 'CR'),
  PL_PURCHASES: line('Purchases', 'PL', 'DR'),
  PL_CARRIAGE_INWARD: line('Carriage inward', 'PL', 'DR'),
  PL_POWER_FUEL_DIRECT: line('Power and fuel (direct)', 'PL', 'DR'),
  PL_OTHER_DIRECT_EXPENSES: line('Other direct expenses', 'PL', 'DR'),
  // Manufacturing account (Part A, ITR-3): raw material, wages, direct and factory costs.
  PL_MFG_PURCHASES_RAW: line('Purchases of raw material (manufacturing)', 'PL', 'DR'),
  PL_MFG_DIRECT_WAGES: line('Direct wages (manufacturing)', 'PL', 'DR'),
  PL_MFG_CARRIAGE_INWARD: line('Carriage inward (manufacturing)', 'PL', 'DR'),
  PL_MFG_POWER_FUEL: line('Power and fuel (manufacturing, direct)', 'PL', 'DR'),
  PL_MFG_OTHER_DIRECT: line('Other direct expenses (manufacturing)', 'PL', 'DR'),
  PL_MFG_INDIRECT_WAGES: line('Indirect wages (factory)', 'PL', 'DR'),
  PL_MFG_FACTORY_RENT: line('Factory rent and rates', 'PL', 'DR'),
  PL_MFG_FACTORY_INSURANCE: line('Factory insurance', 'PL', 'DR'),
  PL_MFG_FACTORY_POWER: line('Factory fuel and power', 'PL', 'DR'),
  PL_MFG_FACTORY_GENERAL: line('Factory general expenses', 'PL', 'DR'),
  PL_MFG_DEPRECIATION: line('Depreciation of factory machinery', 'PL', 'DR'),
  // Other income (profit and loss credits).
  PL_INCOME_RENT: line('Rent received', 'PL', 'CR'),
  PL_INCOME_COMMISSION: line('Commission received', 'PL', 'CR'),
  PL_INCOME_DIVIDEND: line('Dividend received', 'PL', 'CR'),
  PL_INCOME_INTEREST: line('Interest received', 'PL', 'CR'),
  PL_INCOME_FIXED_ASSET_PROFIT: line('Profit on sale of fixed assets', 'PL', 'CR'),
  PL_INCOME_OTHER: line('Other income', 'PL', 'CR'),
  // Expenses (profit and loss debits).
  PL_EXP_FREIGHT: line('Freight and outward carriage', 'PL', 'DR'),
  PL_EXP_STORES: line('Consumption of stores and spares', 'PL', 'DR'),
  PL_EXP_POWER_FUEL: line('Power and fuel', 'PL', 'DR'),
  PL_EXP_RENT: line('Rent', 'PL', 'DR'),
  PL_EXP_REPAIRS_BUILDING: line('Repairs to buildings', 'PL', 'DR'),
  PL_EXP_REPAIRS_MACHINERY: line('Repairs to machinery', 'PL', 'DR'),
  PL_EXP_SALARY_WAGES: line('Salaries and wages', 'PL', 'DR'),
  PL_EXP_BONUS: line('Bonus', 'PL', 'DR'),
  PL_EXP_PF_CONTRIBUTION: line('Contribution to provident fund', 'PL', 'DR'),
  PL_EXP_OTHER_FUND_CONTRIBUTION: line(
    'Contribution to other funds (ESI, gratuity, superannuation)',
    'PL',
    'DR',
  ),
  PL_EXP_OTHER_EMPLOYEE_BENEFITS: line('Other employee benefits', 'PL', 'DR'),
  PL_EXP_INSURANCE: line('Insurance', 'PL', 'DR'),
  PL_EXP_STAFF_WELFARE: line('Staff welfare', 'PL', 'DR'),
  PL_EXP_ENTERTAINMENT: line('Entertainment and hospitality', 'PL', 'DR'),
  PL_EXP_ADVERTISEMENT: line('Advertisement and sales promotion', 'PL', 'DR'),
  PL_EXP_COMMISSION: line('Commission paid', 'PL', 'DR'),
  PL_EXP_ROYALTY: line('Royalty', 'PL', 'DR'),
  PL_EXP_PROFESSIONAL_FEES: line('Professional and consultancy fees', 'PL', 'DR'),
  PL_EXP_TRAVEL: line('Travelling and conveyance', 'PL', 'DR'),
  PL_EXP_TELEPHONE: line('Telephone and communication', 'PL', 'DR'),
  PL_EXP_RATES_TAXES: line('Rates, taxes and duties', 'PL', 'DR'),
  PL_EXP_AUDIT_FEE: line('Audit fee', 'PL', 'DR'),
  PL_EXP_DONATION: line('Donations', 'PL', 'DR'),
  PL_EXP_BAD_DEBTS: line('Bad debts written off', 'PL', 'DR'),
  PL_EXP_BAD_DEBT_PROVISION: line('Provision for bad and doubtful debts', 'PL', 'DR'),
  PL_EXP_INTEREST: line('Interest paid', 'PL', 'DR'),
  PL_EXP_DEPRECIATION: line('Depreciation and amortisation', 'PL', 'DR'),
  PL_EXP_OTHER: line('Other expenses', 'PL', 'DR'),
  PL_TAX_CURRENT: line('Provision for current tax', 'PL', 'DR'),
  PL_TAX_DEFERRED: line('Provision for deferred tax', 'PL', 'DR'),
  // Sources of funds.
  BS_CAPITAL: line("Proprietor's capital", 'BS', 'CR'),
  BS_RESERVE_REVENUE: line('Revenue reserves', 'BS', 'CR'),
  BS_RESERVE_CAPITAL: line('Capital reserves', 'BS', 'CR'),
  BS_RESERVE_OTHER: line('Other reserves and surplus', 'BS', 'CR'),
  BS_LOAN_SECURED_BANK: line('Secured loans from banks (including overdraft)', 'BS', 'CR'),
  BS_LOAN_SECURED_OTHER: line('Secured loans from others', 'BS', 'CR'),
  BS_LOAN_UNSECURED_BANK: line('Unsecured loans from banks', 'BS', 'CR'),
  BS_LOAN_UNSECURED_OTHER: line('Unsecured loans from others', 'BS', 'CR'),
  BS_DEFERRED_TAX_LIABILITY: line('Deferred tax liability', 'BS', 'CR'),
  BS_ADVANCE_RELATED: line('Advances from persons under s.40A(2)(b)', 'BS', 'CR'),
  BS_ADVANCE_OTHER: line('Advances from others', 'BS', 'CR'),
  // Application of funds.
  BS_FIXED_ASSET_NET: line('Fixed assets (net of depreciation)', 'BS', 'DR'),
  BS_FIXED_ASSET_GROSS: line('Fixed assets (gross block)', 'BS', 'DR'),
  BS_ACCUMULATED_DEPRECIATION: line('Accumulated depreciation', 'BS', 'CR'),
  BS_CAPITAL_WORK_IN_PROGRESS: line('Capital work in progress', 'BS', 'DR'),
  BS_INVESTMENT_QUOTED: line('Long-term investments, quoted', 'BS', 'DR'),
  BS_INVESTMENT_UNQUOTED: line('Long-term investments, unquoted', 'BS', 'DR'),
  BS_INVESTMENT_TRADE_EQUITY: line('Short-term investment in equity shares', 'BS', 'DR'),
  BS_INVESTMENT_TRADE_PREFERENCE: line('Short-term investment in preference shares', 'BS', 'DR'),
  BS_INVESTMENT_TRADE_DEBENTURE: line('Short-term investment in debentures', 'BS', 'DR'),
  BS_DEBTORS: line('Sundry debtors', 'BS', 'DR'),
  BS_CASH: line('Cash in hand', 'BS', 'DR'),
  BS_BANK: line('Bank balances', 'BS', 'DR'),
  BS_OTHER_CURRENT_ASSET: line('Other current assets', 'BS', 'DR'),
  BS_ADVANCES_RECOVERABLE: line('Advances recoverable in cash or in kind', 'BS', 'DR'),
  BS_DEPOSITS: line('Deposits', 'BS', 'DR'),
  BS_BALANCE_REVENUE_AUTHORITIES: line(
    'Balances with revenue authorities (GST, TDS, advance tax)',
    'BS',
    'DR',
  ),
  BS_CREDITORS: line('Sundry creditors', 'BS', 'CR'),
  BS_LEASE_LIABILITY: line('Liability for leased assets', 'BS', 'CR'),
  BS_ACCRUED_INTEREST: line('Interest accrued but not due', 'BS', 'CR'),
  BS_CURRENT_LIABILITY_OTHER: line('Other current liabilities', 'BS', 'CR'),
  BS_PROVISION_TAX: line('Provision for income tax', 'BS', 'CR'),
  BS_PROVISION_EMPLOYEE: line('Provision for leave, superannuation and gratuity', 'BS', 'CR'),
  BS_PROVISION_OTHER: line('Other provisions', 'BS', 'CR'),
  BS_MISC_EXPENDITURE: line('Miscellaneous expenditure not written off', 'BS', 'DR'),
  BS_DEFERRED_TAX_ASSET: line('Deferred tax asset', 'BS', 'DR'),
  BS_ACCUMULATED_LOSS: line('Accumulated losses', 'BS', 'DR'),
  // Stock is valued, not posted: it is entered explicitly and never taken from a ledger.
  STOCK_LEDGER: line('Stock-in-hand ledger (replaced by the stock entered)', 'STOCK', 'DR'),
  NOT_APPLICABLE: line('Not applicable', 'NONE', 'DR'),
} as const satisfies Record<string, StatementLineDefinition>;

export type StatementLineCode = keyof typeof STATEMENT_LINES;
export const STATEMENT_LINE_CODES = Object.keys(STATEMENT_LINES) as StatementLineCode[];

export function isStatementLine(value: string): value is StatementLineCode {
  return value in STATEMENT_LINES;
}

/**
 * The line a Tally group says outright (assumption A-094). Only Tally's reserved groups are used,
 * because they are fixed by the product; a name guessed from a ledger is never applied here (R12).
 * Where the group does not decide the line (sales: goods or services; investments: quoted or not;
 * indirect expenses: which expense) nothing is returned and the preparer must map the ledger.
 *
 * Only the ledger's immediate and primary group are stored, so a user-made sub-group of a reserved
 * group is matched through its primary group, which is coarser than its parent.
 */
const BY_GROUP: Readonly<Record<string, StatementLineCode>> = Object.freeze({
  'sundry debtors': 'BS_DEBTORS',
  'sundry creditors': 'BS_CREDITORS',
  'cash-in-hand': 'BS_CASH',
  'bank accounts': 'BS_BANK',
  'bank od a/c': 'BS_LOAN_SECURED_BANK',
  'bank od': 'BS_LOAN_SECURED_BANK',
  'bank occ a/c': 'BS_LOAN_SECURED_BANK',
  'secured loans': 'BS_LOAN_SECURED_OTHER',
  'unsecured loans': 'BS_LOAN_UNSECURED_OTHER',
  'loans & advances (asset)': 'BS_ADVANCES_RECOVERABLE',
  'deposits (asset)': 'BS_DEPOSITS',
  // Tally's reserved "Profit & Loss A/c" sits directly under the root: profit brought forward (A-056).
  primary: 'BS_RESERVE_OTHER',
  'stock-in-hand': 'STOCK_LEDGER',
  'duties & taxes': 'BS_CURRENT_LIABILITY_OTHER',
  provisions: 'BS_PROVISION_OTHER',
  'fixed assets': 'BS_FIXED_ASSET_NET',
  'capital account': 'BS_CAPITAL',
  'reserves & surplus': 'BS_RESERVE_OTHER',
  'current liabilities': 'BS_CURRENT_LIABILITY_OTHER',
  'current assets': 'BS_OTHER_CURRENT_ASSET',
  'misc. expenses (asset)': 'BS_MISC_EXPENDITURE',
  'purchase accounts': 'PL_PURCHASES',
  'direct expenses': 'PL_OTHER_DIRECT_EXPENSES',
  'direct expenses, exp. (direct)': 'PL_OTHER_DIRECT_EXPENSES',
  'indirect incomes': 'PL_INCOME_OTHER',
  'income (indirect)': 'PL_INCOME_OTHER',
  'indirect expenses': 'PL_EXP_OTHER',
  'expenses (indirect)': 'PL_EXP_OTHER',
});

/** The default line for a ledger from its Tally groups, or undefined when it needs a decision. */
export function defaultStatementLine(
  tallyGroup: string,
  primaryGroup: string,
): StatementLineCode | undefined {
  return BY_GROUP[tallyGroup.trim().toLowerCase()] ?? BY_GROUP[primaryGroup.trim().toLowerCase()];
}

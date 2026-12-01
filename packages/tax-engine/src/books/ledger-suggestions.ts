import { isStatementLine, type StatementLineCode } from './statement-lines';

/**
 * Suggested statement line for a Tally ledger, from its group and the words in its name. A
 * suggestion is a proposal for the preparer to accept, never a mapping the engine applies by itself
 * (R12): the statements are built only from mappings a person saved. It exists to turn the first
 * import of a client's books from classifying every ledger into confirming the obvious ones.
 *
 * Each rule names the Tally groups it applies in, so a ledger called "Rent" under Indirect Incomes is
 * rent received and under Indirect Expenses is rent paid. Words are matched on the whole name,
 * lower-cased, with punctuation as a separator.
 *
 * HIGH is a reserved group plus an unambiguous word; MEDIUM is a reserved group where the name
 * narrows the line but a reasonable accountant might choose another.
 */
export interface LedgerSuggestion {
  line: StatementLineCode;
  confidence: 'HIGH' | 'MEDIUM';
  /** Plain-language reason shown beside the suggestion. */
  reason: string;
}

interface Rule {
  /** Matched against the immediate and primary group, lower-cased. */
  group: RegExp;
  name: RegExp;
  line: StatementLineCode;
  confidence: 'HIGH' | 'MEDIUM';
}

const INDIRECT_EXPENSE = /indirect expenses|expenses \(indirect\)/;
const INDIRECT_INCOME = /indirect incomes|income \(indirect\)/;
const DIRECT_EXPENSE = /direct expenses|expenses \(direct\)/;

const RULES: readonly Rule[] = [
  // Revenue.
  {
    group: /sales accounts/,
    name: /profession|professional (fee|receipt)|consultancy fee/,
    line: 'PL_PROFESSION_RECEIPTS',
    confidence: 'HIGH',
  },
  {
    group: /sales accounts/,
    name: /service|labou?r charges|job work|commission/,
    line: 'PL_SALES_SERVICES',
    confidence: 'HIGH',
  },
  {
    group: /sales accounts/,
    name: /sale|sales|turnover|revenue/,
    line: 'PL_SALES_GOODS',
    confidence: 'MEDIUM',
  },
  // Other income.
  { group: INDIRECT_INCOME, name: /rent/, line: 'PL_INCOME_RENT', confidence: 'HIGH' },
  { group: INDIRECT_INCOME, name: /commission/, line: 'PL_INCOME_COMMISSION', confidence: 'HIGH' },
  { group: INDIRECT_INCOME, name: /dividend/, line: 'PL_INCOME_DIVIDEND', confidence: 'HIGH' },
  { group: INDIRECT_INCOME, name: /interest/, line: 'PL_INCOME_INTEREST', confidence: 'HIGH' },
  {
    group: INDIRECT_INCOME,
    name: /profit on sale|sale of (fixed )?asset|capital gain/,
    line: 'PL_INCOME_FIXED_ASSET_PROFIT',
    confidence: 'MEDIUM',
  },
  // Direct costs.
  {
    group: DIRECT_EXPENSE,
    name: /freight inward|carriage inward|cartage|freight/,
    line: 'PL_CARRIAGE_INWARD',
    confidence: 'HIGH',
  },
  {
    group: DIRECT_EXPENSE,
    name: /power|fuel|electricity/,
    line: 'PL_POWER_FUEL_DIRECT',
    confidence: 'HIGH',
  },
  // Indirect expenses.
  {
    group: INDIRECT_EXPENSE,
    name: /bad debts? provision|provision for (bad|doubtful)/,
    line: 'PL_EXP_BAD_DEBT_PROVISION',
    confidence: 'HIGH',
  },
  { group: INDIRECT_EXPENSE, name: /bad debts?/, line: 'PL_EXP_BAD_DEBTS', confidence: 'HIGH' },
  {
    group: INDIRECT_EXPENSE,
    name: /depreciation/,
    line: 'PL_EXP_DEPRECIATION',
    confidence: 'HIGH',
  },
  { group: INDIRECT_EXPENSE, name: /interest/, line: 'PL_EXP_INTEREST', confidence: 'HIGH' },
  {
    group: INDIRECT_EXPENSE,
    name: /professional tax/,
    line: 'PL_EXP_RATES_TAXES',
    confidence: 'MEDIUM',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /audit fee|auditor/,
    line: 'PL_EXP_AUDIT_FEE',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /professional|consultan|legal|retainer/,
    line: 'PL_EXP_PROFESSIONAL_FEES',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /provident fund|\bpf\b|\bepf\b/,
    line: 'PL_EXP_PF_CONTRIBUTION',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /\besi\b|gratuity|superannuation/,
    line: 'PL_EXP_OTHER_FUND_CONTRIBUTION',
    confidence: 'HIGH',
  },
  { group: INDIRECT_EXPENSE, name: /bonus/, line: 'PL_EXP_BONUS', confidence: 'HIGH' },
  {
    group: INDIRECT_EXPENSE,
    name: /staff welfare|canteen|tea and|refreshment/,
    line: 'PL_EXP_STAFF_WELFARE',
    confidence: 'MEDIUM',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /salary|salaries|wages|staff cost|payroll/,
    line: 'PL_EXP_SALARY_WAGES',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /repairs?.*(building|premises)|building repair/,
    line: 'PL_EXP_REPAIRS_BUILDING',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /repairs?.*(machinery|plant|equipment)|machinery repair/,
    line: 'PL_EXP_REPAIRS_MACHINERY',
    confidence: 'HIGH',
  },
  { group: INDIRECT_EXPENSE, name: /insurance/, line: 'PL_EXP_INSURANCE', confidence: 'HIGH' },
  {
    group: INDIRECT_EXPENSE,
    name: /telephone|mobile|internet|broadband|communication|postage|courier/,
    line: 'PL_EXP_TELEPHONE',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /travel|conveyance|taxi|fare|vehicle running/,
    line: 'PL_EXP_TRAVEL',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /advertis|marketing|sales promotion|business promotion/,
    line: 'PL_EXP_ADVERTISEMENT',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /entertainment|hospitality/,
    line: 'PL_EXP_ENTERTAINMENT',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /commission|brokerage/,
    line: 'PL_EXP_COMMISSION',
    confidence: 'HIGH',
  },
  { group: INDIRECT_EXPENSE, name: /royalty/, line: 'PL_EXP_ROYALTY', confidence: 'HIGH' },
  { group: INDIRECT_EXPENSE, name: /donation/, line: 'PL_EXP_DONATION', confidence: 'HIGH' },
  {
    group: INDIRECT_EXPENSE,
    name: /freight|carriage outward|cartage outward|transport/,
    line: 'PL_EXP_FREIGHT',
    confidence: 'MEDIUM',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /power|fuel|electricity/,
    line: 'PL_EXP_POWER_FUEL',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /\brent\b|lease rent|office rent/,
    line: 'PL_EXP_RENT',
    confidence: 'HIGH',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /rates|taxes|licen[cs]e|roc fee|filing fee|professional tax|municipal|trade licen/,
    line: 'PL_EXP_RATES_TAXES',
    confidence: 'MEDIUM',
  },
  {
    group: INDIRECT_EXPENSE,
    name: /stores|spares|consumable/,
    line: 'PL_EXP_STORES',
    confidence: 'MEDIUM',
  },
  // Balance sheet: the group fixes the family, the name narrows it.
  {
    group: /duties & taxes|duties and taxes|current assets/,
    name: /input|itc|receivable|tds receivable|advance tax|refund due|gst credit|tcs receivable/,
    line: 'BS_BALANCE_REVENUE_AUTHORITIES',
    confidence: 'HIGH',
  },
  {
    group: /provisions/,
    name: /income tax|tax provision|provision for tax/,
    line: 'BS_PROVISION_TAX',
    confidence: 'HIGH',
  },
  {
    group: /provisions/,
    name: /gratuity|leave|superannuation|bonus payable/,
    line: 'BS_PROVISION_EMPLOYEE',
    confidence: 'HIGH',
  },
  {
    group: /fixed assets/,
    name: /accumulated depreciation|provision for depreciation/,
    line: 'BS_ACCUMULATED_DEPRECIATION',
    confidence: 'HIGH',
  },
  {
    group: /fixed assets/,
    name: /work in progress|\bcwip\b/,
    line: 'BS_CAPITAL_WORK_IN_PROGRESS',
    confidence: 'HIGH',
  },
  {
    group: /^investments$|investments/,
    name: /unquoted|unlisted|private|subsidiary|partnership|llp/,
    line: 'BS_INVESTMENT_UNQUOTED',
    confidence: 'MEDIUM',
  },
  {
    group: /^investments$|investments/,
    name: /share|equity|mutual fund|listed|quoted|bond|debenture/,
    line: 'BS_INVESTMENT_QUOTED',
    confidence: 'MEDIUM',
  },
  {
    group: /unsecured loans/,
    name: /bank|hdfc|icici|sbi|axis|kotak|yes bank|idfc|pnb|canara/,
    line: 'BS_LOAN_UNSECURED_BANK',
    confidence: 'MEDIUM',
  },
  {
    group: /secured loans|loans \(liability\)/,
    name: /bank|hdfc|icici|sbi|axis|kotak|yes bank|idfc|pnb|canara|term loan|working capital|cash credit|\bcc\b|overdraft|\bod\b/,
    line: 'BS_LOAN_SECURED_BANK',
    confidence: 'HIGH',
  },
  {
    group: /current liabilities/,
    name: /advance (from|received)|customer advance/,
    line: 'BS_ADVANCE_OTHER',
    confidence: 'MEDIUM',
  },
  {
    group: /current liabilities/,
    name: /interest (accrued|payable)/,
    line: 'BS_ACCRUED_INTEREST',
    confidence: 'MEDIUM',
  },
  {
    group: /loans & advances \(asset\)|current assets/,
    name: /deposit/,
    line: 'BS_DEPOSITS',
    confidence: 'MEDIUM',
  },
  {
    group: /capital account|reserves & surplus/,
    name: /reserve|surplus/,
    line: 'BS_RESERVE_OTHER',
    confidence: 'MEDIUM',
  },
];

function words(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9&()]+/g, ' ')
    .trim();
}

/**
 * The suggested line for a ledger, or undefined when no rule applies. The rule order matters: a more
 * specific rule (bad-debt provision) sits before the general one it would otherwise be mistaken for.
 */
export function suggestLedgerLine(args: {
  ledgerName: string;
  tallyGroup: string;
  primaryGroup: string;
}): LedgerSuggestion | undefined {
  const name = words(args.ledgerName);
  const groups = `${words(args.tallyGroup)} | ${words(args.primaryGroup)}`;
  for (const rule of RULES) {
    if (rule.group.test(groups) && rule.name.test(name) && isStatementLine(rule.line)) {
      return {
        line: rule.line,
        confidence: rule.confidence,
        reason: `Ledger name and its Tally group (${args.tallyGroup}) point to this line.`,
      };
    }
  }
  return undefined;
}

export interface SuggestionRow {
  ledgerName: string;
  line: StatementLineCode;
  confidence: 'HIGH' | 'MEDIUM';
  reason: string;
}

/**
 * Suggestions for every ledger that has no saved mapping. Ledgers the client has already mapped (last
 * year's mapping carries over) are never second-guessed.
 */
export function suggestForLedgers(
  ledgers: ReadonlyArray<{ ledgerName: string; tallyGroup: string; primaryGroup: string }>,
  saved: ReadonlyArray<{ ledgerName: string }>,
): SuggestionRow[] {
  const mapped = new Set(saved.map((entry) => entry.ledgerName));
  const rows: SuggestionRow[] = [];
  for (const ledger of ledgers) {
    if (mapped.has(ledger.ledgerName)) continue;
    const suggestion = suggestLedgerLine(ledger);
    if (suggestion) rows.push({ ledgerName: ledger.ledgerName, ...suggestion });
  }
  return rows;
}

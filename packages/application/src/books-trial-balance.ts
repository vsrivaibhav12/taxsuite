import { parseMoney, type Decimal } from '@taxsuite/tax-engine';
import { ServiceError } from './errors';

/**
 * Normalised trial balance of an accounting book (TallyPrime or any other source). This is the
 * contract between a source and the application: the file import below produces it, and the live
 * Tally connector, once its protocol is fixed, must produce the same shape (see `TallySource`).
 *
 * Every balance carries an explicit Dr/Cr side. Nothing here infers a sign (assumption A-041).
 */
export const TRIAL_BALANCE_SCHEMA_VERSION = 'svmd-tally-tb/1';
export const MAX_TRIAL_BALANCE_LEDGERS = 5000;
export const MAX_TRIAL_BALANCE_BYTES = 5 * 1024 * 1024;

export type BalanceSide = 'DR' | 'CR';

export interface SidedAmount {
  /** Non-negative decimal string with at most two decimal places. */
  amount: string;
  side: BalanceSide;
}

export interface TrialBalanceLedger {
  ledgerName: string;
  /** The ledger's immediate Tally group. */
  tallyGroup: string;
  /** The reserved primary group the ledger rolls up to, for example "Sales Accounts". */
  primaryGroup: string;
  opening: SidedAmount;
  debit: string;
  credit: string;
  closing: SidedAmount;
}

export interface TrialBalance {
  schemaVersion: typeof TRIAL_BALANCE_SCHEMA_VERSION;
  company: { name: string; guid?: string };
  /** The accounting period the snapshot covers, inclusive, as YYYY-MM-DD. */
  periodStart: string;
  periodEnd: string;
  connectorVersion?: string;
  ledgers: TrialBalanceLedger[];
}

const AMOUNT = /^\d{1,15}(\.\d{1,2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function bad(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

function text(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    bad(path, `${path} must be non-empty text of at most ${max} characters`);
  }
  return value.trim();
}

function amount(value: unknown, path: string): string {
  const raw = typeof value === 'number' ? String(value) : value;
  if (typeof raw !== 'string' || !AMOUNT.test(raw.trim())) {
    bad(path, `${path} must be a non-negative decimal with at most two places`);
  }
  return raw.trim();
}

function side(value: unknown, path: string): BalanceSide {
  const upper = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (upper !== 'DR' && upper !== 'CR') bad(path, `${path} must be DR or CR`);
  return upper;
}

function isoDate(value: unknown, path: string): string {
  const raw = text(value, path, 10);
  const match = DATE.exec(raw);
  if (!match) bad(path, `${path} must be a YYYY-MM-DD date`);
  const probe = new Date(0);
  probe.setUTCFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (probe.toISOString().slice(0, 10) !== raw) bad(path, `${path} must be a real calendar date`);
  return raw;
}

function sided(value: unknown, path: string): SidedAmount {
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  return {
    amount: amount(record['amount'], `${path}/amount`),
    side: side(record['side'], `${path}/side`),
  };
}

function checkLedgers(ledgers: TrialBalanceLedger[]): void {
  if (ledgers.length === 0) bad('/ledgers', 'the trial balance has no ledgers');
  if (ledgers.length > MAX_TRIAL_BALANCE_LEDGERS) {
    bad('/ledgers', `a trial balance may hold at most ${MAX_TRIAL_BALANCE_LEDGERS} ledgers`);
  }
  const seen = new Set<string>();
  for (const ledger of ledgers) {
    const key = ledger.ledgerName.toLowerCase();
    if (seen.has(key)) bad('/ledgers', `ledger "${ledger.ledgerName}" appears twice`);
    seen.add(key);
  }
}

/** Parses the normalised JSON form (the shape the live connector is expected to emit). */
export function parseTrialBalanceJson(content: string): TrialBalance {
  let document: unknown;
  try {
    document = JSON.parse(content);
  } catch {
    return bad('/content', 'the file is not valid JSON');
  }
  const root = (typeof document === 'object' && document !== null ? document : {}) as Record<
    string,
    unknown
  >;
  if (root['schemaVersion'] !== TRIAL_BALANCE_SCHEMA_VERSION) {
    bad('/schemaVersion', `schemaVersion must be ${TRIAL_BALANCE_SCHEMA_VERSION}`);
  }
  const company = (
    typeof root['company'] === 'object' && root['company'] !== null ? root['company'] : {}
  ) as Record<string, unknown>;
  const rows = root['ledgers'];
  if (!Array.isArray(rows)) bad('/ledgers', 'ledgers must be an array');
  const ledgers = rows.map((row, index): TrialBalanceLedger => {
    const at = `/ledgers/${index}`;
    const record = (typeof row === 'object' && row !== null ? row : {}) as Record<string, unknown>;
    return {
      ledgerName: text(record['ledgerName'], `${at}/ledgerName`, 200),
      tallyGroup: text(record['tallyGroup'], `${at}/tallyGroup`, 200),
      primaryGroup: text(record['primaryGroup'], `${at}/primaryGroup`, 200),
      opening: sided(record['opening'], `${at}/opening`),
      debit: amount(record['debit'], `${at}/debit`),
      credit: amount(record['credit'], `${at}/credit`),
      closing: sided(record['closing'], `${at}/closing`),
    };
  });
  checkLedgers(ledgers);
  const result: TrialBalance = {
    schemaVersion: TRIAL_BALANCE_SCHEMA_VERSION,
    company: {
      name: text(company['name'], '/company/name', 200),
      ...(typeof company['guid'] === 'string' ? { guid: company['guid'].slice(0, 100) } : {}),
    },
    periodStart: isoDate(root['periodStart'], '/periodStart'),
    periodEnd: isoDate(root['periodEnd'], '/periodEnd'),
    ledgers,
  };
  if (typeof root['connectorVersion'] === 'string') {
    result.connectorVersion = root['connectorVersion'].slice(0, 40);
  }
  if (result.periodEnd < result.periodStart) bad('/periodEnd', 'periodEnd precedes periodStart');
  return result;
}

const CSV_HEADER = [
  'ledger',
  'group',
  'primary group',
  'opening',
  'opening dr/cr',
  'debit',
  'credit',
  'closing',
  'closing dr/cr',
];

function csvRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] as string;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      cells.push(current.trim());
      current = '';
    } else current += char;
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses the CSV fallback. Preamble lines `Company,<name>`, `Period Start,<date>`, `Period End,<date>`
 * come first, then the header row `Ledger,Group,Primary Group,Opening,Opening Dr/Cr,Debit,Credit,Closing,Closing Dr/Cr`.
 */
export function parseTrialBalanceCsv(content: string): TrialBalance {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const meta = new Map<string, string>();
  let index = 0;
  for (; index < lines.length; index += 1) {
    const cells = csvRow(lines[index] as string);
    if ((cells[0] ?? '').toLowerCase() === CSV_HEADER[0]) break;
    meta.set((cells[0] ?? '').toLowerCase(), cells[1] ?? '');
  }
  if (index >= lines.length) bad('/content', 'the CSV has no header row starting with "Ledger"');
  const header = csvRow(lines[index] as string).map((cell) => cell.toLowerCase());
  if (CSV_HEADER.some((name, i) => header[i] !== name)) {
    bad('/content', `the CSV header must be: ${CSV_HEADER.join(', ')}`);
  }
  const ledgers = lines.slice(index + 1).map((line, row): TrialBalanceLedger => {
    const cells = csvRow(line);
    const at = `/ledgers/${row}`;
    return {
      ledgerName: text(cells[0], `${at}/ledgerName`, 200),
      tallyGroup: text(cells[1], `${at}/tallyGroup`, 200),
      primaryGroup: text(cells[2], `${at}/primaryGroup`, 200),
      opening: {
        amount: amount(cells[3] || '0', `${at}/opening/amount`),
        side: side(cells[4], `${at}/opening/side`),
      },
      debit: amount(cells[5] || '0', `${at}/debit`),
      credit: amount(cells[6] || '0', `${at}/credit`),
      closing: {
        amount: amount(cells[7] || '0', `${at}/closing/amount`),
        side: side(cells[8], `${at}/closing/side`),
      },
    };
  });
  checkLedgers(ledgers);
  const result: TrialBalance = {
    schemaVersion: TRIAL_BALANCE_SCHEMA_VERSION,
    company: { name: text(meta.get('company'), '/company/name', 200) },
    periodStart: isoDate(meta.get('period start'), '/periodStart'),
    periodEnd: isoDate(meta.get('period end'), '/periodEnd'),
    ledgers,
  };
  if (result.periodEnd < result.periodStart) bad('/periodEnd', 'periodEnd precedes periodStart');
  return result;
}

export type StatementClass = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'SUSPENSE';

/** Tally's reserved primary groups. A group not listed here is reported, never guessed. */
const PRIMARY_GROUP_CLASS: Readonly<Record<string, StatementClass>> = Object.freeze({
  'capital account': 'LIABILITY',
  'loans (liability)': 'LIABILITY',
  'current liabilities': 'LIABILITY',
  'fixed assets': 'ASSET',
  investments: 'ASSET',
  'current assets': 'ASSET',
  'misc. expenses (asset)': 'ASSET',
  'branch / divisions': 'ASSET',
  // A ledger sitting directly under Tally's root is its reserved "Profit & Loss A/c": the profit or
  // loss brought forward, which belongs with the owners' funds (assumption A-056).
  primary: 'LIABILITY',
  'suspense a/c': 'SUSPENSE',
  'sales accounts': 'INCOME',
  'direct incomes': 'INCOME',
  'indirect incomes': 'INCOME',
  'purchase accounts': 'EXPENSE',
  'direct expenses': 'EXPENSE',
  'indirect expenses': 'EXPENSE',
});

export function classifyPrimaryGroup(primaryGroup: string): StatementClass | undefined {
  return PRIMARY_GROUP_CLASS[primaryGroup.trim().toLowerCase()];
}

export interface BooksStatements {
  trialBalance: { totalDebit: string; totalCredit: string; difference: string };
  profitAndLoss: { income: string; expense: string; netProfit: string };
  balanceSheet: { assets: string; liabilities: string; difference: string };
  /** Primary groups the classifier does not know; their ledgers are left out of the statements. */
  unclassifiedGroups: string[];
  ledgerCount: number;
}

const ZERO = parseMoney('0');
const fixed = (value: Decimal): string => value.toFixed(2);

/** Debit-positive signed closing balance. */
function signed(balance: SidedAmount): Decimal {
  const value = parseMoney(balance.amount);
  return balance.side === 'DR' ? value : value.negated();
}

/**
 * Accounting tie-outs only: they are arithmetic over the book's own balances and say nothing about
 * tax. The trial balance must balance on closing balances, the profit and loss ledgers give the net
 * profit, and in a pre-closing trial balance assets less liabilities equal that profit (stock
 * valuation and year-end adjustments are outside this check, assumption A-041).
 */
export function deriveStatements(ledgers: readonly TrialBalanceLedger[]): BooksStatements {
  let debit = ZERO;
  let credit = ZERO;
  let income = ZERO;
  let expense = ZERO;
  let assets = ZERO;
  let liabilities = ZERO;
  const unclassified = new Set<string>();
  for (const ledger of ledgers) {
    const closing = signed(ledger.closing);
    if (closing.isPositive() && !closing.isZero()) debit = debit.plus(closing);
    else credit = credit.plus(closing.negated());
    const kind = classifyPrimaryGroup(ledger.primaryGroup);
    if (kind === undefined) {
      unclassified.add(ledger.primaryGroup);
    } else if (kind === 'INCOME') {
      income = income.plus(closing.negated());
    } else if (kind === 'EXPENSE') {
      expense = expense.plus(closing);
    } else if (kind === 'ASSET' || (kind === 'SUSPENSE' && closing.isPositive())) {
      assets = assets.plus(closing);
    } else {
      liabilities = liabilities.plus(closing.negated());
    }
  }
  const netProfit = income.minus(expense);
  return {
    trialBalance: {
      totalDebit: fixed(debit),
      totalCredit: fixed(credit),
      difference: fixed(debit.minus(credit)),
    },
    profitAndLoss: { income: fixed(income), expense: fixed(expense), netProfit: fixed(netProfit) },
    balanceSheet: {
      assets: fixed(assets),
      liabilities: fixed(liabilities),
      difference: fixed(assets.minus(liabilities).minus(netProfit)),
    },
    unclassifiedGroups: [...unclassified].sort(),
    ledgerCount: ledgers.length,
  };
}

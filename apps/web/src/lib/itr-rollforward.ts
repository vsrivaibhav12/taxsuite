import { DEDUCTION_CODE_CATALOGUE } from '@taxsuite/domain';
import {
  OTHER_SOURCE_CATEGORIES,
  categoryForItem,
  type OtherSourceCategoryCode,
} from './other-sources-schemas';
import type { IncomeHead } from './case-intake';

/**
 * Prior-year official ITR JSON roll-forward. The parser reads an export of the
 * taxpayer's previous return and proposes identity, bank accounts and income
 * heads for the new case. Everything it returns is a proposal (R12): nothing
 * here confirms a fact, and the UI must keep saying so. The parser is pure —
 * no I/O, no clock — and tolerant of the field-name drift between ITR schema
 * releases; anything it cannot locate is null, never guessed.
 */

export interface PriorBankAccount {
  bankName: string | null;
  ifsc: string | null;
  accountNumber: string | null;
  accountType: string | null;
}

export interface PriorYearProposal {
  /** The ITR form code found at the root (for example ITR1), if present. */
  formCode: string | null;
  assessmentYear: string | null;
  pan: string | null;
  displayName: string | null;
  address: string | null;
  mobile: string | null;
  email: string | null;
  bankAccounts: PriorBankAccount[];
  /** Income heads the prior return reported, as category suggestions. */
  suggestedHeads: IncomeHead[];
}

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** Depth-first search for the first key matching any of `names` (case-insensitive). */
function findValue(node: unknown, names: readonly string[]): unknown {
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findValue(item, names);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (!isRecord(node)) return undefined;
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  for (const [key, value] of Object.entries(node)) {
    if (wanted.has(key.toLowerCase()) && value !== null && value !== '') return value;
  }
  for (const value of Object.values(node)) {
    const hit = findValue(value, names);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function findText(node: unknown, names: readonly string[]): string | null {
  return text(findValue(node, names)) ?? null;
}

/** Searches candidate names in priority order so an exact key beats a generic fallback. */
function findValuePriority(node: unknown, names: readonly string[]): unknown {
  for (const name of names) {
    const hit = findValue(node, [name]);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function findTextPriority(node: unknown, names: readonly string[]): string | null {
  return text(findValuePriority(node, names)) ?? null;
}

/** Every array found under any of `names`, concatenated in document order. */
function findArrays(node: unknown, names: readonly string[]): unknown[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const out: unknown[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase()) && Array.isArray(child)) out.push(...child);
      else walk(child);
    }
  };
  walk(node);
  return out;
}

function fullName(value: unknown): string | null {
  if (isRecord(value)) {
    const parts = [
      findText(value, ['prefix']),
      findText(value, ['firstname']),
      findText(value, ['middlename']),
      findTextPriority(value, ['surname', 'lastname', 'surnameororgname', 'orgname']),
    ].filter((part): part is string => part !== null);
    if (parts.length > 0) return parts.join(' ');
    return null;
  }
  return text(value);
}

const HEAD_SCHEDULES: ReadonlyArray<{ schedules: readonly string[]; head: IncomeHead }> = [
  { schedules: ['ScheduleSalary', 'ScheduleS'], head: 'SALARY' },
  { schedules: ['ScheduleHP'], head: 'HOUSE_PROPERTY' },
  { schedules: ['ScheduleCG'], head: 'CAPITAL_GAINS' },
  { schedules: ['ScheduleBP'], head: 'BUSINESS_PROFESSION' },
  { schedules: ['ScheduleOS'], head: 'OTHER_SOURCES' },
];

function hasSchedule(node: unknown, names: readonly string[]): boolean {
  return findValue(node, names) !== undefined;
}

const MAX_BANK_ACCOUNTS = 20;

function assembleAddress(value: unknown): string | null {
  if (!isRecord(value)) return text(value);
  const parts = [
    findText(value, ['ResidenceNo', 'FlatNo', 'DoorNo']),
    findText(value, ['ResidenceName', 'PremisesName']),
    findText(value, ['RoadOrStreet', 'Street']),
    findText(value, ['LocalityOrArea', 'Locality', 'Area']),
    findText(value, ['CityOrTownOrDistrict', 'City', 'Town', 'District']),
    findText(value, ['State']),
    findText(value, ['PinCode', 'Pin']),
    findText(value, ['Country']),
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

export function parsePriorYearItr(raw: unknown): PriorYearProposal {
  const panRaw = findText(raw, ['PAN'])?.toUpperCase() ?? null;
  const pan = panRaw && PAN_PATTERN.test(panRaw) ? panRaw : null;

  const bankAccounts: PriorBankAccount[] = findArrays(raw, [
    'BankAccountDetails',
    'BankAccountDetail',
    'BankAccountDtls',
    'AddtnlBankDetails',
    'BankDetail',
    'BankDetails',
  ])
    .slice(0, MAX_BANK_ACCOUNTS)
    .map((entry) =>
      isRecord(entry)
        ? {
            bankName: findTextPriority(entry, ['BankName', 'Bank']),
            ifsc: findTextPriority(entry, ['IFSCCode', 'IFSC']),
            accountNumber: findTextPriority(entry, [
              'AccountNumber',
              'AccNumber',
              'BankAccountNumber',
              'BankAccNo',
              'AccountNo',
            ]),
            accountType: findTextPriority(entry, ['AccountType', 'TypeOfAccount']),
          }
        : { bankName: null, ifsc: null, accountNumber: null, accountType: null },
    );

  const suggestedHeads = HEAD_SCHEDULES.filter(({ schedules }) => hasSchedule(raw, schedules)).map(
    ({ head }) => head,
  );

  return {
    formCode: findTextPriority(raw, ['FormCode', 'FormName', 'ITRForm']),
    assessmentYear: findTextPriority(raw, ['AssessmentYear', 'AY']),
    pan,
    displayName: fullName(findValuePriority(raw, ['AssesseeName', 'TaxpayerName', 'Name'])),
    address: assembleAddress(findValuePriority(raw, ['AddressDetails', 'Address'])),
    mobile: findTextPriority(raw, ['MobileNo', 'MobileNumber', 'Mobile']),
    email: findTextPriority(raw, ['EmailAddress', 'EmailId', 'Email']),
    bankAccounts,
    suggestedHeads,
  };
}

/* -------------------------------------------------------------------------- */
/* Missing-item alert (advisory)                                               */
/* -------------------------------------------------------------------------- */

/**
 * Compares what the supplied prior-year return reported with what is entered in
 * this case and lists items that were present last year and are absent now, as
 * "confirm closed or missing document". It is a prompt to look, nothing more:
 * it never fills a value, changes data (R14), computes tax or decides that
 * anything is owed or allowed. It reads only the prior-year JSON the preparer
 * supplies; cases are not linked across years, so no earlier case in the system
 * is consulted. Key matching is tolerant, not verified against an archived
 * official schema release; an item it cannot recognise is simply not listed, so
 * an empty result is never evidence that nothing was missed.
 */
export type PriorItemKind = 'INCOME_HEAD' | 'OTHER_SOURCE' | 'DEDUCTION';

export interface PriorYearItem {
  kind: PriorItemKind;
  /** Income head, other-source category or deduction catalogue code. */
  code: string;
  label: string;
  /** The amount the prior return showed, as the decimal text found there; never computed with. */
  priorAmount: string | null;
}

export interface CurrentCaseInputs {
  incomeItems: ReadonlyArray<{
    headCode: string;
    subheadCode?: string | null;
    details?: Record<string, unknown> | null;
  }>;
  deductionClaims: ReadonlyArray<{ provisionCode: string }>;
  /** Capital transactions are entered separately from income items. */
  capitalTransactionCount?: number;
}

export const MISSING_ITEM_ACTION = 'CONFIRM_CLOSED_OR_MISSING_DOCUMENT' as const;

export interface MissingItemAlert extends PriorYearItem {
  action: typeof MISSING_ITEM_ACTION;
  message: string;
}

export interface MissingItemReport {
  /** Always the uploaded prior-year JSON; nothing else is consulted. */
  basis: 'UPLOADED_PRIOR_JSON_ONLY';
  priorAssessmentYear: string | null;
  /** Set when the supplied return is not the immediately preceding assessment year. */
  yearNote: string | null;
  priorItemCount: number;
  alerts: MissingItemAlert[];
}

const AMOUNT_TEXT = /^\d{1,16}(\.\d{1,2})?$/;

/** A decimal amount from a JSON leaf, or null when it is not a plain non-negative amount. */
function amountText(value: unknown): string | null {
  const raw =
    typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : typeof value === 'string'
        ? value.trim().replace(/,/g, '')
        : '';
  return AMOUNT_TEXT.test(raw) ? raw : null;
}

const isNonZero = (amount: string | null): amount is string =>
  amount !== null && /[1-9]/.test(amount);

/** First non-zero amount under any of `names`, searching the whole document in order. */
function firstNonZeroAmount(node: unknown, names: readonly string[]): string | null {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  let found: string | null = null;
  const walk = (value: unknown): void => {
    if (found !== null) return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase())) {
        const direct = amountText(child);
        if (isNonZero(direct)) {
          found = direct;
          return;
        }
      }
    }
    Object.values(value).forEach(walk);
  };
  walk(node);
  return found;
}

/**
 * Keys that never hold a money amount: addresses, identifiers, codes, dates and names. A schedule
 * is tested for presence only below keys that are not one of these, so a PIN code, a state code
 * or a TAN is never read as income.
 */
const NON_MONEY_KEY =
  /address|pin|state|country|code|phone|mobile|^tan|^pan|date|name|district|city|town|locality|area|road|street|flat|door|premises|residence|nature|desc|year|email|ifsc|account|number|status|type|sno|serial/i;

/** True when a non-zero money-like leaf exists below `node`, ignoring address and identifier keys. */
function hasMoneyLeaf(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(hasMoneyLeaf);
  if (isRecord(node)) {
    return Object.entries(node).some(
      ([key, child]) => !NON_MONEY_KEY.test(key) && hasMoneyLeaf(child),
    );
  }
  return isNonZero(amountText(node));
}

const HEAD_PRESENCE: ReadonlyArray<{
  head: IncomeHead;
  label: string;
  schedules: readonly string[];
  amountKeys: readonly string[];
}> = [
  {
    head: 'SALARY',
    label: 'Salary',
    schedules: ['ScheduleSalary', 'ScheduleS'],
    amountKeys: ['GrossSalary', 'Salary', 'IncomeFromSal'],
  },
  {
    head: 'HOUSE_PROPERTY',
    label: 'House property',
    schedules: ['ScheduleHP'],
    amountKeys: ['TotalIncomeOfHP'],
  },
  { head: 'CAPITAL_GAINS', label: 'Capital gains', schedules: ['ScheduleCG'], amountKeys: [] },
  {
    head: 'BUSINESS_PROFESSION',
    label: 'Business or profession',
    schedules: ['ScheduleBP'],
    amountKeys: [],
  },
];

/** Prior-return keys, matched case-insensitively, for each Other Sources category. */
const OTHER_SOURCE_KEYS: ReadonlyArray<{
  code: OtherSourceCategoryCode;
  keys: readonly string[];
}> = [
  {
    code: 'SAVINGS_ACCOUNT_INTEREST',
    keys: ['IntrstFrmSavingBank', 'InterestFromSavingsBank', 'SavingsInterest'],
  },
  {
    code: 'FIXED_DEPOSIT_INTEREST',
    keys: ['IntrstFrmTermDeposit', 'InterestFromDeposits', 'FDInterest'],
  },
  { code: 'DIVIDEND', keys: ['DividendGross', 'DividendIncome', 'Dividend'] },
];

/** `OthSrcNatureDesc`-style nature codes found in an other-sources list. */
const OTHER_SOURCE_NATURE: Readonly<Record<string, OtherSourceCategoryCode>> = {
  SAV: 'SAVINGS_ACCOUNT_INTEREST',
  IFD: 'FIXED_DEPOSIT_INTEREST',
  DIV: 'DIVIDEND',
};

/** Prior-return Chapter VI-A keys (lower case, letters and digits only) to catalogue codes. */
const DEDUCTION_KEYS: Readonly<Record<string, string>> = {
  section80c: 'SEC_80C',
  section80ccc: 'SEC_80CCC',
  section80ccdemployeeorse: 'SEC_80CCD_1',
  section80ccd1: 'SEC_80CCD_1',
  section80ccd1b: 'SEC_80CCD_1B',
  section80ccdemployer: 'SEC_80CCD_2',
  section80ccd2: 'SEC_80CCD_2',
  section80d: 'SEC_80D',
  section80dd: 'SEC_80DD',
  section80ddb: 'SEC_80DDB',
  section80e: 'SEC_80E',
  section80ee: 'SEC_80EE',
  section80eea: 'SEC_80EEA',
  section80eeb: 'SEC_80EEB',
  section80g: 'SEC_80G',
  section80gg: 'SEC_80GG',
  section80gga: 'SEC_80GGA',
  section80ggc: 'SEC_80GGC',
  section80tta: 'SEC_80TTA',
  section80ttb: 'SEC_80TTB',
  section80u: 'SEC_80U',
};

function otherSourceLabel(code: OtherSourceCategoryCode): string {
  return OTHER_SOURCE_CATEGORIES.find((category) => category.code === code)?.label ?? code;
}

/** Items the prior-year return reported with a non-zero amount, in a stable order. */
export function extractPriorYearItems(raw: unknown): PriorYearItem[] {
  const items: PriorYearItem[] = [];

  for (const entry of HEAD_PRESENCE) {
    const schedule = findValue(raw, entry.schedules);
    // The amount shown is only ever read from a head-specific key. A schedule that holds money
    // but no recognised amount key is reported without an amount rather than with a guess.
    const amount =
      firstNonZeroAmount(schedule, entry.amountKeys) ?? firstNonZeroAmount(raw, entry.amountKeys);
    if (amount !== null || (schedule !== undefined && hasMoneyLeaf(schedule))) {
      items.push({
        kind: 'INCOME_HEAD',
        code: entry.head,
        label: entry.label,
        priorAmount: amount,
      });
    }
  }

  const found = new Map<OtherSourceCategoryCode, string>();
  for (const entry of OTHER_SOURCE_KEYS) {
    const amount = firstNonZeroAmount(raw, entry.keys);
    if (amount !== null) found.set(entry.code, amount);
  }
  for (const row of findArrays(raw, ['OthersIncDtlsOthSrc'])) {
    if (!isRecord(row)) continue;
    const nature = findText(row, ['OthSrcNatureDesc'])?.toUpperCase() ?? '';
    const code = OTHER_SOURCE_NATURE[nature];
    const amount = firstNonZeroAmount(row, ['OthSrcOthAmount']);
    if (code && amount !== null && !found.has(code)) found.set(code, amount);
  }
  for (const entry of OTHER_SOURCE_KEYS) {
    const amount = found.get(entry.code);
    if (amount !== undefined) {
      items.push({
        kind: 'OTHER_SOURCE',
        code: entry.code,
        label: otherSourceLabel(entry.code),
        priorAmount: amount,
      });
    }
  }
  // Interest the return does not split: reported once as "Interest" under other sources.
  const unsplit = firstNonZeroAmount(findValue(raw, ['ScheduleOS']) ?? {}, ['Interest']);
  if (
    unsplit !== null &&
    !found.has('SAVINGS_ACCOUNT_INTEREST') &&
    !found.has('FIXED_DEPOSIT_INTEREST')
  ) {
    items.push({
      kind: 'OTHER_SOURCE',
      code: 'INTEREST_UNSPECIFIED',
      label: 'Interest income',
      priorAmount: unsplit,
    });
  }

  const deductions = new Map<string, string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const code = DEDUCTION_KEYS[key.toLowerCase().replace(/[^a-z0-9]/g, '')];
      const amount = code ? amountText(child) : null;
      if (code && isNonZero(amount)) {
        if (!deductions.has(code)) deductions.set(code, amount);
      } else {
        walk(child);
      }
    }
  };
  walk(raw);
  for (const entry of DEDUCTION_CODE_CATALOGUE) {
    const amount = deductions.get(entry.internalCode);
    if (amount !== undefined) {
      items.push({
        kind: 'DEDUCTION',
        code: entry.internalCode,
        label: `Chapter VI-A ${entry.label}`,
        priorAmount: amount,
      });
    }
  }
  return items;
}

function currentOtherSourceCategories(current: CurrentCaseInputs): Set<OtherSourceCategoryCode> {
  const categories = new Set<OtherSourceCategoryCode>();
  for (const item of current.incomeItems) {
    if (item.headCode !== 'OTHER_SOURCES') continue;
    const category = categoryForItem(item);
    if (category) categories.add(category);
  }
  return categories;
}

function yearPair(label: string | null): [number, number] | null {
  const match = label ? /(\d{4})\s*[-/–]\s*(\d{4}|\d{2})\b/.exec(label) : null;
  if (!match) return null;
  const start = Number(match[1]);
  return (start + 1) % 100 === Number((match[2] as string).slice(-2)) ? [start, start + 1] : null;
}

const yearText = (start: number): string => `${start}-${String(start + 1).slice(-2)}`;

function alertMessage(item: PriorYearItem): string {
  const amount = item.priorAmount ? ` (last year's return showed ${item.priorAmount})` : '';
  return `${item.label} appeared in last year's return${amount} but nothing is entered for it in this case. Confirm it has ended, or that a document is still to be collected.`;
}

export function findMissingItems(
  raw: unknown,
  current: CurrentCaseInputs,
  options: { caseAssessmentYear?: string | null } = {},
): MissingItemReport {
  const prior = extractPriorYearItems(raw);
  const heads = new Set(current.incomeItems.map((item) => item.headCode));
  if ((current.capitalTransactionCount ?? 0) > 0) heads.add('CAPITAL_GAINS');
  const categories = currentOtherSourceCategories(current);
  const claimed = new Set(
    current.deductionClaims.map((claim) => claim.provisionCode.toUpperCase()),
  );

  const absent = prior.filter((item) => {
    if (item.kind === 'INCOME_HEAD') return !heads.has(item.code);
    if (item.kind === 'DEDUCTION') return !claimed.has(item.code);
    if (item.code === 'INTEREST_UNSPECIFIED') {
      return (
        !categories.has('SAVINGS_ACCOUNT_INTEREST') && !categories.has('FIXED_DEPOSIT_INTEREST')
      );
    }
    return !categories.has(item.code as OtherSourceCategoryCode);
  });

  const priorAssessmentYear = findTextPriority(raw, ['AssessmentYear', 'AY']);
  const priorYear = yearPair(priorAssessmentYear);
  const caseYear = yearPair(options.caseAssessmentYear ?? null);
  const yearNote =
    priorYear && caseYear && priorYear[0] !== caseYear[0] - 1
      ? `The file is for assessment year ${yearText(priorYear[0])}, not the year before this case (${yearText(caseYear[0] - 1)}); the comparison may not mean what it seems.`
      : null;

  return {
    basis: 'UPLOADED_PRIOR_JSON_ONLY',
    priorAssessmentYear,
    yearNote,
    priorItemCount: prior.length,
    alerts: absent.map((item) => ({
      ...item,
      action: MISSING_ITEM_ACTION,
      message: alertMessage(item),
    })),
  };
}

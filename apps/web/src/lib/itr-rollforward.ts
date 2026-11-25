import type { IncomeHead } from './wizard';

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

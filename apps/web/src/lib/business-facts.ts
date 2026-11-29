import type { components } from '@taxsuite/api-client';

type TaxFact = components['schemas']['TaxFact'];

/**
 * The preparer answers the ITR-3 draft needs and the books cannot supply: stock, the accounting
 * method and the audit and filing-status questions. Codes and allowed values match what
 * `buildItr3Ay2026_27Draft` reads (packages/itr-adapters/src/itr3-*.ts); an answer outside the
 * list would be reported there as a gap, so the form only offers the listed values.
 */
export type BusinessFactKind = 'choice' | 'amount' | 'date';

export interface BusinessFactDefinition {
  code: string;
  label: string;
  group: 'STOCK' | 'ACCOUNTING' | 'AUDIT' | 'FILING';
  kind: BusinessFactKind;
  required: boolean;
  options?: readonly { value: string; label: string }[];
}

const YES_NO = [
  { value: 'Y', label: 'Yes' },
  { value: 'N', label: 'No' },
] as const;
const VALUATION = [
  { value: '1', label: 'Cost' },
  { value: '2', label: 'Net realisable value' },
  { value: '3', label: 'Lower of cost and net realisable value' },
] as const;

export const BUSINESS_FACT_GROUP_LABELS: Readonly<Record<BusinessFactDefinition['group'], string>> =
  Object.freeze({
    STOCK: 'Closing stock (not held in a Tally ledger)',
    ACCOUNTING: 'Accounting method and stock valuation',
    AUDIT: 'Audit questions',
    FILING: 'Filing status',
  });

export const BUSINESS_FACTS: readonly BusinessFactDefinition[] = Object.freeze([
  {
    code: 'BOOKS_STOCK_OPENING_FINISHED',
    label: 'Opening stock, finished goods',
    group: 'STOCK',
    kind: 'amount',
    required: true,
  },
  {
    code: 'BOOKS_STOCK_CLOSING_FINISHED',
    label: 'Closing stock, finished goods',
    group: 'STOCK',
    kind: 'amount',
    required: true,
  },
  {
    code: 'BOOKS_STOCK_OPENING_RAW_MATERIAL',
    label: 'Opening stock, raw material (manufacturing account)',
    group: 'STOCK',
    kind: 'amount',
    required: false,
  },
  {
    code: 'BOOKS_STOCK_OPENING_WIP',
    label: 'Opening stock, work in progress (manufacturing account)',
    group: 'STOCK',
    kind: 'amount',
    required: false,
  },
  {
    code: 'BOOKS_STOCK_CLOSING_RAW_MATERIAL',
    label: 'Closing stock, raw material',
    group: 'STOCK',
    kind: 'amount',
    required: false,
  },
  {
    code: 'BOOKS_STOCK_CLOSING_WIP',
    label: 'Closing stock, work in progress',
    group: 'STOCK',
    kind: 'amount',
    required: false,
  },
  {
    code: 'BOOKS_STOCK_CLOSING_STORES',
    label: 'Closing stock, stores and spares',
    group: 'STOCK',
    kind: 'amount',
    required: false,
  },
  {
    code: 'ACCOUNTING_METHOD',
    label: 'Method of accounting',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: [
      { value: 'MERC', label: 'Mercantile' },
      { value: 'CASH', label: 'Cash' },
    ],
  },
  {
    code: 'ACCOUNTING_METHOD_CHANGED',
    label: 'Method of accounting changed this year',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'STOCK_VALUATION_RAW_MATERIAL',
    label: 'Valuation of raw material',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: VALUATION,
  },
  {
    code: 'STOCK_VALUATION_FINISHED_GOODS',
    label: 'Valuation of finished goods',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: VALUATION,
  },
  {
    code: 'STOCK_VALUATION_METHOD_CHANGED',
    label: 'Stock valuation method changed this year',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'SCHEDULE_TPSA_APPLIES',
    label: 'Transactions with specified persons (Schedule TPSA) apply',
    group: 'ACCOUNTING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'AUDIT_LIABLE_44AA',
    label: 'Liable to maintain accounts under section 44AA',
    group: 'AUDIT',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'AUDIT_PRESUMPTIVE_DECLARED',
    label: 'Income declared under a presumptive scheme (44AD, 44ADA, 44AE)',
    group: 'AUDIT',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'AUDIT_LIABLE_44AB',
    label: 'Liable to tax audit under section 44AB',
    group: 'AUDIT',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'AUDIT_LIABLE_92E',
    label: 'Liable to a transfer pricing report under section 92E',
    group: 'AUDIT',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'AUDIT_ACCOUNTS_AUDITED_UNDER_OTHER_LAW',
    label: 'Accounts audited under any other law',
    group: 'AUDIT',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'RESIDENTIAL_STATUS',
    label: 'Residential status',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: [
      { value: 'RES', label: 'Resident' },
      { value: 'NRI', label: 'Non-resident' },
      { value: 'NOR', label: 'Resident but not ordinarily resident' },
    ],
  },
  {
    code: 'SEVENTH_PROVISO_139',
    label: 'Filing under the seventh proviso to section 139(1)',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'HELD_UNLISTED_EQ_SHARES',
    label: 'Held unlisted equity shares at any time in the year',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'FII_FPI',
    label: 'Foreign institutional investor or portfolio investor',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'FOREIGN_EXCHANGE_TRANSACTIONS',
    label: 'Foreign exchange transactions in the year',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: YES_NO,
  },
  {
    code: 'FOREIGN_ASSETS',
    label: 'Asset located outside India or signing authority in a foreign account',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: [
      { value: 'YES', label: 'Yes' },
      { value: 'NO', label: 'No' },
    ],
  },
  {
    code: 'ITR_DUE_DATE',
    label: 'Due date for this return',
    group: 'FILING',
    kind: 'choice',
    required: true,
    options: [
      { value: '2026-08-31', label: '31 August 2026' },
      { value: '2026-10-31', label: '31 October 2026' },
      { value: '2026-11-30', label: '30 November 2026' },
    ],
  },
]);

const AMOUNT = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

export function isValidAnswer(definition: BusinessFactDefinition, value: string): boolean {
  if (definition.kind === 'amount') return AMOUNT.test(value.trim());
  if (definition.kind === 'choice')
    return (definition.options ?? []).some((o) => o.value === value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export interface BusinessFactState {
  /** The answer in force: the confirmed value, else undefined. */
  confirmed: string | undefined;
  /** A proposed answer waiting for confirmation, newest first. */
  proposed: { id: string; value: string } | undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** What the case already holds for one question. */
export function factState(facts: readonly TaxFact[], code: string): BusinessFactState {
  const own = facts.filter((fact) => fact.factCode === code);
  const confirmed = own
    .filter((fact) => fact.status === 'CONFIRMED')
    .sort((a, b) => b.version - a.version)[0];
  const proposed = own
    .filter((fact) => fact.status === 'PROPOSED')
    .sort((a, b) => b.version - a.version)[0];
  const proposedValue = proposed ? textOf(proposed.value) : undefined;
  return {
    confirmed: confirmed ? textOf(confirmed.value) : undefined,
    proposed:
      proposed && proposedValue !== undefined
        ? { id: proposed.id, value: proposedValue }
        : undefined,
  };
}

/** Required questions with no confirmed answer, in form order. */
export function unansweredRequired(facts: readonly TaxFact[]): BusinessFactDefinition[] {
  return BUSINESS_FACTS.filter(
    (definition) =>
      definition.required && factState(facts, definition.code).confirmed === undefined,
  );
}

/** The body to POST for one answer; amounts are normalised to two decimals. */
export function factPayload(
  definition: BusinessFactDefinition,
  value: string,
): { factCode: string; value: string; valueType: string; sourceReference: string } {
  const trimmed = value.trim();
  const normalised =
    definition.kind === 'amount'
      ? trimmed.includes('.')
        ? trimmed.padEnd(trimmed.indexOf('.') + 3, '0')
        : `${trimmed}.00`
      : trimmed;
  return {
    factCode: definition.code,
    value: normalised,
    valueType: definition.kind === 'amount' ? 'DECIMAL' : 'STRING',
    sourceReference: 'Preparer entry (business questions)',
  };
}

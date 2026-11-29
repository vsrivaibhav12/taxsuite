import { describe, expect, it } from 'vitest';
import {
  buildInputState,
  inputStateSha256,
  resolveBookStatements,
  type BookStatementsSource,
} from './tax-inputs';

/**
 * The confirmed books import is frozen with the case's inputs (assumption A-097), so a re-import or
 * a mapping change changes the input hash and the snapshot stops being current.
 */
const IMPORT_ID = '00000000-0000-4000-8000-000000000b01';

function source(mappedLine: string | null = null): BookStatementsSource {
  return {
    importId: IMPORT_ID,
    snapshotSha256: 'a'.repeat(64),
    companyName: 'Synthetic Traders (test)',
    periodStart: '2025-04-01',
    periodEnd: '2026-03-31',
    ledgers: [
      {
        ledgerName: 'Sundry Debtors',
        tallyGroup: 'Sundry Debtors',
        primaryGroup: 'Current Assets',
        closingAmount: '360000.00',
        closingSide: 'DR',
        mappedLine: null,
      },
      {
        ledgerName: 'Sales',
        tallyGroup: 'Sales Accounts',
        primaryGroup: 'Sales Accounts',
        closingAmount: '1000000.00',
        closingSide: 'CR',
        mappedLine,
      },
    ],
  };
}

const EMPTY_STATE = {
  facts: [],
  income: [],
  deductions: [],
  credits: [],
  elections: [],
  losses: [],
  capitalTransactions: [],
};

describe('books frozen with the inputs', () => {
  it('resolves a line from the saved mapping, else the group default, else null', () => {
    const [frozen] = resolveBookStatements([source('PL_SALES_GOODS')]);
    expect(frozen?.ledgers.map((ledger) => ledger.line)).toEqual(['BS_DEBTORS', 'PL_SALES_GOODS']);
    const [undecided] = resolveBookStatements([source(null)]);
    expect(undecided?.ledgers[1]?.line).toBeNull();
  });

  it('changes the input hash when a mapping changes', () => {
    const hash = (mapped: string | null) =>
      inputStateSha256(
        buildInputState({
          ...EMPTY_STATE,
          bookStatements: resolveBookStatements([source(mapped)]),
        }),
      );
    expect(hash('PL_SALES_GOODS')).not.toBe(hash('PL_SALES_SERVICES'));
    expect(hash('PL_SALES_GOODS')).toBe(hash('PL_SALES_GOODS'));
  });

  it('changes the input hash when the import is replaced', () => {
    const base = resolveBookStatements([source('PL_SALES_GOODS')]);
    const replaced = base.map((entry) => ({ ...entry, snapshotSha256: 'b'.repeat(64) }));
    expect(inputStateSha256(buildInputState({ ...EMPTY_STATE, bookStatements: base }))).not.toBe(
      inputStateSha256(buildInputState({ ...EMPTY_STATE, bookStatements: replaced })),
    );
  });

  it('treats a snapshot taken before books existed as having none', () => {
    const withoutKey = buildInputState(EMPTY_STATE) as unknown as Record<string, unknown>;
    const stored = { ...withoutKey };
    delete stored['bookStatements'];
    expect(inputStateSha256(stored)).toBe(inputStateSha256(withoutKey));
    expect(inputStateSha256(stored)).not.toBeNull();
  });
});

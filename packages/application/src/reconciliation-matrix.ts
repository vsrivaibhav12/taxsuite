import type { ImportReconciliationInput, ImportedFact } from './import-reconciliation';

/**
 * Four-way comparison of one amount per category across the sources a reviewer has to reconcile:
 * Form 16 (Tally books are not mapped, see MATRIX_LIMITATIONS), Form 26AS, AIS/TIS and the entered
 * schedules. Pure and exact (paise as bigint, no tolerance, no float). It reads the same input as
 * reconcileImports and changes nothing: it is a view for a reviewer, never a computation input.
 * ASSUMPTION_OWNER_UNVERIFIED: which source cells exist per category (see the row notes below).
 */
export type MatrixCategory = 'SALARY' | 'SAVINGS_INTEREST' | 'FD_INTEREST' | 'TDS';
export type MatrixSource = 'FORM16_BOOKS' | 'FORM_26AS' | 'AIS' | 'ENTERED';

export const MATRIX_SOURCES: readonly MatrixSource[] = [
  'FORM16_BOOKS',
  'FORM_26AS',
  'AIS',
  'ENTERED',
];
export const MATRIX_CATEGORIES: readonly MatrixCategory[] = [
  'SALARY',
  'SAVINGS_INTEREST',
  'FD_INTEREST',
  'TDS',
];

export const MATRIX_LIMITATIONS: readonly string[] = Object.freeze([
  'The Form 16 / books column carries Form 16 facts only; Tally ledger balances are not mapped to these categories.',
  'Form 26AS reports no salary or savings/FD interest amount that is comparable here, so those cells stay empty.',
  'TDS entries repeated within one source (same deductor TAN, section, amount and date) are counted once per source.',
]);

export interface MatrixDifference {
  source: Exclude<MatrixSource, 'ENTERED'>;
  /** The source amount minus the entered amount; null when either is absent. */
  versusEntered: string | null;
}

export interface MatrixRow {
  category: MatrixCategory;
  label: string;
  cells: Record<MatrixSource, string | null>;
  differences: MatrixDifference[];
  /** Largest cell minus smallest cell across the sources that report; null with fewer than two. */
  spread: string | null;
  /** True when at least two sources report and all that do agree to the paisa. */
  allAgree: boolean;
  notes: string[];
}

export interface ReconciliationMatrix {
  rows: MatrixRow[];
  limitations: string[];
}

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

function toPaise(value: unknown): bigint | null {
  if (typeof value !== 'string' || !MONEY.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

function fromPaise(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function facts(imports: readonly ImportedFact[], source: string, recordType: string) {
  return imports.filter((fact) => {
    const value = record(fact.value);
    return value['source'] === source && value['recordType'] === recordType;
  });
}

function sumReported(list: readonly ImportedFact[], field: string): bigint | null {
  if (list.length === 0) return null;
  return list.reduce((total, fact) => total + (toPaise(record(fact.value)[field]) ?? 0n), 0n);
}

/** Tax deducted of the entries of one source, each distinct entry counted once. */
function tdsOnce(list: readonly ImportedFact[]): bigint | null {
  if (list.length === 0) return null;
  const seen = new Set<string>();
  let total = 0n;
  for (const fact of list) {
    const value = record(fact.value);
    const amount = toPaise(value['taxDeducted']);
    if (amount === null) continue;
    const key = [value['partyTan'], value['section'], amount.toString(), value['transactionDate']]
      .map(String)
      .join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    total += amount;
  }
  return total;
}

export function buildReconciliationMatrix(input: ImportReconciliationInput): ReconciliationMatrix {
  const imports = input.imports;
  const enteredSalary =
    input.salary.length === 0
      ? null
      : input.salary.reduce((total, row) => {
          const taxable =
            row.taxable !== null
              ? toPaise(row.taxable)
              : (toPaise(row.gross) ?? 0n) - (toPaise(row.exempt) ?? 0n);
          return total + (taxable ?? 0n);
        }, 0n);

  const interestRows = (
    pick: (row: (typeof input.otherSources)[number]) => boolean,
  ): bigint | null => {
    const rows = input.otherSources.filter(pick);
    return rows.length === 0 ? null : rows.reduce((t, r) => t + (toPaise(r.gross) ?? 0n), 0n);
  };
  const enteredSavings = interestRows(
    (row) =>
      row.sourceCategory === 'SAVINGS_ACCOUNT_INTEREST' || row.subheadCode === 'BANK_INTEREST',
  );
  const enteredFd = interestRows(
    (row) =>
      row.sourceCategory === 'FIXED_DEPOSIT_INTEREST' ||
      row.subheadCode === 'FIXED_DEPOSIT_INTEREST',
  );
  const credits = input.credits.filter((credit) => credit.creditType === 'TDS');
  const enteredTds =
    credits.length === 0 ? null : credits.reduce((t, c) => t + (toPaise(c.amount) ?? 0n), 0n);

  const spec: Array<{
    category: MatrixCategory;
    label: string;
    cells: Record<MatrixSource, bigint | null>;
    notes: string[];
  }> = [
    {
      category: 'SALARY',
      label: 'Salary (taxable)',
      cells: {
        FORM16_BOOKS: toPaise(input.form16.salaryTaxable),
        FORM_26AS: null,
        AIS: sumReported(facts(imports, 'AIS', 'SALARY'), 'reportedAmount'),
        ENTERED: enteredSalary,
      },
      notes: ['Form 26AS shows tax deducted on salary, not the taxable amount.'],
    },
    {
      category: 'SAVINGS_INTEREST',
      label: 'Savings account interest',
      cells: {
        FORM16_BOOKS: null,
        FORM_26AS: null,
        AIS: sumReported(facts(imports, 'AIS', 'SAVINGS_INTEREST'), 'reportedAmount'),
        ENTERED: enteredSavings,
      },
      notes: [],
    },
    {
      category: 'FD_INTEREST',
      label: 'Fixed deposit interest',
      cells: {
        FORM16_BOOKS: null,
        FORM_26AS: null,
        AIS: sumReported(facts(imports, 'AIS', 'FD_INTEREST'), 'reportedAmount'),
        ENTERED: enteredFd,
      },
      notes: [],
    },
    {
      category: 'TDS',
      label: 'Tax deducted at source',
      cells: {
        FORM16_BOOKS: toPaise(input.form16.tdsDeducted),
        FORM_26AS: tdsOnce(facts(imports, 'FORM_26AS', 'TDS')),
        AIS: tdsOnce(facts(imports, 'AIS', 'TDS')),
        ENTERED: enteredTds,
      },
      notes: ['Repeated entries within one source are counted once.'],
    },
  ];

  const rows = spec.map((row): MatrixRow => {
    const present = MATRIX_SOURCES.map((source) => row.cells[source]).filter(
      (value): value is bigint => value !== null,
    );
    const min = present.reduce((m, v) => (v < m ? v : m), present[0] ?? 0n);
    const max = present.reduce((m, v) => (v > m ? v : m), present[0] ?? 0n);
    const entered = row.cells.ENTERED;
    return {
      category: row.category,
      label: row.label,
      cells: Object.fromEntries(
        MATRIX_SOURCES.map((source) => {
          const value = row.cells[source];
          return [source, value === null ? null : fromPaise(value)];
        }),
      ) as Record<MatrixSource, string | null>,
      differences: (['FORM16_BOOKS', 'FORM_26AS', 'AIS'] as const).map((source) => {
        const value = row.cells[source];
        return {
          source,
          versusEntered: value === null || entered === null ? null : fromPaise(value - entered),
        };
      }),
      spread: present.length < 2 ? null : fromPaise(max - min),
      allAgree: present.length >= 2 && max === min,
      notes: row.notes,
    };
  });
  return { rows, limitations: [...MATRIX_LIMITATIONS] };
}

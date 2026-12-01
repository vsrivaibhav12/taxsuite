/**
 * Reads the four-way matrix the server stores on an imports reconciliation run (summary.matrix).
 * The amounts are decimal strings computed server-side; this file only validates the shape and
 * labels it, so nothing is recomputed in the browser (R6). A run made before the matrix existed
 * has none, and the view then says so instead of guessing.
 */
export const MATRIX_SOURCE_ORDER = ['FORM16_BOOKS', 'FORM_26AS', 'AIS', 'ENTERED'] as const;
export type MatrixSource = (typeof MATRIX_SOURCE_ORDER)[number];

export const MATRIX_SOURCE_LABELS: Readonly<Record<MatrixSource, string>> = Object.freeze({
  FORM16_BOOKS: 'Form 16 / books',
  FORM_26AS: 'Form 26AS',
  AIS: 'AIS / TIS',
  ENTERED: 'Entered schedules',
});

export interface MatrixRowView {
  category: string;
  label: string;
  cells: Record<MatrixSource, string | null>;
  differences: Array<{ source: string; versusEntered: string | null }>;
  spread: string | null;
  allAgree: boolean;
  notes: string[];
}

export interface MatrixView {
  rows: MatrixRowView[];
  limitations: string[];
}

const MONEY = /^-?(0|[1-9][0-9]{0,15})\.[0-9]{2}$/;

function amountOrNull(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' && MONEY.test(value) ? value : undefined;
}

export function matrixFromSummary(summary: unknown): MatrixView | null {
  const root =
    summary !== null && typeof summary === 'object' ? (summary as Record<string, unknown>) : {};
  const matrix = root['matrix'];
  if (matrix === null || typeof matrix !== 'object') return null;
  const rowsRaw = (matrix as Record<string, unknown>)['rows'];
  if (!Array.isArray(rowsRaw)) return null;
  const rows: MatrixRowView[] = [];
  for (const raw of rowsRaw) {
    if (raw === null || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const cellsRaw = row['cells'];
    if (cellsRaw === null || typeof cellsRaw !== 'object') return null;
    const cells = {} as Record<MatrixSource, string | null>;
    for (const source of MATRIX_SOURCE_ORDER) {
      const amount = amountOrNull((cellsRaw as Record<string, unknown>)[source]);
      if (amount === undefined) return null;
      cells[source] = amount;
    }
    const spread = amountOrNull(row['spread']);
    if (
      typeof row['category'] !== 'string' ||
      typeof row['label'] !== 'string' ||
      spread === undefined
    ) {
      return null;
    }
    const differences = Array.isArray(row['differences'])
      ? (row['differences'] as unknown[]).flatMap((entry) => {
          const diff = entry as Record<string, unknown> | null;
          const amount = amountOrNull(diff?.['versusEntered']);
          return diff && typeof diff['source'] === 'string' && amount !== undefined
            ? [{ source: diff['source'], versusEntered: amount }]
            : [];
        })
      : [];
    rows.push({
      category: row['category'],
      label: row['label'],
      cells,
      differences,
      spread,
      allAgree: row['allAgree'] === true,
      notes: Array.isArray(row['notes']) ? (row['notes'] as unknown[]).map(String) : [],
    });
  }
  const limitations = (matrix as Record<string, unknown>)['limitations'];
  return { rows, limitations: Array.isArray(limitations) ? limitations.map(String) : [] };
}

/** How a row reads at a glance. A single reporting source is not a match. */
export function rowVerdict(row: MatrixRowView): 'agree' | 'differ' | 'single' | 'empty' {
  const present = MATRIX_SOURCE_ORDER.filter((source) => row.cells[source] !== null).length;
  if (present === 0) return 'empty';
  if (present === 1) return 'single';
  return row.allAgree ? 'agree' : 'differ';
}

export const VERDICT_LABELS: Readonly<Record<ReturnType<typeof rowVerdict>, string>> =
  Object.freeze({
    agree: 'All sources agree',
    differ: 'Sources differ',
    single: 'Only one source reports',
    empty: 'Nothing reported',
  });

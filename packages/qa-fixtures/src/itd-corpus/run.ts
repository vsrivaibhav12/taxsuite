import type { IncomeItem, TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import { ITD_CORPUS, type ItdCase } from './corpus';

const COMPUTED_AT = '2026-07-28T10:00:00Z';

/** What the engine says for a case, in the same columns the operator fills from the ITD utility. */
export interface EngineRow {
  caseId: string;
  oldTotalIncome: string;
  oldTax: string;
  newTotalIncome: string;
  newTax: string;
  interest234A: string;
  interest234B: string;
  interest234C: string;
  fee234F: string;
  /** Reasons the engine refused or qualified a figure; empty when it computed cleanly. */
  notes: string[];
}

/**
 * Columns of the results file. Totals are per regime; interest and fee are for the new regime, which
 * is the default when no regime is elected. The utility reports whole rupees, so the engine's paise
 * are rounded half-up to a rupee before they are compared.
 */
export const RESULT_COLUMNS = [
  'old_total_income',
  'old_tax_before_interest',
  'new_total_income',
  'new_tax_before_interest',
  'interest_234a',
  'interest_234b',
  'interest_234c',
  'fee_234f',
] as const;
export type ResultColumn = (typeof RESULT_COLUMNS)[number];

export function runEngine(item: ItdCase): EngineRow {
  const output: TaxComputationOutput = computeTaxCase({
    input: item.input,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: COMPUTED_AT,
    mode: 'PREVIEW',
    snapshot: {
      id: '00000000-0000-4000-8000-00000000d1ff',
      sha256: 'd'.repeat(64),
      confirmed: false,
    },
  });
  const regime = (code: 'OLD' | 'NEW') => {
    const entry = output.regimeComparison?.find((candidate) => candidate.regimeCode === code);
    return {
      totalIncome: entry?.totalIncome ?? '',
      tax: entry?.taxBeforeInterest ?? '',
    };
  };
  const component = (code: string): string =>
    output.interest.components.find((entry) => entry.code === code)?.amount ?? '';
  const old = regime('OLD');
  const next = regime('NEW');
  const notes = output.warnings
    .filter(
      (warning) =>
        warning.code !== 'PREVIEW_MODE' &&
        (warning.severity === 'BLOCKER' || warning.code.startsWith('PREVIEW_')),
    )
    .map((warning) => `${warning.code}: ${warning.message}`);
  return {
    caseId: item.id,
    oldTotalIncome: old.totalIncome,
    oldTax: old.tax,
    newTotalIncome: next.totalIncome,
    newTax: next.tax,
    interest234A: component('S234A'),
    interest234B: component('S234B'),
    interest234C: component('S234C'),
    fee234F: component('S234F'),
    notes,
  };
}

function rupees(value: string | number): string {
  const text = String(value);
  if (text === '' || Number.isNaN(Number(text))) return text;
  return Number(text).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function describeIncome(item: IncomeItem): string {
  const details = item.details ?? {};
  const label = (() => {
    if (item.headCode === 'SALARY') return 'Salary';
    if (item.headCode === 'HOUSE_PROPERTY') {
      return `House property (${String(details['propertyType'] ?? '')})`;
    }
    if (item.headCode === 'BUSINESS_PROFESSION') {
      return `Presumptive business ${String(details['scheme'] ?? '')}`;
    }
    return `Other sources: ${String(item.subheadCode ?? '')}`;
  })();
  if (item.headCode === 'BUSINESS_PROFESSION') {
    return `${label}: receipts by digital modes ${rupees(String(details['receiptsDigital'] ?? '0'))}, other receipts ${rupees(String(details['receiptsOther'] ?? '0'))}`;
  }
  if (item.headCode === 'HOUSE_PROPERTY') {
    return `${label}: annual value / rent ${rupees(item.grossAmount)}, municipal taxes ${rupees(String(details['localTaxes'] ?? '0'))}, loan interest ${rupees(String(details['interestOnBorrowedCapital'] ?? '0'))}`;
  }
  return `${label}: ${rupees(item.grossAmount)}`;
}

/** The plain-English lines a person keys into the utility for this case. */
export function entryLines(input: TaxCaseInput): string[] {
  const lines: string[] = [
    'Resident individual, original return, AY 2026-27. Enter every regime result.',
  ];
  const dob = input.facts.find((fact) => fact.factCode === 'TAXPAYER.DOB');
  if (dob) lines.push(`Date of birth: ${String(dob.value)}`);
  const filing = input.facts.find((fact) => fact.factCode === 'ITR_FILING_DATE');
  lines.push(`Return filed on ${String(filing?.value)} (due date 31 July 2026)`);
  for (const item of input.incomeItems) lines.push(describeIncome(item));
  for (const txn of input.capitalTransactions) {
    lines.push(
      `Capital asset ${txn.assetClass}: bought ${txn.acquisitionDate}, sold ${txn.transferDate}, sale value ${rupees(txn.grossConsideration ?? '0')}, cost ${rupees(txn.acquisitionCost ?? '0')}, STT paid`,
    );
  }
  for (const claim of input.deductions) {
    const extra = Object.entries(claim.details ?? {})
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(', ');
    lines.push(
      `Deduction ${claim.provisionCode.replace('SEC_', '')}: ${rupees(claim.claimedAmount)}${extra ? ` (${extra})` : ''}`,
    );
  }
  for (const credit of input.credits) {
    lines.push(
      `${credit.creditType.replace(/_/g, ' ')} paid: ${rupees(credit.amountClaimed)}${credit.paymentDate ? ` on ${credit.paymentDate}` : ''}`,
    );
  }
  return lines;
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The sheet handed to the person who runs the utility: one block per case. */
export function entrySheetMarkdown(): string {
  const parts = [
    '# ITD utility entry sheet, AY 2026-27',
    '',
    'Key each case into the Income Tax Department offline utility and record the figures it shows in',
    '`itd-results.csv` (one row per case, same column names as `results-template.csv`). Leave a cell empty when',
    'the utility does not show it. Do not copy engine figures; the point is an independent result.',
    'The cases are invented. Use any placeholder PAN and name the utility asks for.',
    '',
  ];
  for (const item of ITD_CORPUS) {
    parts.push(`## ${item.id}: ${item.title}`, '');
    for (const line of entryLines(item.input)) parts.push(`- ${line}`);
    parts.push('');
  }
  return parts.join('\n');
}

/** Empty results file: the identifying columns filled, every utility column blank. */
export function resultsTemplateCsv(): string {
  const header = ['case_id', 'category', 'title', ...RESULT_COLUMNS].join(',');
  const rows = ITD_CORPUS.map((item) =>
    [item.id, item.category, csvCell(item.title), ...RESULT_COLUMNS.map(() => '')].join(','),
  );
  return [header, ...rows, ''].join('\n');
}

export function engineRowsCsv(rows: readonly EngineRow[]): string {
  const header = ['case_id', ...RESULT_COLUMNS, 'notes'].join(',');
  const lines = rows.map((row) =>
    [
      row.caseId,
      row.oldTotalIncome,
      row.oldTax,
      row.newTotalIncome,
      row.newTax,
      row.interest234A,
      row.interest234B,
      row.interest234C,
      row.fee234F,
      csvCell(row.notes.join(' | ')),
    ].join(','),
  );
  return [header, ...lines, ''].join('\n');
}

export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value !== '')) rows.push(row);
  const [header = [], ...body] = rows;
  return body.map((values) =>
    Object.fromEntries(
      header.map((name, position) => [name.trim(), (values[position] ?? '').trim()]),
    ),
  );
}

export type Verdict = 'MATCH' | 'ROUNDING' | 'DIFFERENT' | 'NOT_RECORDED' | 'ENGINE_NO_FIGURE';

export interface CellResult {
  column: ResultColumn;
  engine: string;
  itd: string;
  /** Engine minus ITD, in rupees; null when either side is missing. */
  difference: number | null;
  verdict: Verdict;
}

export interface CaseReport {
  caseId: string;
  title: string;
  cells: CellResult[];
  notes: string[];
  verdict: 'MATCH' | 'DIFFERENT' | 'INCOMPLETE';
}

const engineValue = (row: EngineRow, column: ResultColumn): string =>
  ({
    old_total_income: row.oldTotalIncome,
    old_tax_before_interest: row.oldTax,
    new_total_income: row.newTotalIncome,
    new_tax_before_interest: row.newTax,
    interest_234a: row.interest234A,
    interest_234b: row.interest234B,
    interest_234c: row.interest234C,
    fee_234f: row.fee234F,
  })[column];

/** Half-up to a whole rupee, the unit the utility reports in. */
function wholeRupees(value: string): number {
  const number = Number(value);
  return number < 0 ? -Math.round(-number) : Math.round(number);
}

/**
 * Compares the engine with what the utility showed. A difference within Rs 10 where the utility's
 * figure is a multiple of 10 is reported as ROUNDING (sections 288A and 288B round totals and tax to
 * the nearest ten rupees), not as a disagreement; anything else is DIFFERENT and needs a person.
 */
export function compareCell(column: ResultColumn, engine: string, itd: string): CellResult {
  if (itd === '') return { column, engine, itd, difference: null, verdict: 'NOT_RECORDED' };
  if (engine === '') return { column, engine, itd, difference: null, verdict: 'ENGINE_NO_FIGURE' };
  const ours = wholeRupees(engine);
  const theirs = Number(itd.replace(/,/g, ''));
  if (Number.isNaN(theirs))
    return { column, engine, itd, difference: null, verdict: 'NOT_RECORDED' };
  const difference = ours - theirs;
  const verdict: Verdict =
    difference === 0
      ? 'MATCH'
      : Math.abs(difference) <= 10 && theirs % 10 === 0
        ? 'ROUNDING'
        : 'DIFFERENT';
  return { column, engine, itd, difference, verdict };
}

export function diffAgainstUtility(recorded: ReadonlyArray<Record<string, string>>): {
  reports: CaseReport[];
  summary: Record<string, number>;
} {
  const byId = new Map(recorded.map((row) => [row['case_id'] ?? '', row]));
  const reports: CaseReport[] = ITD_CORPUS.map((item) => {
    const engine = runEngine(item);
    const row = byId.get(item.id) ?? {};
    const cells = RESULT_COLUMNS.map((column) =>
      compareCell(column, engineValue(engine, column), row[column] ?? ''),
    );
    const recordedCells = cells.filter((cell) => cell.verdict !== 'NOT_RECORDED');
    const verdict: CaseReport['verdict'] =
      recordedCells.length === 0
        ? 'INCOMPLETE'
        : recordedCells.some((cell) => cell.verdict === 'DIFFERENT')
          ? 'DIFFERENT'
          : 'MATCH';
    return { caseId: item.id, title: item.title, cells, notes: engine.notes, verdict };
  });
  const summary: Record<string, number> = { MATCH: 0, DIFFERENT: 0, INCOMPLETE: 0 };
  for (const report of reports) summary[report.verdict] = (summary[report.verdict] ?? 0) + 1;
  return { reports, summary };
}

export function reportMarkdown(
  reports: readonly CaseReport[],
  summary: Record<string, number>,
): string {
  const lines = [
    '# Engine vs ITD utility, AY 2026-27',
    '',
    `Cases: ${reports.length}. Match: ${summary['MATCH']}. Different: ${summary['DIFFERENT']}. Not yet recorded: ${summary['INCOMPLETE']}.`,
    '',
    'A difference is not a verdict on who is right. Check the utility version and the entered case first.',
    '',
  ];
  for (const report of reports.filter((entry) => entry.verdict === 'DIFFERENT')) {
    lines.push(`## ${report.caseId}: ${report.title}`, '');
    lines.push(
      '| Column | Engine | ITD | Difference | Verdict |',
      '| --- | ---: | ---: | ---: | --- |',
    );
    for (const cell of report.cells.filter((entry) => entry.verdict !== 'NOT_RECORDED')) {
      lines.push(
        `| ${cell.column} | ${cell.engine} | ${cell.itd} | ${cell.difference ?? ''} | ${cell.verdict} |`,
      );
    }
    if (report.notes.length > 0) lines.push('', `Engine notes: ${report.notes.join(' / ')}`);
    lines.push('');
  }
  return lines.join('\n');
}

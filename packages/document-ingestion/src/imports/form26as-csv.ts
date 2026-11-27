import type { DocumentExtractor, ExtractionInput, ExtractionResult } from '../index';
import {
  SPEC_STATUS,
  amount,
  candidate,
  date,
  declaredIdentityOf,
  declaredPan,
  failed,
  isCalendarDate,
  recordFactCode,
  reject,
  sourceFact,
  tan,
  text,
} from './common';

export const FORM26AS_CSV_CODE = 'form26as.csv';
export const FORM26AS_CSV_VERSION = '1.0.0';
export const FORM26AS_CONTRACT = 'taxsuite.form26as.v1';

const REQUIRED_COLUMNS = [
  'section',
  'deductorName',
  'deductorTan',
  'amountPaid',
  'taxDeducted',
  'taxDeposited',
  'transactionDate',
  'bookingStatus',
] as const;
const SECTION = /^[0-9A-Za-z()]{1,12}$/;
const BOOKING = /^[A-Za-z]{1,5}$/;

/** Minimal RFC 4180 reader: quoted fields, doubled quotes, comma separated. */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index] as string;
    if (quoted) {
      if (char === '"') {
        if (content[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && content[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) reject(FORM26AS_CONTRACT, 'a quoted field is not closed');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Form 26AS import adapter for the TaxSuite Form 26AS contract v1 (CSV). The
 * department's TRACES statement is available as HTML, PDF, Excel and text; none
 * is a JSON export and no record layout for them was found, so a raw download is
 * not read here. The contract is a plain table: comment lines `#contract=` and
 * `#retrievedOn=` (optionally `#origin=` and `#assessmentYear=`), a header row,
 * then one TDS credit per row. From Tax Year 2026-27 the statement is the Annual
 * Tax Statement (Form 168); that layout is not assumed either.
 */
export class Form26asCsvExtractor implements DocumentExtractor {
  readonly descriptor = Object.freeze({
    extractorCode: FORM26AS_CSV_CODE,
    parserVersion: FORM26AS_CSV_VERSION,
    documentFamily: 'FORM_26AS',
    formats: ['CSV'] as const,
    limitations: Object.freeze([
      `Parses the ${FORM26AS_CONTRACT} table only (${SPEC_STATUS}); raw TRACES HTML, PDF, Excel or text downloads are rejected until a CA-reviewed mapping exists`,
      'Form 26AS has no official JSON export; none is assumed',
      'The Form 168 / Annual Tax Statement layout for Tax Year 2026-27 onwards is not assumed',
      'No PAN or other personal identifier is stored; PAN-shaped values are rejected',
      'Every row is a proposal until a reviewer confirms it',
    ]),
  });

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    try {
      return this.parse(input);
    } catch (error) {
      return failed(error);
    }
  }

  private parse(input: ExtractionInput): ExtractionResult {
    if (input.format !== 'CSV') reject(FORM26AS_CONTRACT, 'only CSV is supported');
    const raw = input.content.toString('utf8');
    const content = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    const meta = new Map<string, string>();
    const bodyLines: string[] = [];
    for (const line of content.split(/\r?\n/)) {
      const comment = /^#\s*([A-Za-z]+)\s*=\s*(.*)$/.exec(line);
      if (comment) {
        meta.set(comment[1] as string, (comment[2] as string).trim());
      } else if (line.trim() !== '') {
        bodyLines.push(line);
      }
    }
    if (meta.get('contract') !== FORM26AS_CONTRACT) {
      reject(
        FORM26AS_CONTRACT,
        `unsupported contract "${meta.get('contract') ?? ''}"; supported: ${FORM26AS_CONTRACT}`,
      );
    }
    const retrievedOn = date(FORM26AS_CONTRACT, meta.get('retrievedOn'), '#retrievedOn');
    const origin = text(
      FORM26AS_CONTRACT,
      meta.get('origin') ?? 'client-authorised download',
      '#origin',
      120,
    );
    const assessmentYear = meta.get('assessmentYear');
    const taxpayerPan = declaredPan(FORM26AS_CONTRACT, meta.get('taxpayerPan'), '#taxpayerPan');
    const sourceMeta = {
      origin,
      retrievedOn,
      ...(assessmentYear ? { assessmentYear } : {}),
      ...(taxpayerPan ? { taxpayerPan } : {}),
    };

    const rows = parseCsv(bodyLines.join('\n'));
    const header = rows[0]?.map((cell) => cell.trim()) ?? [];
    const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
    if (missing.length > 0) reject(FORM26AS_CONTRACT, `missing column(s): ${missing.join(', ')}`);
    const unknownColumns = header.filter(
      (column) => !(REQUIRED_COLUMNS as readonly string[]).includes(column),
    );
    const dataRows = rows.slice(1);
    if (dataRows.length > 5000) reject(FORM26AS_CONTRACT, 'at most 5000 rows are accepted');

    const facts = dataRows.map((cells, offset) => {
      const rowNumber = offset + 1;
      if (cells.length !== header.length) {
        reject(
          FORM26AS_CONTRACT,
          `row ${rowNumber} has ${cells.length} cells; expected ${header.length}`,
        );
      }
      const cell = (name: string): string => (cells[header.indexOf(name)] ?? '').trim();
      const section = text(FORM26AS_CONTRACT, cell('section'), `row ${rowNumber} section`, 12);
      if (!SECTION.test(section))
        reject(FORM26AS_CONTRACT, `row ${rowNumber} section is not a section code`);
      const transactionDate = cell('transactionDate');
      if (transactionDate !== '' && !isCalendarDate(transactionDate)) {
        reject(FORM26AS_CONTRACT, `row ${rowNumber} transactionDate must be YYYY-MM-DD`);
      }
      const booking = cell('bookingStatus');
      if (booking !== '' && !BOOKING.test(booking)) {
        reject(FORM26AS_CONTRACT, `row ${rowNumber} bookingStatus must be 1-5 letters`);
      }
      const value = {
        source: 'FORM_26AS',
        recordType: 'TDS',
        partyName: text(FORM26AS_CONTRACT, cell('deductorName'), `row ${rowNumber} deductorName`),
        partyTan: tan(FORM26AS_CONTRACT, cell('deductorTan'), `row ${rowNumber} deductorTan`),
        section,
        amountPaid: amount(FORM26AS_CONTRACT, cell('amountPaid'), `row ${rowNumber} amountPaid`),
        taxDeducted: amount(FORM26AS_CONTRACT, cell('taxDeducted'), `row ${rowNumber} taxDeducted`),
        taxDeposited: amount(
          FORM26AS_CONTRACT,
          cell('taxDeposited'),
          `row ${rowNumber} taxDeposited`,
        ),
        ...(transactionDate ? { transactionDate } : {}),
        ...(booking ? { bookingStatus: booking } : {}),
      };
      return candidate(input, recordFactCode('FORM26AS.TDS_ENTRY', value), value, {
        row: rowNumber,
      });
    });

    const unknown = unknownColumns.map((column) => `#column/${column}`);
    return {
      status: 'COMPLETED',
      candidates: [
        sourceFact(input, FORM26AS_CONTRACT, sourceMeta, dataRows.length, unknown),
        ...facts,
      ],
      warnings:
        unknown.length > 0
          ? [
              `${unknown.length} column(s) outside the contract were not read; the original file is retained`,
            ]
          : [],
      declaredIdentity: declaredIdentityOf(sourceMeta),
    };
  }
}

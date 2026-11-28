import type { CandidateFact, ExtractionInput, ExtractionResult } from '../index';
import {
  candidate,
  date,
  isCalendarDate,
  optionalAmount,
  recordFactCode,
  reject,
  tan,
  text,
} from './common';
import type { RawLayoutAdapter, RawLayoutVersion } from './raw-official-source';

export const FORM26AS_TEXT_LAYOUT_VERSION: RawLayoutVersion = Object.freeze({
  sourceType: 'FORM_26AS',
  format: 'TEXT',
  version: 'itrwala.form26as.text.v1-candidate',
  status: 'CANDIDATE',
});

const CONTRACT = 'taxsuite.raw.form26as.text.itrwala.v1-candidate';
const DELIM = '^';

const COLUMN_TO_FIELD: Readonly<Record<string, keyof DetailValue | 'ignore'>> = Object.freeze({
  section: 'section',
  'transaction date': 'transactionDate',
  'status of booking': 'bookingStatus',
  'amount paid / credited(rs.)': 'amountPaid',
  'tax deducted(rs.)': 'taxDeducted',
  'tds deposited(rs.)': 'taxDeposited',
  'name of deductor': 'partyName',
  'tan of deductor': 'partyTan',
});

interface DetailValue {
  source: 'FORM_26AS';
  recordType: 'TDS';
  partyName: string;
  partyTan: string;
  section: string;
  amountPaid?: string;
  taxDeducted: string;
  taxDeposited?: string;
  transactionDate?: string;
  bookingStatus?: string;
}

function normaliseHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isHeaderRow(fields: string[]): boolean {
  const low = fields.map(normaliseHeader);
  return low.includes('sr. no.') && low.some((name) => name in COLUMN_TO_FIELD);
}

function isPartHeader(line: string): boolean {
  return /^PART-[IVX]+/.test(line.trim()) && line.includes(DELIM) && line.split(DELIM).length < 4;
}

function parseAmount(contract: string, raw: string, field: string): string | undefined {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '' || cleaned === '-') return undefined;
  return optionalAmount(contract, cleaned, field);
}

function parseDate(raw: string): string | undefined {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-') return undefined;
  if (isCalendarDate(cleaned)) return cleaned;
  // Try DD-MMM-YYYY (common in TRACES exports), e.g. 31-Mar-2026.
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(cleaned);
  if (match) {
    const monthNames = [
      'jan',
      'feb',
      'mar',
      'apr',
      'may',
      'jun',
      'jul',
      'aug',
      'sep',
      'oct',
      'nov',
      'dec',
    ];
    const monthName = match[2]?.toLowerCase() ?? '';
    const month = monthNames.indexOf(monthName);
    if (month >= 0) {
      const day = (match[1] ?? '').padStart(2, '0');
      const iso = `${match[3]}-${String(month + 1).padStart(2, '0')}-${day}`;
      if (isCalendarDate(iso)) return iso;
    }
  }
  return undefined;
}

function sourceFact(input: ExtractionInput, recordCount: number): CandidateFact {
  return candidate(
    input,
    `IMPORT.SOURCE.${input.sha256.slice(0, 10)}`,
    {
      contract: CONTRACT,
      formatVersion: 'v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      origin: 'client-authorised TRACES text export',
      sha256: input.sha256,
      recordCount,
      unknownFields: [],
      unknownFieldCount: 0,
    },
    { section: 'source' },
  );
}

/**
 * Candidate raw parser for the TRACES Form 26AS text export.
 *
 * This is intentionally NOT a verified official mapping. It is modelled on the
 * layout observed in the itr-wala reference implementation (MIT licensed) and
 * is gated as CANDIDATE until a CA reviews a real authorised download. The
 * parser fails closed on column/row shape mismatches and never shifts columns
 * silently.
 *
 * Attribution: adapted from https://github.com/karanb192/itr-wala
 * (skills/itr-wala/scripts/parse_26as.py), pinned under THIRD_PARTY_NOTICES.
 */
export class Form26asTextRawAdapter implements RawLayoutAdapter {
  readonly version = FORM26AS_TEXT_LAYOUT_VERSION;

  canParse(input: ExtractionInput): boolean {
    const content = input.content.toString('utf8').replace(/^\uFEFF/, '');
    const lines = content.split(/\r?\n/);
    const hasPart = lines.some(isPartHeader);
    const hasDetailHeader = lines.some((line) => {
      const fields = line.split(DELIM);
      const low = fields.map(normaliseHeader);
      return low.includes('sr. no.') && low.includes('section');
    });
    return hasPart && hasDetailHeader;
  }

  parse(input: ExtractionInput): ExtractionResult {
    const content = input.content.toString('utf8').replace(/^\uFEFF/, '');
    const facts: CandidateFact[] = [];
    let headers: Record<'detail' | 'summary', string[]> = { detail: [], summary: [] };
    let part = '(header)';

    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      if (isPartHeader(line)) {
        const match = /^PART-[IVX]+/.exec(line);
        part = match ? `${match[0]} ${line.split(DELIM)[1]?.trim() ?? ''}`.trim() : line;
        headers = { detail: [], summary: [] };
        continue;
      }

      const fields = line.split(DELIM);
      if (isHeaderRow(fields)) {
        const low = fields.map(normaliseHeader);
        const kind = low.includes('section') ? 'detail' : 'summary';
        headers[kind] = low;
        continue;
      }

      const first = fields[0]?.trim() ?? '';
      const second = fields[1]?.trim() ?? '';
      const kind = first.match(/^\d+$/) ? 'summary' : 'detail';
      const header = headers[kind];
      if (!header || header.length === 0) continue;
      if (fields.length !== header.length) {
        reject(
          CONTRACT,
          `${part}: ${kind} row has ${fields.length} fields but the ${kind} header has ${header.length}; ` +
            'the export shape is non-standard and was rejected',
        );
      }
      if (kind === 'summary') continue;
      if (!second.match(/^\d+$/)) continue;

      const row = Object.fromEntries(
        header.map((name, index) => [name, (fields[index] ?? '').trim()]),
      );
      const mapped = this.mapDetailRow(input, row, part);
      if (mapped) facts.push(mapped);
    }

    return {
      status: 'COMPLETED',
      candidates: [sourceFact(input, facts.length), ...facts],
      warnings: [
        'This Form 26AS text parser is a CANDIDATE layout derived from a reference implementation; ' +
          'it is not a verified official mapping and every value is a proposal.',
      ],
    };
  }

  private mapDetailRow(
    input: ExtractionInput,
    row: Record<string, string>,
    part: string,
  ): CandidateFact | null {
    const sectionRaw = row['section'];
    if (!sectionRaw) return null;
    const section = text(CONTRACT, sectionRaw, `${part}.section`, 12);
    if (!/^\d{3}[A-Za-z]{0,3}$/.test(section)) {
      reject(CONTRACT, `${part}.section is not a section code: ${section}`);
    }

    const name = row['name of deductor'];
    const tanRaw = row['tan of deductor'];
    if (!name || !tanRaw) return null;

    const taxDeducted = parseAmount(
      CONTRACT,
      row['tax deducted(rs.)'] ?? '',
      `${part}.taxDeducted`,
    );
    if (!taxDeducted) return null;

    const value: DetailValue = {
      source: 'FORM_26AS',
      recordType: 'TDS',
      partyName: text(CONTRACT, name, `${part}.nameOfDeductor`),
      partyTan: tan(CONTRACT, tanRaw, `${part}.tanOfDeductor`),
      section,
      taxDeducted,
      amountPaid: parseAmount(
        CONTRACT,
        row['amount paid / credited(rs.)'] ?? '',
        `${part}.amountPaid`,
      ),
      taxDeposited: parseAmount(CONTRACT, row['tds deposited(rs.)'] ?? '', `${part}.taxDeposited`),
    };

    const txDate = parseDate(row['transaction date'] ?? '');
    if (txDate) value.transactionDate = date(CONTRACT, txDate, `${part}.transactionDate`);
    const booking = row['status of booking'];
    if (booking && booking.trim() && /^[A-Za-z]{1,5}$/.test(booking.trim())) {
      value.bookingStatus = booking.trim();
    }

    return candidate(input, recordFactCode('FORM26AS.TDS_ENTRY', value), value, {
      part,
      section: value.section,
    });
  }
}

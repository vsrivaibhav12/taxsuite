import type { CandidateFact, ExtractionInput, ExtractionResult } from '../index';
import {
  candidate,
  optionalAmount,
  optionalDate,
  recordFactCode,
  reject,
  tan,
  text,
} from './common';
import type { RawLayoutAdapter, RawLayoutVersion } from './raw-official-source';

export const AIS_JSON_LAYOUT_VERSION: RawLayoutVersion = Object.freeze({
  sourceType: 'AIS',
  format: 'JSON',
  version: 'itrwala.ais.json.v1-candidate',
  status: 'CANDIDATE',
});

const CONTRACT = 'taxsuite.raw.ais.json.itrwala.v1-candidate';

type RecordType = 'TDS' | 'SALARY' | 'SAVINGS_INTEREST' | 'FD_INTEREST' | 'DIVIDEND';

interface AisBlock {
  columnLabel: unknown[];
  columnData: unknown[][];
}

const TABLE_TO_TYPE: Readonly<Record<string, RecordType>> = Object.freeze({
  salary: 'SALARY',
  'tax deducted at source tds': 'TDS',
  'tax deducted at source (tds)': 'TDS',
  tds: 'TDS',
  'tax deducted at source': 'TDS',
  'interest on saving bank': 'SAVINGS_INTEREST',
  'savings account': 'SAVINGS_INTEREST',
  'interest on term deposit': 'FD_INTEREST',
  'term deposit fixed deposit': 'FD_INTEREST',
  'term deposit / fixed deposit': 'FD_INTEREST',
  'fixed deposit': 'FD_INTEREST',
  dividend: 'DIVIDEND',
});

const FIELD_MAP: Readonly<Record<RecordType, Readonly<Record<string, string>>>> = Object.freeze({
  TDS: {
    section: 'section',
    'information code': 'section',
    'amount paid/credited': 'amountPaid',
    'amount paid credited': 'amountPaid',
    'amount paid / credited': 'amountPaid',
    'tds deducted': 'taxDeducted',
    'tax deducted': 'taxDeducted',
    'tds deposited': 'taxDeposited',
    'tax collected': 'taxCollected',
    'tcs deposited': 'tcsDeposited',
    status: 'status',
    feedback: 'feedbackStatus',
    quarter: 'quarter',
    'date of payment/credit': 'transactionDate',
    'date of payment credit': 'transactionDate',
    'date of payment / credit': 'transactionDate',
    'reported on': 'transactionDate',
  },
  SALARY: {
    'amount paid/credited': 'reportedAmount',
    'amount paid credited': 'reportedAmount',
    'amount paid / credited': 'reportedAmount',
    amount: 'reportedAmount',
    status: 'status',
    feedback: 'feedbackStatus',
  },
  SAVINGS_INTEREST: {
    'interest amount': 'reportedAmount',
    amount: 'reportedAmount',
    'derived amount': 'derivedAmount',
    status: 'status',
    feedback: 'feedbackStatus',
  },
  FD_INTEREST: {
    'interest amount': 'reportedAmount',
    amount: 'reportedAmount',
    'derived amount': 'derivedAmount',
    status: 'status',
    feedback: 'feedbackStatus',
  },
  DIVIDEND: {
    'dividend amount': 'reportedAmount',
    amount: 'reportedAmount',
    status: 'status',
    feedback: 'feedbackStatus',
  },
});

const L2_PAYER_COLUMNS = ['information source', 'payer', 'employer', 'deductor'];
const L2_TAN_COLUMNS = ['tan', 'tan of deductor', 'tan of payer', 'tsn'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isBlock(value: unknown): value is AisBlock {
  return isObject(value) && Array.isArray(value.columnLabel) && Array.isArray(value.columnData);
}

function normaliseColumn(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function columnNames(block: AisBlock): string[] {
  return block.columnLabel.map((label) => {
    if (isObject(label)) {
      return normaliseColumn(label['name'] ?? label['field'] ?? label['columnName'] ?? '');
    }
    return normaliseColumn(label);
  });
}

function tableType(title: string): RecordType | undefined {
  const key = normaliseColumn(title);
  return TABLE_TO_TYPE[key];
}

function parseDate(raw: string): string | undefined {
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  // Try ISO first.
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return optionalDate(CONTRACT, cleaned, 'transactionDate');
  }
  // Try DD-MMM-YYYY.
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(cleaned);
  if (match) {
    const months = [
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
    const month = months.indexOf(monthName);
    if (month >= 0) {
      const iso = `${match[3]}-${String(month + 1).padStart(2, '0')}-${(match[1] ?? '').padStart(2, '0')}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return optionalDate(CONTRACT, iso, 'transactionDate');
    }
  }
  return undefined;
}

function parseAmount(raw: string, field: string): string | undefined {
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (cleaned === '' || cleaned === '-') return undefined;
  return optionalAmount(CONTRACT, cleaned, field);
}

function payerFromL2(l2: AisBlock | undefined): { name?: string; tan?: string } {
  if (!l2) return {};
  const names = columnNames(l2);
  for (const row of l2.columnData) {
    const record = Object.fromEntries(names.map((name, index) => [name, row[index]]));
    for (const key of L2_PAYER_COLUMNS) {
      const value = record[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        const name = text(CONTRACT, String(value), 'l2.payer');
        const tanValue = L2_TAN_COLUMNS.map((k) => record[k]).find(
          (v) => v !== undefined && v !== null && String(v).trim() !== '',
        );
        return {
          name,
          tan: tanValue !== undefined ? tan(CONTRACT, String(tanValue), 'l2.tan') : undefined,
        };
      }
    }
  }
  return {};
}

function sourceFact(
  input: ExtractionInput,
  recordCount: number,
  unknownTables: string[],
): CandidateFact {
  return candidate(
    input,
    `IMPORT.SOURCE.${input.sha256.slice(0, 10)}`,
    {
      contract: CONTRACT,
      formatVersion: 'v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      origin: 'client-authorised AIS JSON export',
      sha256: input.sha256,
      recordCount,
      unknownFields: unknownTables.slice(0, 50),
      unknownFieldCount: unknownTables.length,
    },
    { section: 'source' },
  );
}

/**
 * Candidate raw parser for the decrypted AIS JSON export.
 *
 * This is intentionally NOT a verified official mapping. It is modelled on the
 * structure observed in the itr-wala reference implementation (MIT licensed)
 * and is gated as CANDIDATE until a CA reviews a real authorised download. It
 * reads `partB.sections[].elements[]`, maps whitelisted table titles to record
 * types, takes the payer from the L2 drill-down, skips inactive rows and never
 * stores account numbers or raw PANs.
 *
 * Attribution: adapted from https://github.com/karanb192/itr-wala
 * (skills/itr-wala/scripts/ais_schema.py and redact_ais.py), pinned under
 * THIRD_PARTY_NOTICES.
 */
export class AisJsonRawAdapter implements RawLayoutAdapter {
  readonly version = AIS_JSON_LAYOUT_VERSION;

  canParse(input: ExtractionInput): boolean {
    try {
      const parsed = JSON.parse(input.content.toString('utf8'));
      return (
        isObject(parsed) && isObject(parsed['partB']) && Array.isArray(parsed['partB']['sections'])
      );
    } catch {
      return false;
    }
  }

  parse(input: ExtractionInput): ExtractionResult {
    const root = JSON.parse(input.content.toString('utf8'));
    if (!isObject(root) || !isObject(root['partB']) || !Array.isArray(root['partB']['sections'])) {
      reject(CONTRACT, 'the file is not a recognised AIS JSON shape');
    }
    const sections = root['partB']['sections'] as unknown[];
    const facts: CandidateFact[] = [];
    const unknownTables: string[] = [];

    for (const rawSection of sections) {
      if (!isObject(rawSection)) continue;
      const sectionKey = String(rawSection['sectionKey'] ?? rawSection['heading'] ?? '(untitled)');
      const elements = Array.isArray(rawSection['elements']) ? rawSection['elements'] : [];

      for (const rawElement of elements) {
        if (!isObject(rawElement)) continue;
        const title = String(rawElement['title'] ?? '');
        const recordType = tableType(title);
        if (!recordType) {
          unknownTables.push(`${sectionKey}/${title}`);
          continue;
        }
        const l1 = isBlock(rawElement['l1']) ? rawElement['l1'] : undefined;
        const l2 = isBlock(rawElement['l2']) ? rawElement['l2'] : undefined;
        if (!l1) continue;

        const names = columnNames(l1);
        const fieldMap = FIELD_MAP[recordType];
        const { name: payerName, tan: payerTan } = payerFromL2(l2);

        for (let rowIndex = 0; rowIndex < l1.columnData.length; rowIndex += 1) {
          const row = l1.columnData[rowIndex];
          if (!Array.isArray(row)) continue;
          const record = Object.fromEntries(names.map((name, index) => [name, row[index]]));

          if (String(record['status'] ?? '').toLowerCase() === 'inactive') continue;

          const fact = this.buildFact(
            input,
            sectionKey,
            title,
            rowIndex,
            recordType,
            record,
            fieldMap,
            payerName,
            payerTan,
          );
          if (fact) facts.push(fact);
        }
      }
    }

    return {
      status: 'COMPLETED',
      candidates: [sourceFact(input, facts.length, unknownTables), ...facts],
      warnings:
        unknownTables.length > 0
          ? [
              `${unknownTables.length} AIS table(s) were not recognised by this candidate layout and were skipped`,
            ]
          : [],
    };
  }

  private buildFact(
    input: ExtractionInput,
    sectionKey: string,
    title: string,
    rowIndex: number,
    recordType: RecordType,
    record: Record<string, unknown>,
    fieldMap: Readonly<Record<string, string>>,
    payerName?: string,
    payerTan?: string,
  ): CandidateFact | null {
    const value: Record<string, unknown> = { source: 'AIS', recordType };

    for (const [column, field] of Object.entries(fieldMap)) {
      const raw = record[column];
      if (raw === undefined || raw === null) continue;
      const rawText = String(raw).trim();
      if (rawText === '' || rawText === '-') continue;
      if (field === 'section') {
        value[field] = text(CONTRACT, rawText, `${sectionKey}.section`, 12);
      } else if (field === 'transactionDate') {
        const iso = parseDate(rawText);
        if (iso) value[field] = iso;
      } else if (field === 'status' || field === 'feedbackStatus' || field === 'quarter') {
        value[field] = text(CONTRACT, rawText, `${sectionKey}.${field}`, 20);
      } else {
        const parsed = parseAmount(rawText, `${sectionKey}.${field}`);
        if (parsed !== undefined) value[field] = parsed;
      }
    }

    if (recordType === 'TDS' && typeof value['taxDeducted'] !== 'string') return null;
    if (recordType !== 'TDS' && typeof value['reportedAmount'] !== 'string') return null;

    if (!payerName) return null;
    value['partyName'] = payerName;
    if (payerTan) value['partyTan'] = payerTan;

    return candidate(input, recordFactCode(`AIS.${recordType}_ENTRY`, value), value, {
      sectionKey,
      table: title,
      row: rowIndex,
    });
  }
}

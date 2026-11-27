import type { DocumentExtractor, ExtractionInput, ExtractionResult } from '../index';
import {
  amount,
  candidate,
  declaredIdentityOf,
  failed,
  object,
  optionalAmount,
  optionalDate,
  optionalText,
  parseJsonObject,
  recordFactCode,
  reject,
  SPEC_STATUS,
  sourceFact,
  sourceMetadata,
  tan,
  text,
  unknownPointers,
} from './common';

export const AIS_JSON_CODE = 'ais.json';
export const AIS_JSON_VERSION = '1.0.0';
export const AIS_CONTRACT = 'taxsuite.ais.v1';

const RECORD_TYPES = ['TDS', 'SALARY', 'SAVINGS_INTEREST', 'FD_INTEREST', 'DIVIDEND'] as const;
type RecordType = (typeof RECORD_TYPES)[number];
const FEEDBACK = ['NONE', 'DISPUTED', 'CORRECTED'] as const;
const SECTION = /^[0-9A-Za-z()]{1,12}$/;

const FACT_BY_TYPE: Readonly<Record<RecordType, string>> = Object.freeze({
  TDS: 'AIS.TDS_ENTRY',
  SALARY: 'AIS.SALARY_ENTRY',
  SAVINGS_INTEREST: 'AIS.SAVINGS_INTEREST_ENTRY',
  FD_INTEREST: 'AIS.FD_INTEREST_ENTRY',
  DIVIDEND: 'AIS.DIVIDEND_ENTRY',
});

const TOP_LEVEL = ['contract', 'source', 'records'];
const RECORD_KEYS = [
  'recordType',
  'recordId',
  'deductor',
  'employer',
  'payer',
  'section',
  'amountPaid',
  'taxDeducted',
  'reportedAmount',
  'processedAmount',
  'derivedAmount',
  'transactionDate',
  'feedbackStatus',
];

function party(
  record: Record<string, unknown>,
  key: 'deductor' | 'employer' | 'payer',
  index: number,
  tanRequired: boolean,
): { name: string; tan?: string } {
  const field = `records[${index}].${key}`;
  const raw = object(AIS_CONTRACT, record[key], field);
  const name = text(AIS_CONTRACT, raw['name'], `${field}.name`);
  if (raw['tan'] === undefined || raw['tan'] === null) {
    if (tanRequired) reject(AIS_CONTRACT, `${field}.tan is required`);
    return { name };
  }
  return { name, tan: tan(AIS_CONTRACT, raw['tan'], `${field}.tan`) };
}

/**
 * AIS import adapter for the TaxSuite AIS contract v1 (JSON). The department
 * confirms AIS can be downloaded as PDF, JSON and CSV but publishes no record
 * layout, so this does NOT read a raw portal download: it reads a documented
 * contract that keeps reported, processed and derived amounts separate and
 * never replaces one with another. Each AIS record becomes one proposed fact
 * with its position in the file as provenance.
 */
export class AisJsonExtractor implements DocumentExtractor {
  readonly descriptor = Object.freeze({
    extractorCode: AIS_JSON_CODE,
    parserVersion: AIS_JSON_VERSION,
    documentFamily: 'AIS',
    formats: ['JSON'] as const,
    limitations: Object.freeze([
      `Parses the ${AIS_CONTRACT} contract only (${SPEC_STATUS}); a raw portal AIS file is rejected until a CA-reviewed mapping from a client-authorised sample exists`,
      'Reported, processed and derived amounts are kept as separate fields; none overwrites another',
      'No PAN or other personal identifier is stored; PAN-shaped values are rejected',
      'Every record is a proposal until a reviewer confirms it',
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
    if (input.format !== 'JSON') reject(AIS_CONTRACT, 'only JSON is supported');
    const root = parseJsonObject(AIS_CONTRACT, input.content);
    if (root['contract'] !== AIS_CONTRACT) {
      reject(
        AIS_CONTRACT,
        `unsupported contract "${String(root['contract'])}"; supported: ${AIS_CONTRACT}`,
      );
    }
    const meta = sourceMetadata(AIS_CONTRACT, root['source']);
    const records = root['records'];
    if (!Array.isArray(records)) reject(AIS_CONTRACT, 'records must be an array');
    if (records.length > 5000) reject(AIS_CONTRACT, 'records may hold at most 5000 entries');

    const unknown = unknownPointers(root, TOP_LEVEL, '');
    const facts = records.map((entry, index) => {
      const record = object(AIS_CONTRACT, entry, `records[${index}]`);
      unknown.push(...unknownPointers(record, RECORD_KEYS, `/records/${index}`));
      const type = record['recordType'];
      if (!RECORD_TYPES.includes(type as RecordType)) {
        reject(
          AIS_CONTRACT,
          `records[${index}].recordType must be one of ${RECORD_TYPES.join(', ')}`,
        );
      }
      const recordType = type as RecordType;
      const feedback = record['feedbackStatus'] ?? 'NONE';
      if (!FEEDBACK.includes(feedback as (typeof FEEDBACK)[number])) {
        reject(
          AIS_CONTRACT,
          `records[${index}].feedbackStatus must be one of ${FEEDBACK.join(', ')}`,
        );
      }
      const recordId = optionalText(
        AIS_CONTRACT,
        record['recordId'],
        `records[${index}].recordId`,
        64,
      );
      const transactionDate = optionalDate(
        AIS_CONTRACT,
        record['transactionDate'],
        `records[${index}].transactionDate`,
      );
      const processed = optionalAmount(
        AIS_CONTRACT,
        record['processedAmount'],
        `records[${index}].processedAmount`,
      );
      const derived = optionalAmount(
        AIS_CONTRACT,
        record['derivedAmount'],
        `records[${index}].derivedAmount`,
      );

      let value: Record<string, unknown>;
      if (recordType === 'TDS') {
        const deductor = party(record, 'deductor', index, true);
        const section = text(AIS_CONTRACT, record['section'], `records[${index}].section`, 12);
        if (!SECTION.test(section))
          reject(AIS_CONTRACT, `records[${index}].section is not a section code`);
        value = {
          partyName: deductor.name,
          partyTan: deductor.tan,
          section,
          amountPaid: amount(AIS_CONTRACT, record['amountPaid'], `records[${index}].amountPaid`),
          taxDeducted: amount(AIS_CONTRACT, record['taxDeducted'], `records[${index}].taxDeducted`),
        };
      } else if (recordType === 'SALARY') {
        const employer = party(record, 'employer', index, true);
        value = {
          partyName: employer.name,
          partyTan: employer.tan,
          reportedAmount: amount(
            AIS_CONTRACT,
            record['reportedAmount'],
            `records[${index}].reportedAmount`,
          ),
          taxDeducted: optionalAmount(
            AIS_CONTRACT,
            record['taxDeducted'],
            `records[${index}].taxDeducted`,
          ),
        };
      } else {
        const payer = party(record, 'payer', index, false);
        value = {
          partyName: payer.name,
          partyTan: payer.tan,
          reportedAmount: amount(
            AIS_CONTRACT,
            record['reportedAmount'],
            `records[${index}].reportedAmount`,
          ),
        };
      }
      const merged: Record<string, unknown> = {
        source: 'AIS',
        recordType,
        recordId,
        ...value,
        processedAmount: processed,
        derivedAmount: derived,
        transactionDate,
        feedbackStatus: feedback,
      };
      const cleaned = Object.fromEntries(
        Object.entries(merged).filter(([, item]) => item !== undefined),
      );
      return candidate(input, recordFactCode(FACT_BY_TYPE[recordType], cleaned), cleaned, {
        jsonPointer: `/records/${index}`,
        recordIndex: index,
        ...(recordId ? { recordId } : {}),
      });
    });

    return {
      status: 'COMPLETED',
      candidates: [sourceFact(input, AIS_CONTRACT, meta, records.length, unknown), ...facts],
      warnings:
        unknown.length > 0
          ? [
              `${unknown.length} field(s) outside the contract were not read; the original file is retained`,
            ]
          : [],
      declaredIdentity: declaredIdentityOf(meta),
    };
  }
}

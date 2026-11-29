import type {
  DocumentExtractor,
  ExtractionInput,
  ExtractionResult,
  ExtractorDescriptor,
  SourceFormat,
} from '../index';
import { ImportRejectedError, failed as baseFailed } from './common';

export type RawSourceType =
  'AIS' | 'FORM_26AS' | 'TAXPAYER_PREFILL' | 'FORM_16' | 'HISTORICAL_RETURN';
export type RawSourceFormat = 'JSON' | 'CSV' | 'PDF' | 'XLSX' | 'TEXT' | 'HTML';
export type RawLayoutStatus = 'CANDIDATE' | 'VERIFIED' | 'DEPRECATED';

export interface RawLayoutVersion {
  sourceType: RawSourceType;
  format: RawSourceFormat;
  version: string;
  status: RawLayoutStatus;
}

export interface RawLayoutAdapter {
  readonly version: RawLayoutVersion;
  /** Cheap format/version sniff; must not throw. */
  canParse(input: ExtractionInput): boolean;
  parse(input: ExtractionInput): ExtractionResult;
}

export const RAW_OFFICIAL_SOURCE_CODE = 'raw.official.source';
export const RAW_OFFICIAL_SOURCE_VERSION = '1.0.0';
export const RAW_SOURCE_CONTRACT = 'taxsuite.raw.official-source.v1';

const RAW_DOCUMENT_TYPE_TO_SOURCE: Readonly<Record<string, RawSourceType>> = Object.freeze({
  AIS_RAW: 'AIS',
  FORM_26AS_RAW: 'FORM_26AS',
  TAXPAYER_PREFILL_RAW: 'TAXPAYER_PREFILL',
  FORM_16_RAW: 'FORM_16',
  HISTORICAL_RETURN_RAW: 'HISTORICAL_RETURN',
});

export function rawSourceType(documentType: string): RawSourceType | null {
  return RAW_DOCUMENT_TYPE_TO_SOURCE[documentType] ?? null;
}

/** Map the extractor input format to the raw-source format vocabulary. */
function rawFormat(format: SourceFormat): RawSourceFormat | null {
  if (format === 'IMAGE' || format === 'BINARY') return null;
  return format;
}

const IDENTITY_SHAPE = /\b([A-Z]{5}\d{4}[A-Z]|[A-Z]{4}\d{5}[A-Z]|\d{4}\s?\d{4}\s?\d{4})\b/g;

/**
 * Last-line redaction: replace PAN, TAN and Aadhaar-shaped tokens before a
 * warning leaves the extractor. Values inside candidate facts are structured
 * and validated, not free text, so this is primarily for parser diagnostics.
 */
export function maskIdentities(text: string): string {
  return text.replace(IDENTITY_SHAPE, (match) => {
    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(match)) return '[PAN-REDACTED]';
    if (/^[A-Z]{4}\d{5}[A-Z]$/.test(match)) return '[TAN-REDACTED]';
    return '[AADHAAR-REDACTED]';
  });
}

export function rawFailed(error: unknown): ExtractionResult {
  const base = baseFailed(error);
  return {
    ...base,
    warnings: base.warnings.map((warning) => maskIdentities(warning)),
  };
}

export function rejectRaw(message: string): never {
  throw new ImportRejectedError(RAW_SOURCE_CONTRACT, message);
}

export class RawLayoutRegistry {
  private readonly adapters = new Map<string, RawLayoutAdapter[]>();

  register(adapter: RawLayoutAdapter): void {
    const key = `${adapter.version.sourceType}:${adapter.version.format}`;
    const existing = this.adapters.get(key) ?? [];
    if (existing.some((item) => item.version.version === adapter.version.version)) {
      throw new Error(`Raw layout ${key}@${adapter.version.version} is already registered`);
    }
    existing.push(adapter);
    this.adapters.set(key, existing);
  }

  list(): readonly RawLayoutVersion[] {
    return Object.freeze(
      [...this.adapters.values()].flatMap((list) => list.map((item) => item.version)),
    );
  }

  find(input: ExtractionInput, sourceType: RawSourceType): RawLayoutAdapter | undefined {
    const format = rawFormat(input.format);
    if (!format) return undefined;
    const key = `${sourceType}:${format}`;
    const candidates = this.adapters.get(key) ?? [];
    const parseable = candidates.filter((adapter) => adapter.canParse(input));
    const priority = (status: RawLayoutStatus): number =>
      status === 'VERIFIED' ? 2 : status === 'CANDIDATE' ? 1 : 0;
    parseable.sort((left, right) => priority(right.version.status) - priority(left.version.status));
    return parseable[0];
  }
}

/**
 * Fail-closed extractor for official portal downloads. It only accepts a file
 * when a layout adapter has been registered for the exact source type, format
 * and version, and when that adapter recognises the file. No layout is
 * guessed: an unknown file is rejected with a visible reason and no facts.
 */
export class RawOfficialSourceExtractor implements DocumentExtractor {
  readonly descriptor: ExtractorDescriptor = Object.freeze({
    extractorCode: RAW_OFFICIAL_SOURCE_CODE,
    parserVersion: RAW_OFFICIAL_SOURCE_VERSION,
    documentFamily: 'RAW_OFFICIAL_SOURCE',
    formats: ['JSON', 'CSV', 'PDF', 'XLSX', 'TEXT'] as const,
    limitations: Object.freeze([
      'Parses only registered, versioned official-source layouts; unknown layouts are rejected',
      'Candidate layouts remain owner-unverified; unknown layouts fail closed',
      'PAN, TAN and Aadhaar-shaped tokens are redacted from warnings; original files are retained',
      'Every parsed value is a proposed fact that requires preparer confirmation',
    ]),
  });

  constructor(private readonly registry: RawLayoutRegistry) {}

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    try {
      return this.parse(input);
    } catch (error) {
      return rawFailed(error);
    }
  }

  private parse(input: ExtractionInput): ExtractionResult {
    const sourceType = rawSourceType(input.documentType);
    if (!sourceType) {
      rejectRaw(
        `${input.documentType} is not a raw official source document type ` + '(expected *_RAW)',
      );
    }
    const adapter = this.registry.find(input, sourceType);
    if (!adapter) {
      rejectRaw(
        `no verified or candidate layout is registered for ${sourceType} ${input.format}; ` +
          'raw official import is blocked pending CA review',
      );
    }
    return adapter.parse(input);
  }
}

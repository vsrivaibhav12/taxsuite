import { createHash } from 'node:crypto';
import type { CandidateFact, DeclaredIdentity, ExtractionInput, ExtractionResult } from '../index';

/**
 * Shared rules for the structured taxpayer-data import adapters (prefill, AIS,
 * Form 26AS). Each adapter parses a TaxSuite import contract, not an official
 * portal layout: the Income Tax Department confirms the download formats but
 * this project could not find a published record layout for the AIS JSON/CSV or
 * the Form 26AS text/Excel downloads, so no official layout is guessed. A file
 * that does not match its declared contract version is rejected with a visible
 * reason and produces no facts. Every parsed value is a proposal.
 */
export const SPEC_STATUS = 'TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT';

export const AMOUNT = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const TAN = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
/** Shape of a PAN. A taxpayer PAN must never be copied into a proposed fact. */
export const PAN_SHAPE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/;

export class ImportRejectedError extends Error {
  constructor(
    readonly contract: string,
    message: string,
  ) {
    super(message);
    this.name = 'ImportRejectedError';
  }
}

export function reject(contract: string, message: string): never {
  throw new ImportRejectedError(contract, message);
}

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function text(contract: string, value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    reject(contract, `${field} must be non-empty text of at most ${max} characters`);
  }
  const trimmed = value.trim();
  if (PAN_SHAPE.test(trimmed)) {
    reject(contract, `${field} looks like a PAN, which is not stored; use a masked reference`);
  }
  return trimmed;
}

export function optionalText(
  contract: string,
  value: unknown,
  field: string,
  max = 200,
): string | undefined {
  return value === undefined || value === null ? undefined : text(contract, value, field, max);
}

export function amount(contract: string, value: unknown, field: string): string {
  if (typeof value !== 'string' || !AMOUNT.test(value.trim())) {
    reject(contract, `${field} must be a non-negative decimal string with at most two decimals`);
  }
  return value.trim();
}

export function optionalAmount(
  contract: string,
  value: unknown,
  field: string,
): string | undefined {
  return value === undefined || value === null ? undefined : amount(contract, value, field);
}

export function date(contract: string, value: unknown, field: string): string {
  if (typeof value !== 'string' || !isCalendarDate(value.trim())) {
    reject(contract, `${field} must be a real calendar date in YYYY-MM-DD form`);
  }
  return value.trim();
}

export function optionalDate(contract: string, value: unknown, field: string): string | undefined {
  return value === undefined || value === null ? undefined : date(contract, value, field);
}

export function tan(contract: string, value: unknown, field: string): string {
  const candidate = text(contract, value, field, 10).toUpperCase();
  if (!TAN.test(candidate)) reject(contract, `${field} must be a 10-character TAN`);
  return candidate;
}

export function object(contract: string, value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    reject(contract, `${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

export function parseJsonObject(contract: string, content: Buffer): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.toString('utf8'));
  } catch {
    reject(contract, 'the file is not valid JSON');
  }
  return object(contract, parsed, 'the document');
}

/** Reads an optional declared taxpayer PAN; a malformed value rejects the file without echoing it. */
export function declaredPan(contract: string, value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const normalised = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalised)) {
    reject(contract, `${field} is not a valid PAN`);
  }
  return normalised;
}

export interface SourceMetadata {
  origin: string;
  retrievedOn: string;
  assessmentYear?: string;
  /** Declared taxpayer PAN, used only by the association guard; never copied into a fact. */
  taxpayerPan?: string;
}

/** The identity a structured file declares, for the application's association guard. */
export function declaredIdentityOf(
  meta: SourceMetadata,
  extraYears: ReadonlyArray<string | undefined> = [],
): DeclaredIdentity {
  const years = [meta.assessmentYear, ...extraYears].filter(
    (year): year is string => typeof year === 'string' && year !== '',
  );
  return {
    ...(meta.taxpayerPan ? { pan: meta.taxpayerPan } : {}),
    assessmentYears: [...new Set(years)],
    structured: true,
  };
}

export function sourceMetadata(contract: string, raw: unknown): SourceMetadata {
  const source = object(contract, raw, 'source');
  const assessmentYear = optionalText(
    contract,
    source['assessmentYear'],
    'source.assessmentYear',
    20,
  );
  const taxpayerPan = declaredPan(contract, source['taxpayerPan'], 'source.taxpayerPan');
  return {
    origin: text(contract, source['origin'], 'source.origin', 120),
    retrievedOn: date(contract, source['retrievedOn'], 'source.retrievedOn'),
    ...(assessmentYear ? { assessmentYear } : {}),
    ...(taxpayerPan ? { taxpayerPan } : {}),
  };
}

/**
 * Names of keys the contract does not define, as JSON pointers. Only the
 * pointers are recorded, never the values, so an unknown field cannot carry
 * personal data into a fact; the original file stays in storage with its hash.
 */
export function unknownPointers(
  value: Record<string, unknown>,
  known: readonly string[],
  base: string,
): string[] {
  return Object.keys(value)
    .filter((key) => !known.includes(key))
    .map((key) => `${base}/${key}`);
}

/** Key-sorted JSON, so equal records always serialise identically. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Confirming a proposed fact supersedes any confirmed fact with the same code, so
 * records that must coexist need distinct codes. A record's code is its family
 * plus the first 10 hex characters of the hash of its content: different records
 * never collide, while an identical record imported twice shares one code, so the
 * later confirmation replaces the earlier one instead of counting it twice.
 */
export function recordFactCode(family: string, value: unknown): string {
  const digest = createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
  return `${family}.${digest.slice(0, 10)}`;
}

/** The family a record-unique fact code belongs to (the code without its content hash). */
export function factFamily(code: string): string {
  return code.replace(/\.[0-9a-f]{10}$/, '');
}

export function candidate(
  input: ExtractionInput,
  factCode: string,
  value: unknown,
  locator: Record<string, string | number | boolean | null>,
): CandidateFact {
  return {
    factCode,
    value,
    confidence: 0.99,
    provenance: { sourceDocumentId: input.sourceDocumentId, locator },
  };
}

export function sourceFact(
  input: ExtractionInput,
  contract: string,
  meta: SourceMetadata,
  recordCount: number,
  unknown: readonly string[],
): CandidateFact {
  return candidate(
    input,
    `IMPORT.SOURCE.${input.sha256.slice(0, 10)}`,
    {
      contract,
      formatVersion: contract.split('.').pop() ?? '',
      specStatus: SPEC_STATUS,
      origin: meta.origin,
      retrievedOn: meta.retrievedOn,
      ...(meta.assessmentYear ? { assessmentYear: meta.assessmentYear } : {}),
      sha256: input.sha256,
      recordCount,
      unknownFields: unknown.slice(0, 50),
      unknownFieldCount: unknown.length,
    },
    { section: 'source' },
  );
}

/** Turns a rejected file into a visible failure with no facts. */
export function failed(error: unknown): ExtractionResult {
  const message =
    error instanceof ImportRejectedError
      ? `Import rejected (${error.contract}): ${error.message}`
      : `Import failed: ${error instanceof Error ? error.message : String(error)}`;
  return { status: 'FAILED', candidates: [], warnings: [message] };
}

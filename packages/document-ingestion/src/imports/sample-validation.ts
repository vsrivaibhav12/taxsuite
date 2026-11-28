import { createHash } from 'node:crypto';
import type { DocumentExtractor, ExtractionInput, SourceFormat } from '../index';
import { AisJsonExtractor } from './ais-json';
import { Form26asCsvExtractor } from './form26as-csv';
import { officialSourceFormat } from './official-sources';
import { PrefillJsonExtractor } from './prefill-json';

/**
 * Validation framework for genuine, client-authorised source files. It never
 * reports a value from a file: only the hash, size, detected format, structure
 * (field names, never contents), counts and failure reasons. A file is run
 * through a TaxSuite contract adapter only when its manifest says it follows
 * that contract; an official portal download is inspected structurally and
 * reported as having no official adapter, so compatibility is never implied.
 */
export const SAMPLE_MANIFEST_SCHEMA = 'taxsuite.import-samples.v1';

export type SampleOrigin = 'OFFICIAL_PORTAL_DOWNLOAD' | 'TAXSUITE_CONTRACT' | 'SYNTHETIC';
export type SampleFormat = 'JSON' | 'CSV' | 'PDF' | 'XLSX' | 'TEXT' | 'HTML';
export type SampleSourceType =
  'AIS' | 'FORM_26AS' | 'TAXPAYER_PREFILL' | 'FORM_16' | 'HISTORICAL_RETURN';

export interface SampleManifestEntry {
  id: string;
  file: string;
  sourceType: SampleSourceType;
  format: SampleFormat;
  origin: SampleOrigin;
  retrievedOn: string;
  assessmentYear?: string;
  portalFormatRevision?: string;
  /** Utility or source version shown on the file or the tool that produced it (no taxpayer values). */
  utilityVersion?: string;
  sha256?: string;
  authorisation?: { authorisedBy: string; authorisedOn: string; reference?: string };
}

export type SampleOutcome =
  | 'ACCEPTED_BY_CONTRACT_ADAPTER'
  | 'REJECTED_BY_CONTRACT_ADAPTER'
  | 'OFFICIAL_SOURCE_NO_ADAPTER'
  | 'BLOCKED';

export interface SampleReport {
  id: string;
  sourceType: string;
  declaredFormat: string;
  detectedFormat: string;
  origin: SampleOrigin;
  retrievedOn: string;
  assessmentYear: string | null;
  portalFormatRevision: string | null;
  utilityVersion: string | null;
  sha256: string;
  sizeBytes: number;
  outcome: SampleOutcome;
  /** Always NOT_CLAIMED: nothing here establishes official compatibility. */
  officialCompatibility: 'NOT_CLAIMED';
  blockers: string[];
  adapter: string | null;
  recordCounts: Record<string, number>;
  rejectionReason: string | null;
  unreadFieldCount: number;
  structure: { paths: string[]; truncated: boolean } | { header: string | null } | null;
  plaintextPanShapedCount: number | null;
  warnings: string[];
}

export function detectFormat(content: Buffer): string {
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return 'PDF';
  if (content[0] === 0x50 && content[1] === 0x4b) return 'XLSX';
  const head = content.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('{') || head.startsWith('[')) return 'JSON';
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'HTML';
  const firstLine = head.split(/\r?\n/, 1)[0] ?? '';
  return firstLine.includes(',') ? 'CSV' : 'TEXT';
}

function jsonPaths(value: unknown, prefix: string, out: Set<string>): void {
  if (out.size >= 500) return;
  if (Array.isArray(value)) {
    for (const item of value) jsonPaths(item, `${prefix}[]`, out);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) jsonPaths(child, `${prefix}/${key}`, out);
  } else out.add(prefix || '/');
}

const HEADER_LIKE = /^[A-Za-z _/().#-]+(,[A-Za-z _/().#-]+)+$/;

function structureOf(content: Buffer, format: string): SampleReport['structure'] {
  if (format === 'JSON') {
    try {
      const paths = new Set<string>();
      jsonPaths(JSON.parse(content.toString('utf8')), '', paths);
      return { paths: [...paths].sort(), truncated: paths.size >= 500 };
    } catch {
      return null;
    }
  }
  if (format === 'CSV' || format === 'TEXT') {
    const lines = content.toString('utf8').split(/\r?\n/);
    const line = (lines.find((candidate) => candidate.trim() !== '') ?? '').trim();
    return { header: HEADER_LIKE.test(line) ? line : null };
  }
  return null;
}

const PAN_GLOBAL = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const TEXTUAL = new Set(['JSON', 'CSV', 'TEXT', 'HTML']);

interface ContractAdapter {
  code: string;
  format: SourceFormat;
  mime: string;
  make: () => DocumentExtractor;
}

const CONTRACT_ADAPTERS: Partial<Record<SampleSourceType, ContractAdapter>> = {
  AIS: {
    code: 'ais.json',
    format: 'JSON',
    mime: 'application/json',
    make: () => new AisJsonExtractor(),
  },
  FORM_26AS: {
    code: 'form26as.csv',
    format: 'CSV',
    mime: 'text/csv',
    make: () => new Form26asCsvExtractor(),
  },
  TAXPAYER_PREFILL: {
    code: 'prefill.json',
    format: 'JSON',
    mime: 'application/json',
    make: () => new PrefillJsonExtractor(),
  },
};

export async function validateSample(
  entry: SampleManifestEntry,
  content: Buffer,
): Promise<SampleReport> {
  const sha256 = createHash('sha256').update(content).digest('hex');
  const detected = detectFormat(content);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (entry.origin !== 'SYNTHETIC') {
    if (!entry.authorisation?.authorisedBy || !entry.authorisation.authorisedOn) {
      blockers.push('Client authorisation (authorisedBy, authorisedOn) is missing');
    }
  }
  if (entry.sha256 && entry.sha256.toLowerCase() !== sha256) {
    blockers.push('SHA-256 does not match the manifest');
  }
  const delimited = (value: string) => value === 'CSV' || value === 'TEXT';
  if (detected !== entry.format && !(delimited(entry.format) && delimited(detected))) {
    blockers.push(`Declared format ${entry.format} but content looks like ${detected}`);
  }
  if (content.length === 0) blockers.push('File is empty');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.retrievedOn)) {
    blockers.push('retrievedOn must be YYYY-MM-DD');
  }

  const panCount = TEXTUAL.has(detected)
    ? (content.toString('utf8').match(PAN_GLOBAL) ?? []).length
    : null;
  if (panCount === null) warnings.push('Binary format: PAN-shaped values were not scanned');

  const base = {
    id: entry.id,
    sourceType: entry.sourceType,
    declaredFormat: entry.format,
    detectedFormat: detected,
    origin: entry.origin,
    retrievedOn: entry.retrievedOn,
    assessmentYear: entry.assessmentYear ?? null,
    portalFormatRevision: entry.portalFormatRevision ?? null,
    utilityVersion: entry.utilityVersion ?? null,
    sha256,
    sizeBytes: content.length,
    officialCompatibility: 'NOT_CLAIMED' as const,
    blockers,
    plaintextPanShapedCount: panCount,
    structure: structureOf(content, detected),
  };
  const none = { adapter: null, recordCounts: {}, rejectionReason: null, unreadFieldCount: 0 };

  if (blockers.length > 0) return { ...base, ...none, outcome: 'BLOCKED', warnings };

  if (entry.origin === 'OFFICIAL_PORTAL_DOWNLOAD') {
    const known = officialSourceFormat(entry.sourceType, entry.format);
    warnings.push(
      known
        ? `No official-source adapter exists for ${entry.sourceType} ${entry.format}; the field mapping must be documented and CA-reviewed first`
        : `${entry.sourceType} ${entry.format} is not a registered official source format`,
    );
    if (panCount) {
      warnings.push('The file carries PAN-shaped values; they are never stored in imported facts');
    }
    return { ...base, ...none, outcome: 'OFFICIAL_SOURCE_NO_ADAPTER', warnings };
  }

  const adapter = CONTRACT_ADAPTERS[entry.sourceType];
  if (!adapter) {
    return {
      ...base,
      ...none,
      outcome: 'REJECTED_BY_CONTRACT_ADAPTER',
      rejectionReason: `No TaxSuite contract adapter exists for ${entry.sourceType}`,
      warnings,
    };
  }
  if (entry.format !== adapter.format) {
    return {
      ...base,
      ...none,
      adapter: adapter.code,
      outcome: 'REJECTED_BY_CONTRACT_ADAPTER',
      rejectionReason: `The ${entry.sourceType} contract adapter reads ${adapter.format} only`,
      warnings,
    };
  }
  const input: ExtractionInput = {
    sourceDocumentId: '00000000-0000-4000-8000-000000000001',
    caseId: '00000000-0000-4000-8000-000000000002',
    documentType: entry.sourceType,
    objectKey: '',
    sha256,
    mimeType: adapter.mime,
    format: adapter.format,
    content,
  };
  const result = await adapter.make().extract(input);
  if (result.status === 'FAILED') {
    return {
      ...base,
      ...none,
      adapter: adapter.code,
      outcome: 'REJECTED_BY_CONTRACT_ADAPTER',
      rejectionReason: result.warnings[0] ?? 'rejected',
      warnings,
    };
  }
  const counts: Record<string, number> = {};
  let unread = 0;
  for (const candidate of result.candidates) {
    const value = (candidate.value ?? {}) as Record<string, unknown>;
    if (candidate.factCode.startsWith('IMPORT.SOURCE.')) {
      unread = typeof value['unknownFieldCount'] === 'number' ? value['unknownFieldCount'] : 0;
      continue;
    }
    const type =
      typeof value['recordType'] === 'string'
        ? value['recordType']
        : (candidate.factCode.split('.')[0] ?? 'OTHER');
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return {
    ...base,
    adapter: adapter.code,
    outcome: 'ACCEPTED_BY_CONTRACT_ADAPTER',
    recordCounts: counts,
    rejectionReason: null,
    unreadFieldCount: unread,
    warnings: [...warnings, ...result.warnings],
  };
}

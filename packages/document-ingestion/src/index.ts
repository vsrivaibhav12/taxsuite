import type { SourceProvenance, UUID } from '@taxsuite/domain';

export type SourceFormat = 'PDF' | 'CSV' | 'XLSX' | 'JSON' | 'IMAGE' | 'TEXT' | 'HTML' | 'BINARY';

/** Declared capabilities of one parser release. Every extractor must expose these. */
export interface ExtractorDescriptor {
  extractorCode: string;
  parserVersion: string;
  documentFamily: string;
  formats: readonly SourceFormat[];
  limitations: readonly string[];
}

export interface ExtractionInput {
  sourceDocumentId: UUID;
  caseId: UUID;
  /** The document type the upload declared, so source-aware extractors can branch. */
  documentType: string;
  objectKey: string;
  sha256: string;
  mimeType: string;
  format: SourceFormat;
  /** Document bytes loaded from object storage; extractors must not fetch remotely. */
  content: Buffer;
}

export interface CandidateFact {
  factCode: string;
  value: unknown;
  confidence: number;
  provenance: SourceProvenance;
}

/**
 * Identity the file itself declares, read for the case-association guard only.
 * It is transient: the application compares it with the case and discards it, so
 * it must never be copied into a candidate, a warning or a log. `pan` is the raw
 * file value; only a masked form may leave the comparison.
 */
export interface DeclaredIdentity {
  pan?: string;
  /** Assessment-year labels the file declares (for example `2026-27`). */
  assessmentYears: readonly string[];
  /** True for the structured TaxSuite contracts (hard guard); false for OCR/PDF (flag only). */
  structured: boolean;
}

export interface ExtractionResult {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  candidates: readonly CandidateFact[];
  warnings: readonly string[];
  declaredIdentity?: DeclaredIdentity;
}

/** Extraction proposes facts; only a preparer or deterministic reconciliation confirms them. */
export interface DocumentExtractor {
  readonly descriptor: ExtractorDescriptor;
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}

export * from './executor';
export * from './factory';
export * from './form16-pdf';
export * from './pdf-text';
export * from './form16-synthetic';
export * from './imports/ais-json';
export * from './imports/common';
export * from './imports/form26as-csv';
export * from './imports/prefill-json';
export * from './imports/portal-original';
export * from './imports/official-sources';
export * from './imports/raw-ais-json';
export * from './imports/raw-form26as-text';
export * from './imports/raw-official-source';
export * from './imports/raw-prefill-json';
export * from './imports/sample-validation';
export * from './registry';
export * from './imports/fixtures';

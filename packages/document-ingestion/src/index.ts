import type { SourceProvenance, UUID } from '@taxsuite/domain';

export type SourceFormat = 'PDF' | 'CSV' | 'XLSX' | 'JSON' | 'IMAGE';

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

export interface ExtractionResult {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  candidates: readonly CandidateFact[];
  warnings: readonly string[];
}

/** Extraction proposes facts; only a preparer or deterministic reconciliation confirms them. */
export interface DocumentExtractor {
  readonly descriptor: ExtractorDescriptor;
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}

export * from './executor';
export * from './factory';
export * from './form16-pdf';
export * from './form16-synthetic';
export * from './imports/ais-json';
export * from './imports/common';
export * from './imports/form26as-csv';
export * from './imports/prefill-json';
export * from './imports/official-sources';
export * from './imports/sample-validation';
export * from './registry';
export * from './imports/fixtures';

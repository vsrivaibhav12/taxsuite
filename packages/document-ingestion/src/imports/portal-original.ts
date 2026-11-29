import type {
  DocumentExtractor,
  ExtractionInput,
  ExtractionResult,
  ExtractorDescriptor,
} from '../index';
import { candidate } from './common';

export const PORTAL_ORIGINAL_CODE = 'portal.original';
export const PORTAL_ORIGINAL_VERSION = '1.0.0';

/** Evidence-only portal originals: preserved and hashed, but no tax values are read. */
export class PortalOriginalExtractor implements DocumentExtractor {
  readonly descriptor: ExtractorDescriptor = Object.freeze({
    extractorCode: PORTAL_ORIGINAL_CODE,
    parserVersion: PORTAL_ORIGINAL_VERSION,
    documentFamily: 'PORTAL_ORIGINAL',
    formats: ['PDF', 'CSV', 'XLSX', 'JSON', 'TEXT', 'BINARY'] as const,
    limitations: Object.freeze([
      'Preserves an official portal original without reading tax values',
      'Only the source hash and acquisition provenance are proposed',
    ]),
  });

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    return {
      status: 'COMPLETED',
      candidates: [
        candidate(
          input,
          `IMPORT.SOURCE.${input.sha256.slice(0, 10)}`,
          {
            contract: 'taxsuite.portal.original.v1',
            formatVersion: PORTAL_ORIGINAL_VERSION,
            specStatus: 'ORIGINAL_ONLY_NOT_PARSED',
            origin: 'OFFICIAL_PORTAL_DOWNLOAD',
            sha256: input.sha256,
            recordCount: 0,
          },
          { section: 'source' },
        ),
      ],
      warnings: ['This original is preserved as evidence only; no tax values were read.'],
    };
  }
}

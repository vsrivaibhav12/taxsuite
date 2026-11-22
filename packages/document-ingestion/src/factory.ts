import type { ExtractionRequest } from '@taxsuite/application';
import { RegistryExtractionExecutor } from './executor';
import { FORM16_PDF_CODE, FORM16_PDF_VERSION, Form16PdfExtractor } from './form16-pdf';
import {
  SYNTHETIC_FORM16_CODE,
  SYNTHETIC_FORM16_VERSION,
  SyntheticForm16Extractor,
} from './form16-synthetic';
import { AIS_JSON_CODE, AIS_JSON_VERSION, AisJsonExtractor } from './imports/ais-json';
import {
  FORM26AS_CSV_CODE,
  FORM26AS_CSV_VERSION,
  Form26asCsvExtractor,
} from './imports/form26as-csv';
import {
  PREFILL_JSON_CODE,
  PREFILL_JSON_VERSION,
  PrefillJsonExtractor,
} from './imports/prefill-json';
import { ExtractorRegistry } from './registry';

/**
 * The single production registry. API inline execution and the BullMQ worker
 * must both call this factory so their behaviour cannot drift.
 *
 * Registered: the reviewed single-layout Form 16 PDF parser and the three
 * structured import adapters (prefill JSON, AIS JSON, Form 26AS CSV), which read
 * TaxSuite import contracts, not official portal layouts. Form 16 JSON is
 * deliberately unsupported: the synthetic fixture parser is a test double and
 * is never part of a production registry.
 */
export function createProductionExtractionExecutor(): RegistryExtractionExecutor {
  const registry = new ExtractorRegistry();
  registry.register(new Form16PdfExtractor());
  registry.register(new PrefillJsonExtractor());
  registry.register(new AisJsonExtractor());
  registry.register(new Form26asCsvExtractor());
  return new RegistryExtractionExecutor(registry, (request: ExtractionRequest) => {
    if (request.documentType === 'FORM_16' && request.mimeType === 'application/pdf') {
      return { extractorCode: FORM16_PDF_CODE, parserVersion: FORM16_PDF_VERSION };
    }
    if (request.documentType === 'TAXPAYER_PREFILL' && request.mimeType === 'application/json') {
      return { extractorCode: PREFILL_JSON_CODE, parserVersion: PREFILL_JSON_VERSION };
    }
    if (request.documentType === 'AIS' && request.mimeType === 'application/json') {
      return { extractorCode: AIS_JSON_CODE, parserVersion: AIS_JSON_VERSION };
    }
    if (request.documentType === 'FORM_26AS' && request.mimeType === 'text/csv') {
      return { extractorCode: FORM26AS_CSV_CODE, parserVersion: FORM26AS_CSV_VERSION };
    }
    return null;
  });
}

/**
 * Test-only registry for automation that must exercise both the synthetic JSON
 * fixture and the real PDF parser in one process (for example the API document
 * workflow suite). Never referenced by the API or worker composition roots.
 */
export function createDocumentWorkflowTestExecutor(): RegistryExtractionExecutor {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The synthetic Form 16 extractor is not available in production');
  }
  const registry = new ExtractorRegistry();
  registry.register(new SyntheticForm16Extractor());
  registry.register(new Form16PdfExtractor());
  return new RegistryExtractionExecutor(registry, (request: ExtractionRequest) => {
    if (request.documentType !== 'FORM_16') return null;
    if (request.mimeType === 'application/json') {
      return { extractorCode: SYNTHETIC_FORM16_CODE, parserVersion: SYNTHETIC_FORM16_VERSION };
    }
    if (request.mimeType === 'application/pdf') {
      return { extractorCode: FORM16_PDF_CODE, parserVersion: FORM16_PDF_VERSION };
    }
    return null;
  });
}

/**
 * Test-only registry for the synthetic JSON fixture. Refuses to construct in a
 * production process so a configuration mistake cannot activate it.
 */
export function createSyntheticForm16TestExecutor(): RegistryExtractionExecutor {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The synthetic Form 16 extractor is not available in production');
  }
  const registry = new ExtractorRegistry();
  registry.register(new SyntheticForm16Extractor());
  return new RegistryExtractionExecutor(registry, (request: ExtractionRequest) =>
    request.documentType === 'FORM_16' && request.mimeType === 'application/json'
      ? { extractorCode: SYNTHETIC_FORM16_CODE, parserVersion: SYNTHETIC_FORM16_VERSION }
      : null,
  );
}

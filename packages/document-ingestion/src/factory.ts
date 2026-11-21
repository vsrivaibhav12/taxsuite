import type { ExtractionRequest } from '@taxsuite/application';
import { RegistryExtractionExecutor } from './executor';
import { FORM16_PDF_CODE, FORM16_PDF_VERSION, Form16PdfExtractor } from './form16-pdf';
import {
  SYNTHETIC_FORM16_CODE,
  SYNTHETIC_FORM16_VERSION,
  SyntheticForm16Extractor,
} from './form16-synthetic';
import { ExtractorRegistry } from './registry';

/**
 * The single production registry. API inline execution and the BullMQ worker
 * must both call this factory so their behaviour cannot drift.
 *
 * Only the reviewed single-layout Form 16 PDF parser is registered. JSON is
 * deliberately unsupported: the synthetic fixture parser is a test double and
 * is never part of a production registry.
 */
export function createProductionExtractionExecutor(): RegistryExtractionExecutor {
  const registry = new ExtractorRegistry();
  registry.register(new Form16PdfExtractor());
  return new RegistryExtractionExecutor(registry, (request: ExtractionRequest) => {
    if (request.documentType !== 'FORM_16') return null;
    if (request.mimeType === 'application/pdf') {
      return { extractorCode: FORM16_PDF_CODE, parserVersion: FORM16_PDF_VERSION };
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

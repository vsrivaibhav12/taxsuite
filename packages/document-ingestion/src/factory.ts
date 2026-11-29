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
import { AisJsonRawAdapter } from './imports/raw-ais-json';
import { Form26asTextRawAdapter } from './imports/raw-form26as-text';
import { PrefillJsonRawAdapter } from './imports/raw-prefill-json';
import {
  PORTAL_ORIGINAL_CODE,
  PORTAL_ORIGINAL_VERSION,
  PortalOriginalExtractor,
} from './imports/portal-original';
import {
  RAW_OFFICIAL_SOURCE_CODE,
  RAW_OFFICIAL_SOURCE_VERSION,
  RawLayoutRegistry,
  RawOfficialSourceExtractor,
} from './imports/raw-official-source';
import { ExtractorRegistry } from './registry';

/**
 * The single production registry. API inline execution and the BullMQ worker
 * must both call this factory so their behaviour cannot drift.
 *
 * Registered: the reviewed single-layout Form 16 PDF parser, the three
 * structured TaxSuite contracts, and the candidate raw portal layouts. Raw
 * candidates stay explicitly owner-unverified and emit proposals only. Form 16
 * JSON is deliberately unsupported: its synthetic parser is a test double.
 */
export function createProductionExtractionExecutor(): RegistryExtractionExecutor {
  const registry = new ExtractorRegistry();
  registry.register(new Form16PdfExtractor());
  registry.register(new PrefillJsonExtractor());
  registry.register(new AisJsonExtractor());
  registry.register(new Form26asCsvExtractor());
  const rawLayouts = new RawLayoutRegistry();
  rawLayouts.register(new Form26asTextRawAdapter());
  rawLayouts.register(new AisJsonRawAdapter());
  rawLayouts.register(new PrefillJsonRawAdapter());
  registry.register(new RawOfficialSourceExtractor(rawLayouts));
  registry.register(new PortalOriginalExtractor());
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
    if (
      request.documentType === 'AIS_DOWNLOAD' ||
      request.documentType === 'FORM_26AS_DOWNLOAD' ||
      request.documentType === 'AIS_PDF' ||
      request.documentType === 'TIS_PDF' ||
      request.documentType === 'FORM_26AS_PDF'
    ) {
      return { extractorCode: PORTAL_ORIGINAL_CODE, parserVersion: PORTAL_ORIGINAL_VERSION };
    }
    if (
      (request.documentType === 'FORM_26AS_RAW' && request.mimeType === 'text/plain') ||
      (request.documentType === 'AIS_RAW' && request.mimeType === 'application/json') ||
      (request.documentType === 'TAXPAYER_PREFILL_RAW' && request.mimeType === 'application/json')
    ) {
      return {
        extractorCode: RAW_OFFICIAL_SOURCE_CODE,
        parserVersion: RAW_OFFICIAL_SOURCE_VERSION,
      };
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
 * Test-only registry for raw official-source imports. It registers candidate
 * layouts (Form 26AS text, AIS JSON and taxpayer prefill JSON) so the DOC-003
 * path can be exercised with synthetic official-shape files. No verified layout
 * is registered, so a real portal download still stops at the extractor unless
 * it matches a candidate exactly. Refuses to construct in production.
 */
export function createRawOfficialSourceTestExecutor(): RegistryExtractionExecutor {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Raw official-source extraction is not available in production');
  }
  const layouts = new RawLayoutRegistry();
  layouts.register(new Form26asTextRawAdapter());
  layouts.register(new AisJsonRawAdapter());
  layouts.register(new PrefillJsonRawAdapter());
  const raw = new RawOfficialSourceExtractor(layouts);
  const registry = new ExtractorRegistry();
  registry.register(raw);
  return new RegistryExtractionExecutor(registry, (request: ExtractionRequest) => {
    if (request.documentType === 'FORM_26AS_RAW' && request.mimeType === 'text/plain') {
      return {
        extractorCode: RAW_OFFICIAL_SOURCE_CODE,
        parserVersion: RAW_OFFICIAL_SOURCE_VERSION,
      };
    }
    if (request.documentType === 'AIS_RAW' && request.mimeType === 'application/json') {
      return {
        extractorCode: RAW_OFFICIAL_SOURCE_CODE,
        parserVersion: RAW_OFFICIAL_SOURCE_VERSION,
      };
    }
    if (
      request.documentType === 'TAXPAYER_PREFILL_RAW' &&
      request.mimeType === 'application/json'
    ) {
      return {
        extractorCode: RAW_OFFICIAL_SOURCE_CODE,
        parserVersion: RAW_OFFICIAL_SOURCE_VERSION,
      };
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

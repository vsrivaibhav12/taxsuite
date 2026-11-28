import { describe, expect, it } from 'vitest';
import type { DocumentExtractor, ExtractionInput, ExtractionResult } from './index';
import {
  ExtractionResultError,
  ExtractionUnavailableError,
  ExtractorRegistry,
  assertExtractionResult,
} from './registry';

const SOURCE = '44444444-4444-4444-8444-444444444444';
const CASE = '55555555-5555-4555-8555-555555555555';

function input(overrides: Partial<ExtractionInput> = {}): ExtractionInput {
  return {
    sourceDocumentId: SOURCE,
    caseId: CASE,
    documentType: 'FORM_16',
    objectKey: `documents/firm/case/${SOURCE}.pdf`,
    sha256: 'a'.repeat(64),
    mimeType: 'application/pdf',
    format: 'PDF',
    content: Buffer.from('%PDF-1.4 test fixture'),
    ...overrides,
  };
}

function extractor(overrides: Partial<DocumentExtractor['descriptor']> = {}): DocumentExtractor {
  return {
    descriptor: {
      extractorCode: 'form16.v1',
      parserVersion: '1.0.0',
      documentFamily: 'FORM_16',
      formats: ['PDF'],
      limitations: ['Test parser only'],
      ...overrides,
    },
    async extract(): Promise<ExtractionResult> {
      return { status: 'COMPLETED', candidates: [], warnings: [] };
    },
  };
}

describe('extractor registry', () => {
  it('fails closed when no extractor is registered', () => {
    const registry = new ExtractorRegistry();
    expect(registry.list()).toEqual([]);
    expect(() => registry.resolve('form16.v1', '1.0.0')).toThrow(ExtractionUnavailableError);
    expect(() => registry.resolve('form16.v1', '1.0.0')).toThrow(/not production ready/);
  });

  it('registers and resolves a declared extractor', () => {
    const registry = new ExtractorRegistry();
    const form16 = extractor();
    registry.register(form16);

    expect(registry.resolve('form16.v1', '1.0.0')).toBe(form16);
    expect(registry.list()).toEqual([form16.descriptor]);
  });

  it('rejects duplicate extractor releases', () => {
    const registry = new ExtractorRegistry();
    registry.register(extractor());
    expect(() => registry.register(extractor())).toThrow(/already registered/);
  });

  it('rejects incomplete descriptors', () => {
    expect(() => new ExtractorRegistry().register(extractor({ formats: [] }))).toThrow(
      /At least one source format/,
    );
    expect(() => new ExtractorRegistry().register(extractor({ parserVersion: 'latest' }))).toThrow(
      /semantic version/,
    );
    expect(() =>
      new ExtractorRegistry().register(extractor({ extractorCode: 'Form 16!' })),
    ).toThrow(/extractorCode/);
  });
});

describe('extraction result evidence', () => {
  const base: ExtractionResult = {
    status: 'COMPLETED',
    candidates: [
      {
        factCode: 'salary.gross',
        value: '1200000.00',
        confidence: 0.92,
        provenance: { sourceDocumentId: SOURCE, page: 1 },
      },
    ],
    warnings: [],
  };

  it('accepts candidates with confidence and source evidence', () => {
    const result = assertExtractionResult(input(), base);
    expect(result.candidates[0]?.factCode).toBe('salary.gross');
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('rejects candidates without evidence', () => {
    const unevidenced = {
      ...base,
      candidates: [{ ...base.candidates[0]!, provenance: { sourceDocumentId: SOURCE } }],
    };
    expect(() => assertExtractionResult(input(), unevidenced)).toThrow(/page or locator/);
  });

  it('rejects candidates cited against another document', () => {
    const foreign = {
      ...base,
      candidates: [{ ...base.candidates[0]!, provenance: { sourceDocumentId: CASE, page: 2 } }],
    };
    expect(() => assertExtractionResult(input(), foreign)).toThrow(/must cite document/);
  });

  it('rejects impossible confidence values', () => {
    const overconfident = {
      ...base,
      candidates: [{ ...base.candidates[0]!, confidence: 1.5 }],
    };
    expect(() => assertExtractionResult(input(), overconfident)).toThrow(ExtractionResultError);
  });
});

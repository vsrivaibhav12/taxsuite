import type {
  DocumentExtractor,
  ExtractionInput,
  ExtractionResult,
  ExtractorDescriptor,
} from './index';

const EXTRACTOR_CODE = /^[a-z][a-z0-9_.-]{2,63}$/;
const PARSER_VERSION = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/;
const FACT_CODE = /^[A-Za-z][A-Za-z0-9_.]{1,63}$/;

export class ExtractionUnavailableError extends Error {
  readonly code = 'EXTRACTION_NOT_PRODUCTION_READY';

  constructor(message: string) {
    super(message);
    this.name = 'ExtractionUnavailableError';
  }
}

export class ExtractionResultError extends Error {
  constructor(
    readonly code: 'INVALID_CANDIDATE' | 'INVALID_RESULT',
    message: string,
  ) {
    super(message);
    this.name = 'ExtractionResultError';
  }
}

function keyOf(code: string, version: string): string {
  return `${code}@${version}`;
}

function assertDescriptor(descriptor: ExtractorDescriptor): void {
  if (!EXTRACTOR_CODE.test(descriptor.extractorCode)) {
    throw new ExtractionUnavailableError(
      'extractorCode must be lower snake/kebab case, 3-64 characters',
    );
  }
  if (!PARSER_VERSION.test(descriptor.parserVersion)) {
    throw new ExtractionUnavailableError('parserVersion must be semantic version text');
  }
  if (!descriptor.documentFamily.trim()) {
    throw new ExtractionUnavailableError('documentFamily is required');
  }
  if (descriptor.formats.length === 0) {
    throw new ExtractionUnavailableError('At least one source format must be declared');
  }
  if (new Set(descriptor.formats).size !== descriptor.formats.length) {
    throw new ExtractionUnavailableError('Declared source formats must be unique');
  }
  if (descriptor.limitations.some((limitation) => !limitation.trim())) {
    throw new ExtractionUnavailableError('Limitations must be non-empty statements');
  }
}

/**
 * No extractor is registered in this release. Resolution fails closed so an
 * unimplemented parser can never be mistaken for a working tax extractor.
 */
export class ExtractorRegistry {
  private readonly extractors = new Map<string, DocumentExtractor>();

  register(extractor: DocumentExtractor): void {
    assertDescriptor(extractor.descriptor);
    const key = keyOf(extractor.descriptor.extractorCode, extractor.descriptor.parserVersion);
    if (this.extractors.has(key)) {
      throw new ExtractionUnavailableError(`Extractor ${key} is already registered`);
    }
    this.extractors.set(key, extractor);
  }

  list(): readonly ExtractorDescriptor[] {
    return Object.freeze([...this.extractors.values()].map((item) => item.descriptor));
  }

  resolve(extractorCode: string, parserVersion: string): DocumentExtractor {
    const extractor = this.extractors.get(keyOf(extractorCode, parserVersion));
    if (!extractor) {
      throw new ExtractionUnavailableError(
        `No extractor ${keyOf(extractorCode, parserVersion)} is registered; ` +
          'automated tax extraction is not production ready',
      );
    }
    return extractor;
  }
}

/**
 * Enforces R12: an extractor may propose facts, but every candidate must carry
 * a confidence value and evidence pointing back to the source document.
 */
export function assertExtractionResult(
  input: ExtractionInput,
  result: ExtractionResult,
): ExtractionResult {
  if (!['COMPLETED', 'PARTIAL', 'FAILED'].includes(result.status)) {
    throw new ExtractionResultError('INVALID_RESULT', `Unknown status ${String(result.status)}`);
  }

  for (const candidate of result.candidates) {
    if (!FACT_CODE.test(candidate.factCode)) {
      throw new ExtractionResultError(
        'INVALID_CANDIDATE',
        `Fact code ${candidate.factCode || '(empty)'} is not valid`,
      );
    }
    if (
      typeof candidate.confidence !== 'number' ||
      !Number.isFinite(candidate.confidence) ||
      candidate.confidence < 0 ||
      candidate.confidence > 1
    ) {
      throw new ExtractionResultError(
        'INVALID_CANDIDATE',
        `Confidence for ${candidate.factCode} must be between 0 and 1`,
      );
    }

    const { provenance } = candidate;
    if (provenance?.sourceDocumentId !== input.sourceDocumentId) {
      throw new ExtractionResultError(
        'INVALID_CANDIDATE',
        `Candidate ${candidate.factCode} must cite document ${input.sourceDocumentId}`,
      );
    }
    const hasPage = Number.isInteger(provenance.page) && (provenance.page ?? 0) > 0;
    const hasLocator = Object.keys(provenance.locator ?? {}).length > 0;
    if (!hasPage && !hasLocator) {
      throw new ExtractionResultError(
        'INVALID_CANDIDATE',
        `Candidate ${candidate.factCode} must include a page or locator as evidence`,
      );
    }
  }

  return Object.freeze({
    status: result.status,
    candidates: Object.freeze(result.candidates.map((item) => Object.freeze({ ...item }))),
    warnings: Object.freeze([...result.warnings]),
    ...(result.declaredIdentity
      ? {
          declaredIdentity: Object.freeze({
            ...result.declaredIdentity,
            assessmentYears: Object.freeze([...result.declaredIdentity.assessmentYears]),
          }),
        }
      : {}),
  });
}

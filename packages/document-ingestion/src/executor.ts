import type {
  ExtractionExecutor,
  ExtractionOutcome,
  ExtractionRequest,
} from '@taxsuite/application';
import type { ExtractorDescriptor, SourceFormat } from './index';
import { type ExtractorRegistry, assertExtractionResult } from './registry';

const FORMAT_BY_MIME: Readonly<Record<string, SourceFormat>> = Object.freeze({
  'application/json': 'JSON',
  'text/csv': 'CSV',
  'text/plain': 'TEXT',
  'text/html': 'HTML',
  'application/pdf': 'PDF',
  'application/octet-stream': 'BINARY',
  'application/zip': 'BINARY',
  'image/png': 'IMAGE',
  'image/jpeg': 'IMAGE',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
});

interface Selection {
  extractorCode: string;
  parserVersion: string;
}

/**
 * Adapts the extractor registry to the application workflow. Selection is
 * explicit and closed: a document family with no registered parser fails the
 * job instead of silently producing empty facts.
 */
export class RegistryExtractionExecutor implements ExtractionExecutor {
  constructor(
    private readonly registry: ExtractorRegistry,
    private readonly select: (request: ExtractionRequest) => Selection | null,
  ) {}

  /** Registered parsers, for parity checks between API and worker. */
  descriptors(): readonly ExtractorDescriptor[] {
    return this.registry.list();
  }

  async execute(request: ExtractionRequest): Promise<ExtractionOutcome> {
    const format = FORMAT_BY_MIME[request.mimeType];
    if (!format) {
      return {
        status: 'FAILED',
        extractorName: 'unresolved',
        extractorVersion: '0.0.0',
        candidates: [],
        warnings: [`No extractor accepts MIME type ${request.mimeType}`],
      };
    }
    const selection = this.select(request);
    if (!selection) {
      return {
        status: 'FAILED',
        extractorName: 'unresolved',
        extractorVersion: '0.0.0',
        candidates: [],
        warnings: [
          `No approved extractor is registered for ${request.documentType} (${format}); ` +
            'extraction is not production ready',
        ],
      };
    }
    const extractor = this.registry.resolve(selection.extractorCode, selection.parserVersion);
    const input = {
      sourceDocumentId: request.documentId,
      caseId: request.caseId,
      documentType: request.documentType,
      objectKey: '',
      sha256: request.sha256,
      mimeType: request.mimeType,
      format,
      content: request.content,
    };
    const result = assertExtractionResult(input, await extractor.extract(input));
    return {
      status: result.status,
      extractorName: extractor.descriptor.extractorCode,
      extractorVersion: extractor.descriptor.parserVersion,
      candidates: result.candidates.map((candidate) => ({
        factCode: candidate.factCode,
        value: candidate.value,
        confidence: candidate.confidence,
        ...(candidate.provenance.page !== undefined ? { page: candidate.provenance.page } : {}),
        ...(candidate.provenance.locator !== undefined
          ? { locator: candidate.provenance.locator }
          : {}),
      })),
      warnings: [...result.warnings, ...extractor.descriptor.limitations],
      ...(result.declaredIdentity ? { declaredIdentity: result.declaredIdentity } : {}),
    };
  }
}

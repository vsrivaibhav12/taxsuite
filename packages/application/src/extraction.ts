import { createHash } from 'node:crypto';
import path from 'node:path';
import type { UUID } from '@taxsuite/domain';
import { ServiceError } from './errors';
import type { WorkflowRepository } from './document-workflow';
import type { ObjectStorage } from './storage';

/** One candidate proposed by a parser, before any human confirmation. */
export interface ExtractionCandidate {
  factCode: string;
  value: unknown;
  confidence: number;
  page?: number;
  locator?: Record<string, unknown>;
}

export interface ExtractionOutcome {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  extractorName: string;
  extractorVersion: string;
  candidates: readonly ExtractionCandidate[];
  warnings: readonly string[];
}

export interface ExtractionRequest {
  documentId: UUID;
  caseId: UUID;
  documentType: string;
  mimeType: string;
  sha256: string;
  content: Buffer;
}

/**
 * Parser boundary. The application layer owns job lifecycle and persistence;
 * a concrete executor owns format detection and extractor selection. Keeping
 * this as a port means the workflow does not depend on a particular parser.
 */
export interface ExtractionExecutor {
  execute(request: ExtractionRequest): Promise<ExtractionOutcome>;
}

const MIME_FORMATS: Readonly<Record<string, string>> = Object.freeze({
  'application/json': 'JSON',
  'text/csv': 'CSV',
  'application/pdf': 'PDF',
  'image/png': 'IMAGE',
  'image/jpeg': 'IMAGE',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
});

export function sourceFormatOf(mimeType: string): string | null {
  return MIME_FORMATS[mimeType] ?? null;
}

export class ExtractionTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Extraction exceeded the ${timeoutMs} ms job budget`);
    this.name = 'ExtractionTimeoutError';
  }
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ExtractionTimeoutError(timeoutMs)), timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class ExtractionService {
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly storage: ObjectStorage,
    private readonly executor: ExtractionExecutor,
  ) {}

  /**
   * Processes one queued extraction job.
   *
   * Idempotency is enforced at three levels: a completed job is not repeated,
   * a running job with a live lease belongs to another worker, and a terminal
   * failure is only retried through an explicit replay job. The work itself is
   * bounded by the job's timeout, and the heartbeat extends the lease so a
   * stalled worker can be superseded.
   */
  async processJob(firmId: UUID, jobId: UUID): Promise<void> {
    const context = await this.repository.loadExtractionContext(firmId, jobId);
    if (!context) return;
    const { job } = context;
    if (job.status === 'SUCCEEDED') return;
    if (job.status === 'FAILED' || job.status === 'DEAD_LETTER' || job.status === 'CANCELLED') {
      return;
    }
    if (
      job.status === 'RUNNING' &&
      job.leaseExpiresAt &&
      Date.parse(job.leaseExpiresAt) > Date.now()
    ) {
      return;
    }

    await this.repository.startExtraction({
      firmId,
      jobId,
      runId: context.run.id,
      documentId: context.document.id,
    });

    try {
      const outcome = await withTimeout(this.executeOnce(context), job.timeoutMs);
      await this.repository.heartbeatJob(firmId, jobId);

      if (outcome.status === 'FAILED') {
        await this.repository.failExtraction({
          firmId,
          jobId,
          runId: context.run.id,
          documentId: context.document.id,
          code: 'EXTRACTION_FAILED',
          message: outcome.warnings.join('; ') || 'The extractor rejected the document',
          retryable: false,
        });
        return;
      }

      await this.repository.completeExtraction({
        firmId,
        jobId,
        runId: context.run.id,
        documentId: context.document.id,
        extractorName: outcome.extractorName,
        extractorVersion: outcome.extractorVersion,
        runStatus: outcome.status === 'PARTIAL' ? 'PARTIAL' : 'SUCCEEDED',
        candidates: outcome.candidates.map((candidate) => ({
          factCode: candidate.factCode,
          value: candidate.value,
          confidence: candidate.confidence,
          ...(candidate.page !== undefined ? { page: candidate.page } : {}),
          ...(candidate.locator !== undefined ? { locator: candidate.locator } : {}),
        })),
        result: {
          status: outcome.status,
          warnings: outcome.warnings,
          candidateCount: outcome.candidates.length,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isTimeout = error instanceof ExtractionTimeoutError;
      await this.repository.failExtraction({
        firmId,
        jobId,
        runId: context.run.id,
        documentId: context.document.id,
        code: isTimeout
          ? 'JOB_TIMEOUT'
          : error instanceof ServiceError
            ? error.code
            : 'EXTRACTION_ERROR',
        message,
        retryable: isTimeout || !(error instanceof ServiceError),
      });
    }
  }

  private async executeOnce(
    context: NonNullable<Awaited<ReturnType<WorkflowRepository['loadExtractionContext']>>>,
  ): Promise<ExtractionOutcome> {
    const object = await this.storage.getObject(context.document.objectStorageKey);
    if (context.document.sha256) {
      const actual = createHash('sha256').update(object.body).digest('hex');
      if (actual !== context.document.sha256) {
        throw new ServiceError(
          'CONFLICT',
          'Stored document bytes no longer match the registered hash',
        );
      }
    }
    return this.executor.execute({
      documentId: context.document.id,
      caseId: context.document.caseId,
      documentType: context.document.documentType,
      mimeType: context.document.mimeType,
      sha256: context.document.sha256 ?? '',
      content: object.body,
    });
  }
}

/** Filesystem-safe audit label for logs; the object key itself stays server-side. */
export function objectBasename(key: string): string {
  return path.posix.basename(key);
}

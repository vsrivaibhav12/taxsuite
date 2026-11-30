import { createHash } from 'node:crypto';
import type { UUID } from '@taxsuite/domain';
import type { CaseChangeHook } from './case-auto-advance';
import { ServiceError } from './errors';
import type { WorkflowRepository } from './document-workflow';
import type { ObjectStorage } from './storage';
import {
  assessImportIdentity,
  type DeclaredImportIdentity,
  type IdentityFinding,
  type ImportIdentityContextProvider,
} from './import-identity';
import type { SensitiveFieldProtector } from '@taxsuite/security';

/**
 * Fact-code family of the preparer-facing flag raised for an identity discrepancy (R12); the
 * finding kind is appended so flags of different kinds coexist. A flag is not tax data:
 * reconciliation ignores the `IDENTITY.` family.
 */
export const IDENTITY_FLAG_FACT_CODE = 'IDENTITY.MISMATCH_FLAG';
/** Failure code recorded when a structured import belongs to another client or year. */
export const IMPORT_IDENTITY_MISMATCH = 'IMPORT_IDENTITY_MISMATCH';

/** Case-association guard dependencies; absent means no association check is made. */
export interface ImportIdentityGuard {
  provider: ImportIdentityContextProvider;
  /** Null when field protection is not configured; a declared PAN then cannot be verified. */
  protector: SensitiveFieldProtector | null;
}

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
  /** Transient: compared with the case by the association guard, never persisted. */
  declaredIdentity?: DeclaredImportIdentity;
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

function stripIdentity(outcome: ExtractionOutcome): ExtractionOutcome {
  return {
    status: outcome.status,
    extractorName: outcome.extractorName,
    extractorVersion: outcome.extractorVersion,
    candidates: outcome.candidates,
    warnings: outcome.warnings,
  };
}

function identityFlag(finding: IdentityFinding): ExtractionCandidate {
  return {
    factCode: `${IDENTITY_FLAG_FACT_CODE}.${finding.kind}`,
    value: { kind: finding.kind, message: finding.message },
    // A flag is a prompt to look, not a measurement: low confidence, and like every
    // candidate it stays PENDING until a preparer reviews it (R12).
    confidence: 0.5,
    locator: { section: 'identity-check' },
  };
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
    private readonly identityGuard?: ImportIdentityGuard,
    private readonly onCaseChanged?: CaseChangeHook,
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

    let advanceAfter = false;
    try {
      const executed = await withTimeout(this.executeOnce(context), job.timeoutMs);
      await this.repository.heartbeatJob(firmId, jobId);
      const guarded = await this.applyIdentityGuard(firmId, context.document.caseId, executed);
      const outcome = guarded.outcome;

      if (outcome.status === 'FAILED') {
        await this.repository.failExtraction({
          firmId,
          jobId,
          runId: context.run.id,
          documentId: context.document.id,
          code: guarded.rejected ? IMPORT_IDENTITY_MISMATCH : 'EXTRACTION_FAILED',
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
      // Outside the failure handling below: a failed advance check must never mark the job failed.
      advanceAfter = true;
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
    if (advanceAfter) {
      try {
        await this.onCaseChanged?.(firmId, context.document.caseId, null, 'EXTRACTION_COMPLETED');
      } catch {
        // The check is best effort; the job already succeeded.
      }
    }
  }

  /**
   * Compares the identity a file declares with the case. A structured TaxSuite
   * contract that belongs to another client or year is rejected (no facts are
   * kept); OCR/PDF text only raises a flagged proposal for the preparer (R12).
   * The declared PAN is masked in everything that leaves this method.
   */
  private async applyIdentityGuard(
    firmId: UUID,
    caseId: UUID,
    outcome: ExtractionOutcome,
  ): Promise<{ outcome: ExtractionOutcome; rejected: boolean }> {
    const declared = outcome.declaredIdentity;
    if (!declared || !this.identityGuard || outcome.status === 'FAILED') {
      return { outcome: stripIdentity(outcome), rejected: false };
    }
    const context = await this.identityGuard.provider.loadImportIdentityContext(firmId, caseId);
    if (!context) return { outcome: stripIdentity(outcome), rejected: false };
    const findings = assessImportIdentity(this.identityGuard.protector, context, declared);
    const blocking = findings.filter((finding) => finding.blocking);
    if (blocking.length > 0) {
      return {
        rejected: true,
        outcome: {
          status: 'FAILED',
          extractorName: outcome.extractorName,
          extractorVersion: outcome.extractorVersion,
          candidates: [],
          warnings: [
            `Import rejected: ${blocking.map((finding) => finding.message).join('; ')}. ` +
              'Nothing was imported; upload the file that belongs to this client and year.',
          ],
        },
      };
    }
    if (findings.length === 0) return { outcome: stripIdentity(outcome), rejected: false };
    return {
      rejected: false,
      outcome: {
        ...stripIdentity(outcome),
        candidates: [...outcome.candidates, ...findings.map((finding) => identityFlag(finding))],
        warnings: [...outcome.warnings, ...findings.map((finding) => finding.message)],
      },
    };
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

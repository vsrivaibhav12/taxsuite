import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { UUID } from '@taxsuite/domain';
import type { CaseChangeHook } from './case-auto-advance';
import type { ContentScanner, ScanResult } from '@taxsuite/security';
import type {
  ExtractionBundle,
  ExtractedFactHistoryRecord,
  ExtractedFactRecord,
  ScanStatus,
  SourceDocumentRecord,
  SourceDocumentView,
  TaxFactRecord,
  WorkflowCase,
  WorkflowJobRecord,
  WorkflowRepository,
} from './document-workflow';
import { ServiceError, type ActorContext } from './errors';
import type { JobQueue } from './job-queue';
import type { ObjectStorage } from './storage';
import {
  UploadIntentError,
  createUploadIntent,
  verifyUploadedObject,
  type UploadIntent,
} from './upload-intent';

const SHA256 = /^[0-9a-f]{64}$/;
const LOCKED_CASE_STATUSES = new Set([
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'CANCELLED',
]);
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export interface UploadIntentInput {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  documentType: string;
  metadata?: Record<string, unknown>;
}

export interface UploadIntentView {
  documentId: UUID;
  uploadToken: string;
  uploadUrl: string;
  expiresAt: string;
  method: 'PUT';
  requiredHeaders: Record<string, string>;
}

export interface RegisterDocumentInput {
  documentType: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadToken: string;
  sha256: string;
}

export interface RegisteredDocument {
  document: SourceDocumentView;
  job: ReturnType<typeof toJobView>;
}

function toDocumentView(record: SourceDocumentRecord): SourceDocumentView {
  return {
    id: record.id,
    caseId: record.caseId,
    documentType: record.documentType,
    filename: record.originalFilename,
    mimeType: record.mimeType,
    sizeBytes: Number(record.fileSizeBytes),
    sha256: record.sha256,
    status: record.status,
    uploadedAt: record.uploadedAt,
    pageCount: record.pageCount,
    scanStatus: record.scan.status,
    scanEngine: record.scan.engine,
    scanCompletedAt: record.scan.completedAt,
  };
}

function toJobView(record: WorkflowJobRecord) {
  return {
    id: record.id,
    jobType: record.jobType,
    status: record.status,
    progressPercent: record.progressPercent,
    attemptsMade: record.attemptsMade,
    maxAttempts: record.maxAttempts,
    correlationId: record.correlationId,
    queuedAt: record.queuedAt,
    startedAt: record.startedAt,
    completedAt: record.completedAt,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    result: record.result,
    heartbeatAt: record.heartbeatAt,
    leaseExpiresAt: record.leaseExpiresAt,
    timeoutMs: record.timeoutMs,
    replayCount: record.replayCount,
    parentJobId: record.parentJobId,
  };
}

function sha256Hex(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function assertEditable(record: WorkflowCase): void {
  if (LOCKED_CASE_STATUSES.has(record.status)) {
    throw new ServiceError(
      'CONFLICT',
      `Case ${record.id} is ${record.status} and can no longer accept document changes`,
    );
  }
}

function intentOf(record: SourceDocumentRecord): UploadIntent {
  const expiresAt = record.uploadIntentExpiresAt ?? new Date(Date.now() - 1000).toISOString();
  return {
    documentId: record.id,
    objectKey: record.objectStorageKey,
    originalFilename: record.originalFilename,
    documentType: record.documentType,
    mimeType: record.mimeType,
    maxBytes: record.fileSizeBytes,
    expiresAt,
  };
}

/** Content sniffing for the formats the upload boundary accepts. */
export function detectContentType(bytes: Buffer, filename = ''): string | null {
  const lowerName = filename.toLowerCase();
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    if (lowerName.endsWith('.zip')) return 'application/zip';
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  const text = bytes.toString('utf8');
  if (lowerName.endsWith('.json') && /^[0-9a-f]{64}/i.test(text.slice(0, 64))) {
    return 'application/octet-stream';
  }
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(text);
      return 'application/json';
    } catch {
      if (lowerName.endsWith('.json')) return 'application/octet-stream';
      return null;
    }
  }
  if (text.length > 0 && !text.includes('\u0000')) {
    if (lowerName.endsWith('.txt') && text.includes('^') && /PART[-\s]*[IVX]+/i.test(text)) {
      return 'text/plain';
    }
    return 'text/csv';
  }
  return null;
}

export class DocumentService {
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly storage: ObjectStorage,
    private readonly queue: JobQueue,
    private readonly scanner: ContentScanner,
    private readonly options: {
      publicBaseUrl: string;
      now?: () => Date;
      onCaseChanged?: CaseChangeHook;
    } = { publicBaseUrl: '' },
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /**
   * Scanner failures are converted into a FAILED verdict, never into CLEAN.
   * The upload gate therefore closes when no antivirus engine is reachable.
   */
  private async runScan(record: SourceDocumentRecord, bytes: Buffer): Promise<ScanResult> {
    const sha256 = sha256Hex(bytes);
    try {
      const result = await this.scanner.scan({
        bytes,
        mimeType: record.mimeType,
        filename: record.originalFilename,
      });
      if (result.sha256 !== sha256) {
        return {
          verdict: 'FAILED',
          engine: result.engine,
          engineVersion: result.engineVersion,
          findings: [
            {
              code: 'SCAN_HASH_MISMATCH',
              severity: 'CRITICAL',
              message: 'The scanner reported a hash that does not match the uploaded bytes',
            },
          ],
          sha256,
          scannedAt: this.now().toISOString(),
        };
      }
      return result;
    } catch (error) {
      return {
        verdict: 'FAILED',
        engine: this.scanner.name,
        engineVersion: 'unknown',
        findings: [
          {
            code: 'SCANNER_UNAVAILABLE',
            severity: 'CRITICAL',
            message: error instanceof Error ? error.message : String(error),
          },
        ],
        sha256,
        scannedAt: this.now().toISOString(),
      };
    }
  }

  private scanStatusOf(scan: ScanResult): ScanStatus {
    return scan.verdict === 'CLEAN' ? 'CLEAN' : scan.verdict === 'INFECTED' ? 'INFECTED' : 'FAILED';
  }

  private requireClean(record: SourceDocumentRecord): void {
    if (record.scan.status === 'CLEAN') return;
    throw new ServiceError(
      'CONFLICT',
      `Document ${record.id} is held in quarantine (scan ${record.scan.status}); rescan it before use`,
      [
        {
          path: '/scanStatus',
          code: 'QUARANTINED',
          message: 'A clean content-scan result is required before registration or processing',
        },
      ],
    );
  }

  private async requireCase(actor: ActorContext, caseId: UUID): Promise<WorkflowCase> {
    const record = await this.repository.findCase(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    return record;
  }

  async createIntent(
    actor: ActorContext,
    caseId: UUID,
    input: UploadIntentInput,
  ): Promise<UploadIntentView> {
    const taxCase = await this.requireCase(actor, caseId);
    assertEditable(taxCase);

    const documentId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(token);
    let intent: UploadIntent;
    try {
      intent = createUploadIntent({
        firmId: actor.firmId,
        caseId,
        documentId,
        documentType: input.documentType,
        originalFilename: input.filename,
        mimeType: input.mimeType,
        fileSizeBytes: input.sizeBytes,
        requestedAt: this.now().toISOString(),
      });
    } catch (error) {
      if (error instanceof UploadIntentError) {
        throw new ServiceError('VALIDATION_FAILED', error.message, [
          { path: '/document', code: error.code, message: error.message },
        ]);
      }
      throw error;
    }

    await this.repository.createUploadIntent({
      firmId: actor.firmId,
      caseId,
      documentId,
      documentType: input.documentType,
      filename: intent.originalFilename,
      mimeType: intent.mimeType,
      sizeBytes: input.sizeBytes,
      objectKey: intent.objectKey,
      tokenHash,
      expiresAt: intent.expiresAt,
      createdBy: actor.userId,
      intent: { maxBytes: intent.maxBytes, ...input.metadata },
    });
    await this.repository.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType: 'SOURCE_DOCUMENT',
      entityId: documentId,
      actionCode: 'UPLOAD_INTENT_CREATED',
      after: {
        documentType: intent.documentType,
        mimeType: intent.mimeType,
        sizeBytes: input.sizeBytes,
      },
      correlationId: actor.correlationId,
    });

    const base = this.options.publicBaseUrl.replace(/\/$/, '');
    return {
      documentId,
      uploadToken: token,
      uploadUrl: `${base}/api/v1/document-uploads/${token}`,
      expiresAt: intent.expiresAt,
      method: 'PUT',
      requiredHeaders: { 'content-type': 'application/octet-stream' },
    };
  }

  /** Stores bytes for a single-use upload token, verifying size and sniffed type. */
  async storeUploadedBytes(
    actor: ActorContext,
    token: string,
    bytes: Buffer,
  ): Promise<{ sizeBytes: number; sha256: string }> {
    if (bytes.length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'Uploaded body is empty');
    }
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw new ServiceError('VALIDATION_FAILED', 'Uploaded body exceeds the 25 MiB limit');
    }
    const tokenHash = sha256Hex(token);
    const record = await this.repository.findByUploadTokenHash(actor.firmId, tokenHash);
    if (!record) throw new ServiceError('NOT_FOUND', 'Upload intent not found or already used');
    if (record.status !== 'UPLOAD_PENDING') {
      throw new ServiceError('CONFLICT', 'Upload intent has already been completed');
    }
    const intent = intentOf(record);
    if (Date.parse(intent.expiresAt) <= this.now().getTime()) {
      throw new ServiceError('VALIDATION_FAILED', 'Upload intent has expired');
    }
    if (bytes.length !== record.fileSizeBytes) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        `Uploaded ${bytes.length} bytes, intent reserved ${record.fileSizeBytes}`,
      );
    }
    const detected = detectContentType(bytes, record.originalFilename);
    if (!detected || detected !== record.mimeType) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        `Uploaded content is ${detected ?? 'unrecognised'}, expected ${record.mimeType}`,
      );
    }

    const sha256 = sha256Hex(bytes);
    await this.storage.putObject({
      key: record.objectStorageKey,
      body: bytes,
      contentType: record.mimeType,
      sha256,
    });

    const scan = await this.runScan(record, bytes);
    const scanStatus = this.scanStatusOf(scan);
    const documentStatus =
      scanStatus === 'CLEAN'
        ? 'UPLOADED'
        : scanStatus === 'INFECTED'
          ? 'QUARANTINED'
          : 'SCAN_FAILED';
    if (scanStatus === 'INFECTED') {
      // Infected bytes are not retained; the firm receives the scan findings only.
      await this.storage.deleteObject(record.objectStorageKey).catch(() => undefined);
    }
    await this.repository.markContentStored({
      firmId: actor.firmId,
      documentId: record.id,
      sha256,
      metadata: { detectedMimeType: detected, scanStatus },
      scan: {
        status: scanStatus,
        engine: scan.engine,
        engineVersion: scan.engineVersion,
        findings: scan.findings,
        scannedAt: scan.scannedAt,
        documentStatus,
      },
    });
    await this.repository.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: record.caseId,
      entityType: 'SOURCE_DOCUMENT',
      entityId: record.id,
      actionCode: `DOCUMENT_SCAN_${scanStatus}`,
      after: {
        engine: scan.engine,
        engineVersion: scan.engineVersion,
        findings: scan.findings,
      },
      correlationId: actor.correlationId,
    });

    if (scanStatus !== 'CLEAN') {
      if (scanStatus === 'INFECTED') {
        throw new ServiceError(
          'VALIDATION_FAILED',
          'Uploaded content failed the malware scan and was quarantined',
          scan.findings.map((finding) => ({
            path: '/content',
            code: finding.code,
            message: finding.message,
          })),
        );
      }
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'Content scanning is unavailable; the document is held in quarantine and can be rescanned',
        scan.findings.map((finding) => ({
          path: '/content',
          code: finding.code,
          message: finding.message,
        })),
      );
    }
    return { sizeBytes: bytes.length, sha256 };
  }

  /** Re-runs the content scanner on a document already held in quarantine. */
  async rescan(
    actor: ActorContext,
    documentId: UUID,
  ): Promise<{
    document: SourceDocumentView;
    scan: {
      status: ScanStatus;
      engine: string;
      engineVersion: string;
      findings: unknown[];
      scannedAt: string;
    };
  }> {
    const record = await this.repository.findDocument(actor.firmId, documentId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    if (!record.sha256) {
      throw new ServiceError('CONFLICT', 'Document has no stored content to scan');
    }
    const taxCase = await this.requireCase(actor, record.caseId);
    assertEditable(taxCase);

    let object: { body: Buffer };
    try {
      object = await this.storage.getObject(record.objectStorageKey);
    } catch {
      throw new ServiceError(
        'CONFLICT',
        'Retained content is no longer available; upload the document again',
      );
    }
    if (sha256Hex(object.body) !== record.sha256) {
      throw new ServiceError('CONFLICT', 'Stored object no longer matches its recorded hash');
    }
    const scan = await this.runScan(record, object.body);
    const scanStatus = this.scanStatusOf(scan);
    const documentStatus =
      scanStatus === 'CLEAN'
        ? 'UPLOADED'
        : scanStatus === 'INFECTED'
          ? 'QUARANTINED'
          : 'SCAN_FAILED';
    if (scanStatus === 'INFECTED') {
      await this.storage.deleteObject(record.objectStorageKey).catch(() => undefined);
    }
    await this.repository.recordScanResult({
      firmId: actor.firmId,
      documentId,
      scanStatus,
      documentStatus,
      engine: scan.engine,
      engineVersion: scan.engineVersion,
      findings: scan.findings,
      scannedAt: scan.scannedAt,
    });
    await this.repository.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: record.caseId,
      entityType: 'SOURCE_DOCUMENT',
      entityId: documentId,
      actionCode: `DOCUMENT_RESCAN_${scanStatus}`,
      after: { engine: scan.engine, findings: scan.findings },
      correlationId: actor.correlationId,
    });
    const current = await this.repository.findDocument(actor.firmId, documentId);
    return {
      document: toDocumentView(current ?? record),
      scan: {
        status: scanStatus,
        engine: scan.engine,
        engineVersion: scan.engineVersion,
        findings: scan.findings,
        scannedAt: scan.scannedAt,
      },
    };
  }

  async register(
    actor: ActorContext,
    caseId: UUID,
    input: RegisterDocumentInput,
    idempotencyKey: string,
  ): Promise<RegisteredDocument> {
    const taxCase = await this.requireCase(actor, caseId);
    assertEditable(taxCase);
    if (!SHA256.test(input.sha256.toLowerCase())) {
      throw new ServiceError('VALIDATION_FAILED', 'sha256 must be 64 hexadecimal characters');
    }
    const record = await this.repository.findByUploadTokenHash(
      actor.firmId,
      sha256Hex(input.uploadToken),
    );
    if (!record || record.caseId !== caseId) {
      throw new ServiceError('NOT_FOUND', 'Upload intent not found for this case');
    }
    if (record.status === 'UPLOAD_PENDING') {
      throw new ServiceError('VALIDATION_FAILED', 'Document content has not been uploaded yet');
    }
    if (record.status !== 'UPLOADED') {
      throw new ServiceError('CONFLICT', 'Document has already been registered');
    }
    this.requireClean(record);

    let intent: UploadIntent;
    try {
      intent = intentOf(record);
      intent = {
        ...intent,
        maxBytes: Number.isSafeInteger(record.metadata.maxBytes)
          ? Number(record.metadata.maxBytes)
          : record.fileSizeBytes,
      };
    } catch {
      throw new ServiceError('NOT_FOUND', 'Upload intent is not readable');
    }
    if (Date.parse(intent.expiresAt) <= this.now().getTime()) {
      throw new ServiceError('VALIDATION_FAILED', 'Upload intent has expired');
    }

    const head = await this.storage.headObject(record.objectStorageKey);
    if (!head) {
      throw new ServiceError('VALIDATION_FAILED', 'No uploaded object exists for this intent');
    }
    if (head.sizeBytes !== input.sizeBytes || head.sizeBytes > intent.maxBytes) {
      throw new ServiceError('VALIDATION_FAILED', 'Uploaded object size does not match the intent');
    }
    const object = await this.storage.getObject(record.objectStorageKey);
    const actualSha = sha256Hex(object.body);
    const detected = detectContentType(object.body, record.originalFilename);
    try {
      verifyUploadedObject(
        intent,
        { sizeBytes: object.sizeBytes, mimeType: detected ?? '', sha256: actualSha },
        this.now().toISOString(),
      );
    } catch (error) {
      if (error instanceof UploadIntentError) {
        throw new ServiceError('VALIDATION_FAILED', error.message);
      }
      throw error;
    }
    if (actualSha !== input.sha256.toLowerCase()) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'Declared sha256 does not match the stored bytes',
      );
    }
    if (detected !== record.mimeType) {
      throw new ServiceError('VALIDATION_FAILED', 'Stored content type does not match the intent');
    }

    const duplicate = await this.repository.findActiveDocumentBySha(
      actor.firmId,
      caseId,
      actualSha,
    );
    if (duplicate && duplicate.id !== record.id) {
      throw new ServiceError(
        'CONFLICT',
        `These bytes are already registered as document ${duplicate.id}`,
      );
    }

    const registered = await this.repository.registerDocument({
      firmId: actor.firmId,
      caseId,
      documentId: record.id,
      sha256: actualSha,
      idempotencyKey,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
      jobType: 'document.extract',
      queueName: 'document-ingestion',
    });

    await this.queue.enqueue({
      jobId: registered.job.id,
      firmId: actor.firmId,
      name: registered.job.jobType,
      payload: {
        jobId: registered.job.id,
        firmId: actor.firmId,
        caseId,
        documentId: registered.document.id,
        runId: registered.runId,
      },
    });

    const current = await this.repository.findDocument(actor.firmId, record.id);
    const currentJob = await this.repository.findJob(actor.firmId, registered.job.id);
    return {
      document: toDocumentView(current ?? registered.document),
      job: toJobView(currentJob ?? registered.job),
    };
  }

  async process(
    actor: ActorContext,
    documentId: UUID,
    idempotencyKey: string,
  ): Promise<ReturnType<typeof toJobView>> {
    const document = await this.repository.findDocument(actor.firmId, documentId);
    if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    const taxCase = await this.requireCase(actor, document.caseId);
    assertEditable(taxCase);
    this.requireClean(document);
    if (!document.sha256) {
      throw new ServiceError('VALIDATION_FAILED', 'Document has no verified content hash');
    }
    const processed = await this.repository.createProcessingJob({
      firmId: actor.firmId,
      caseId: document.caseId,
      documentId,
      idempotencyKey,
      actorId: actor.userId,
    });
    await this.queue.enqueue({
      jobId: processed.job.id,
      firmId: actor.firmId,
      name: processed.job.jobType,
      payload: {
        jobId: processed.job.id,
        firmId: actor.firmId,
        caseId: document.caseId,
        documentId,
        runId: processed.runId,
      },
    });
    const current = await this.repository.findJob(actor.firmId, processed.job.id);
    return toJobView(current ?? processed.job);
  }

  async get(actor: ActorContext, documentId: UUID): Promise<SourceDocumentView> {
    const record = await this.repository.findDocument(actor.firmId, documentId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    return toDocumentView(record);
  }

  async list(actor: ActorContext, caseId: UUID): Promise<{ items: SourceDocumentView[] }> {
    await this.requireCase(actor, caseId);
    const rows = await this.repository.listDocuments(actor.firmId, caseId);
    return { items: rows.map(toDocumentView) };
  }

  async download(
    actor: ActorContext,
    documentId: UUID,
  ): Promise<{ body: Buffer; filename: string; mimeType: string; sha256: string }> {
    const record = await this.repository.findDocument(actor.firmId, documentId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    this.requireClean(record);
    if (!record.sha256) {
      throw new ServiceError('VALIDATION_FAILED', 'Document has no verified content');
    }
    const object = await this.storage.getObject(record.objectStorageKey);
    if (sha256Hex(object.body) !== record.sha256) {
      throw new ServiceError('CONFLICT', 'Stored object no longer matches its recorded hash');
    }
    await this.repository.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: record.caseId,
      entityType: 'SOURCE_DOCUMENT',
      entityId: record.id,
      actionCode: 'DOCUMENT_DOWNLOADED',
      correlationId: actor.correlationId,
    });
    return {
      body: object.body,
      filename: record.originalFilename,
      mimeType: record.mimeType,
      sha256: record.sha256,
    };
  }

  async getJob(actor: ActorContext, jobId: UUID): Promise<ReturnType<typeof toJobView>> {
    const job = await this.repository.findJob(actor.firmId, jobId);
    if (!job) throw new ServiceError('NOT_FOUND', 'Job not found in this firm');
    return toJobView(job);
  }

  /**
   * Creates a new job that supersedes a failed, dead-lettered or lease-expired
   * job. The original row is never mutated: lineage is recorded through
   * parent_job_id and replay_count, and a fresh idempotency key is required.
   */
  async replayJob(
    actor: ActorContext,
    jobId: UUID,
    idempotencyKey: string,
  ): Promise<ReturnType<typeof toJobView>> {
    const job = await this.repository.findJob(actor.firmId, jobId);
    if (!job) throw new ServiceError('NOT_FOUND', 'Job not found in this firm');
    if (!job.caseId || !job.documentId) {
      throw new ServiceError('CONFLICT', 'Only document extraction jobs can be replayed');
    }
    const taxCase = await this.requireCase(actor, job.caseId);
    assertEditable(taxCase);
    const document = await this.repository.findDocument(actor.firmId, job.documentId);
    if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    this.requireClean(document);

    const replayed = await this.repository.replayJob({
      firmId: actor.firmId,
      jobId,
      idempotencyKey,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.queue.enqueue({
      jobId: replayed.job.id,
      firmId: actor.firmId,
      name: replayed.job.jobType,
      payload: {
        jobId: replayed.job.id,
        firmId: actor.firmId,
        caseId: job.caseId,
        documentId: job.documentId,
        runId: replayed.runId,
      },
    });
    const current = await this.repository.findJob(actor.firmId, replayed.job.id);
    return toJobView(current ?? replayed.job);
  }

  async listExtraction(actor: ActorContext, documentId: UUID): Promise<ExtractionBundle> {
    const bundle = await this.repository.listExtraction(documentId, actor.firmId);
    if (!bundle) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    return bundle;
  }

  /** Append-only review decisions for one proposal, newest first. */
  async listFactHistory(
    actor: ActorContext,
    documentId: UUID,
    factId: UUID,
  ): Promise<ExtractedFactHistoryRecord[]> {
    const document = await this.repository.findDocument(actor.firmId, documentId);
    if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    return this.repository.listExtractedFactHistory({
      firmId: actor.firmId,
      documentId,
      factId,
    });
  }

  /**
   * Records a reviewer decision on one extracted proposal. Only ACCEPT/CORRECT
   * create a confirmed tax fact; REJECT records the decision and leaves facts
   * untouched. Extraction itself never confirms anything.
   */
  async reviewExtractedFact(
    actor: ActorContext,
    documentId: UUID,
    factId: UUID,
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT',
    options: { correctedValue?: unknown; note?: string } = {},
  ): Promise<{ fact: TaxFactRecord | null; extracted: ExtractedFactRecord }> {
    const document = await this.repository.findDocument(actor.firmId, documentId);
    if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    const taxCase = await this.requireCase(actor, document.caseId);
    assertEditable(taxCase);
    const bundle = await this.repository.listExtraction(documentId, actor.firmId);
    const run = bundle?.runs.find((candidate) =>
      candidate.facts.some((fact) => fact.id === factId),
    );
    if (!run) throw new ServiceError('NOT_FOUND', 'Extracted fact not found for this document');
    if (decision === 'CORRECT' && options.correctedValue === undefined) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'correctedValue is required when the decision is CORRECT',
      );
    }
    const reviewed = await this.repository.reviewExtractedFact({
      firmId: actor.firmId,
      caseId: document.caseId,
      documentId,
      runId: run.id,
      factId,
      decision,
      ...(options.correctedValue !== undefined ? { correctedValue: options.correctedValue } : {}),
      ...(options.note !== undefined ? { note: options.note } : {}),
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.options.onCaseChanged?.(
      actor.firmId,
      document.caseId,
      actor.userId,
      'EXTRACTED_FACT_REVIEWED',
    );
    return reviewed;
  }
}

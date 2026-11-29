import {
  ServiceError,
  type ExtractedFactRecord,
  type InputRevisionRecord,
  type ExtractedFactHistoryRecord,
  type ExtractionBundle,
  type ExtractionRunRecord,
  type ImportIdentityContext,
  type ImportIdentityContextProvider,
  type WorkflowJobRecord,
  type SourceDocumentRecord,
  type TaxFactRecord,
  type WorkflowCase,
  type WorkflowRepository,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool, PoolClient } from 'pg';
import { withTenant } from './tenant';

interface DocumentRow {
  id: string;
  firm_id: string;
  tax_case_id: string;
  document_type: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: string | number;
  object_storage_key: string;
  sha256_hex: string | null;
  status: string;
  upload_token_hash: string | null;
  upload_intent_expires_at: Date | null;
  uploaded_by: string | null;
  uploaded_at: Date;
  page_count: number | null;
  metadata_json: Record<string, unknown>;
  scan_status: string;
  scan_engine: string | null;
  scan_completed_at: Date | null;
  scan_details_json: Record<string, unknown>;
}

interface JobRow {
  id: string;
  firm_id: string;
  tax_case_id: string | null;
  source_document_id: string | null;
  job_type: string;
  queue_name: string;
  idempotency_key: string;
  status: WorkflowJobRecord['status'];
  progress_percent: number;
  attempts_made: number;
  max_attempts: number;
  correlation_id: string;
  queued_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  result_json: unknown;
  input_json?: unknown;
  error_code: string | null;
  error_message: string | null;
  requested_by: string | null;
  heartbeat_at: Date | null;
  lease_expires_at: Date | null;
  timeout_ms: number;
  replay_count: number;
  parent_job_id: string | null;
  content_sha256: string | null;
}

interface RunRow {
  id: string;
  source_document_id: string;
  firm_id: string | null;
  tax_case_id: string;
  job_id: string | null;
  extractor_name: string;
  extractor_version: string;
  status: ExtractionRunRecord['status'];
  started_at: Date | null;
  completed_at: Date | null;
  error_code: string | null;
  error_message: string | null;
}

interface ExtractedFactRow {
  id: string;
  extraction_run_id: string;
  fact_code: string;
  extracted_value: unknown;
  confidence: string | number | null;
  source_page: number | null;
  source_locator: Record<string, unknown>;
  review_state: ExtractedFactRecord['reviewState'];
  reviewed_value: unknown;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  source_document_id: string;
}

interface TaxFactRow {
  id: string;
  tax_case_id: string;
  fact_code: string;
  fact_value: unknown;
  value_type: string;
  status: TaxFactRecord['status'];
  source_document_id: string | null;
  extracted_fact_id: string | null;
  source_reference: string | null;
  confirmed_by: string | null;
  confirmed_at: Date | null;
  version: number;
}

const DOCUMENT_COLUMNS = `
  id, firm_id, tax_case_id, document_type, original_filename, mime_type,
  file_size_bytes, object_storage_key, sha256_hex, status,
  upload_token_hash, upload_intent_expires_at, uploaded_by, uploaded_at,
  page_count, metadata_json, scan_status, scan_engine, scan_completed_at,
  scan_details_json
`;

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapDocument(row: DocumentRow): SourceDocumentRecord {
  return {
    id: row.id,
    firmId: row.firm_id,
    caseId: row.tax_case_id,
    documentType: row.document_type,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSizeBytes: Number(row.file_size_bytes),
    objectStorageKey: row.object_storage_key,
    sha256: row.sha256_hex,
    status: row.status,
    uploadTokenHash: row.upload_token_hash,
    uploadIntentExpiresAt: iso(row.upload_intent_expires_at),
    uploadedBy: row.uploaded_by,
    uploadedAt: iso(row.uploaded_at) ?? new Date().toISOString(),
    pageCount: row.page_count,
    metadata: row.metadata_json ?? {},
    scan: {
      status: (row.scan_status ?? 'PENDING') as SourceDocumentRecord['scan']['status'],
      engine: row.scan_engine,
      engineVersion:
        typeof row.scan_details_json?.engineVersion === 'string'
          ? row.scan_details_json.engineVersion
          : null,
      completedAt: iso(row.scan_completed_at),
      details: row.scan_details_json ?? {},
    },
  };
}

function mapJob(row: JobRow): WorkflowJobRecord {
  return {
    id: row.id,
    firmId: row.firm_id,
    caseId: row.tax_case_id,
    documentId: row.source_document_id,
    jobType: row.job_type,
    queueName: row.queue_name,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    progressPercent: row.progress_percent,
    attemptsMade: row.attempts_made,
    maxAttempts: row.max_attempts,
    correlationId: row.correlation_id,
    queuedAt: iso(row.queued_at) ?? new Date().toISOString(),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
    result: row.result_json,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    heartbeatAt: iso(row.heartbeat_at),
    leaseExpiresAt: iso(row.lease_expires_at),
    timeoutMs: row.timeout_ms ?? 120000,
    replayCount: row.replay_count ?? 0,
    parentJobId: row.parent_job_id,
    contentSha256: row.content_sha256,
  };
}

function mapRun(row: RunRow): ExtractionRunRecord {
  return {
    id: row.id,
    documentId: row.source_document_id,
    caseId: row.tax_case_id,
    firmId: row.firm_id ?? '',
    jobId: row.job_id,
    extractorName: row.extractor_name,
    extractorVersion: row.extractor_version,
    status: row.status,
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
    errorCode: row.error_code,
    errorMessage: row.error_message,
  };
}

function mapExtractedFact(row: ExtractedFactRow): ExtractedFactRecord {
  return {
    id: row.id,
    runId: row.extraction_run_id,
    factCode: row.fact_code,
    extractedValue: row.extracted_value,
    confidence: row.confidence === null ? null : Number(row.confidence),
    sourcePage: row.source_page,
    sourceLocator: row.source_locator ?? {},
    reviewState: row.review_state,
    reviewedValue: row.reviewed_value,
    reviewedBy: row.reviewed_by,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note,
  };
}

function mapTaxFact(row: TaxFactRow): TaxFactRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    factCode: row.fact_code,
    value: row.fact_value,
    valueType: row.value_type,
    status: row.status,
    sourceDocumentId: row.source_document_id,
    extractedFactId: row.extracted_fact_id,
    sourceReference: row.source_reference,
    confirmedBy: row.confirmed_by,
    confirmedAt: iso(row.confirmed_at),
    version: row.version,
  };
}

function valueTypeOf(value: unknown): string {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return 'STRING';
  if (typeof value === 'number') return 'NUMBER';
  if (typeof value === 'boolean') return 'BOOLEAN';
  return 'JSON';
}

async function insertRevision(
  client: PoolClient,
  input: {
    firmId: string;
    caseId: string;
    entityType: string;
    entityId: string;
    actionCode: string;
    before: unknown;
    after: unknown;
    sourceDocumentId?: string | null;
    sourceReference?: string | null;
    actorId: string;
    correlationId?: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO tax_input_revisions (
       firm_id, tax_case_id, entity_type, entity_id, action_code,
       before_json, after_json, source_document_id, source_reference,
       actor_user_id, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11)`,
    [
      input.firmId,
      input.caseId,
      input.entityType,
      input.entityId,
      input.actionCode,
      input.before === null || input.before === undefined ? null : JSON.stringify(input.before),
      input.after === null || input.after === undefined ? null : JSON.stringify(input.after),
      input.sourceDocumentId ?? null,
      input.sourceReference ?? null,
      input.actorId,
      input.correlationId ?? null,
    ],
  );
}

async function insertAudit(
  client: PoolClient,
  input: {
    firmId: string;
    caseId: string | null;
    entityType: string;
    entityId: string | null;
    actionCode: string;
    before?: unknown;
    after?: unknown;
    actorId: string | null;
    correlationId?: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (
       firm_id, actor_user_id, tax_case_id, entity_type, entity_id,
       action_code, before_json, after_json, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)`,
    [
      input.firmId,
      input.actorId,
      input.caseId,
      input.entityType,
      input.entityId,
      input.actionCode,
      input.before === undefined ? null : JSON.stringify(input.before),
      input.after === undefined ? null : JSON.stringify(input.after),
      input.correlationId ?? null,
    ],
  );
}

export class PgWorkflowRepository implements WorkflowRepository, ImportIdentityContextProvider {
  constructor(private readonly pool: Pool) {}

  async findCase(firmId: UUID, caseId: UUID): Promise<WorkflowCase | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        client_id: string;
        tax_period_id: string;
        period_code: string;
        framework: WorkflowCase['framework'];
        status: WorkflowCase['status'];
        selected_regime_code: string | null;
      }>(
        `SELECT c.id, c.client_id, c.tax_period_id, p.period_code, p.framework,
                c.status, c.selected_regime_code
           FROM tax_cases c JOIN tax_periods p ON p.id = c.tax_period_id
          WHERE c.firm_id = $1 AND c.id = $2`,
        [firmId, caseId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        clientId: row.client_id,
        taxPeriodId: row.tax_period_id,
        periodCode: row.period_code,
        framework: row.framework,
        status: row.status,
        selectedRegimeCode: row.selected_regime_code,
      };
    });
  }

  async createUploadIntent(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    documentType: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    objectKey: string;
    tokenHash: string;
    expiresAt: string;
    createdBy: UUID;
    intent: Record<string, unknown>;
  }): Promise<SourceDocumentRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<DocumentRow>(
        `INSERT INTO source_documents (
           id, firm_id, tax_case_id, document_type, original_filename, mime_type,
           file_size_bytes, object_storage_key, status, upload_token_hash,
           upload_intent_expires_at, upload_intent_json, metadata_json, uploaded_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'UPLOAD_PENDING',$9,$10,$11::jsonb,$12::jsonb,$13)
         RETURNING ${DOCUMENT_COLUMNS}`,
        [
          input.documentId,
          input.firmId,
          input.caseId,
          input.documentType,
          input.filename,
          input.mimeType,
          input.sizeBytes,
          input.objectKey,
          input.tokenHash,
          input.expiresAt,
          JSON.stringify(input.intent),
          JSON.stringify(input.intent),
          input.createdBy,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Upload intent insert returned no row');
      return mapDocument(row);
    });
  }

  async findByUploadTokenHash(
    firmId: UUID,
    tokenHash: string,
  ): Promise<SourceDocumentRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents
          WHERE firm_id = $1 AND upload_token_hash = $2`,
        [firmId, tokenHash],
      );
      return rows[0] ? mapDocument(rows[0]) : null;
    });
  }

  async findDocument(firmId: UUID, documentId: UUID): Promise<SourceDocumentRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents WHERE firm_id = $1 AND id = $2`,
        [firmId, documentId],
      );
      return rows[0] ? mapDocument(rows[0]) : null;
    });
  }

  async listDocuments(firmId: UUID, caseId: UUID): Promise<SourceDocumentRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents
          WHERE firm_id = $1 AND tax_case_id = $2
          ORDER BY uploaded_at DESC, id DESC`,
        [firmId, caseId],
      );
      return rows.map(mapDocument);
    });
  }

  async markContentStored(input: {
    firmId: UUID;
    documentId: UUID;
    sha256: string;
    metadata: Record<string, unknown>;
    scan: {
      status: SourceDocumentRecord['scan']['status'];
      engine: string;
      engineVersion: string;
      findings: unknown[];
      scannedAt: string;
      documentStatus: 'UPLOADED' | 'QUARANTINED' | 'SCAN_FAILED';
    };
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE source_documents
            SET status = $5::document_status, sha256_hex = $3, content_verified_at = now(),
                metadata_json = metadata_json || $4::jsonb,
                scan_status = $6, scan_engine = $7, scan_completed_at = $8,
                scan_details_json = $9::jsonb
          WHERE firm_id = $1 AND id = $2 AND status = 'UPLOAD_PENDING'`,
        [
          input.firmId,
          input.documentId,
          input.sha256,
          JSON.stringify(input.metadata),
          input.scan.documentStatus,
          input.scan.status,
          input.scan.engine,
          input.scan.scannedAt,
          JSON.stringify({
            engineVersion: input.scan.engineVersion,
            findings: input.scan.findings,
          }),
        ],
      );
      if (rowCount === 0) {
        throw new ServiceError('CONFLICT', 'Upload intent is no longer pending');
      }
    });
  }

  async recordScanResult(input: {
    firmId: UUID;
    documentId: UUID;
    scanStatus: SourceDocumentRecord['scan']['status'];
    documentStatus: 'UPLOADED' | 'QUARANTINED' | 'SCAN_FAILED';
    engine: string;
    engineVersion: string;
    findings: unknown[];
    scannedAt: string;
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE source_documents
            SET status = CASE
                  WHEN status = 'ARCHIVED' THEN status
                  ELSE $3::document_status
                END,
                scan_status = $4, scan_engine = $5, scan_completed_at = $6,
                scan_details_json = $7::jsonb
          WHERE firm_id = $1 AND id = $2`,
        [
          input.firmId,
          input.documentId,
          input.documentStatus,
          input.scanStatus,
          input.engine,
          input.scannedAt,
          JSON.stringify({ engineVersion: input.engineVersion, findings: input.findings }),
        ],
      );
      if (rowCount === 0) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
    });
  }

  async findActiveDocumentBySha(
    firmId: UUID,
    caseId: UUID,
    sha256: string,
  ): Promise<SourceDocumentRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents
          WHERE firm_id = $1 AND tax_case_id = $2 AND sha256_hex = $3
            AND status NOT IN ('REJECTED','FAILED','ARCHIVED')
          LIMIT 1`,
        [firmId, caseId, sha256],
      );
      return rows[0] ? mapDocument(rows[0]) : null;
    });
  }

  private async enqueueJob(
    client: PoolClient,
    input: {
      firmId: string;
      caseId: string;
      documentId: string;
      idempotencyKey: string;
      actorId: string;
      jobType: string;
      queueName: string;
      contentSha256?: string | null;
    },
  ): Promise<{ job: JobRow; run: RunRow }> {
    // One active job per document hash in a case: a second registration while
    // the first is queued or running is idempotent instead of duplicating work.
    let job: JobRow | undefined;
    if (input.contentSha256) {
      const active = await client.query<JobRow>(
        `SELECT * FROM background_jobs
          WHERE firm_id = $1 AND tax_case_id = $2 AND content_sha256 = $3
            AND status IN ('QUEUED','RUNNING')
          LIMIT 1`,
        [input.firmId, input.caseId, input.contentSha256],
      );
      job = active.rows[0];
    }
    if (!job) {
      const inserted = await client.query<JobRow>(
        `INSERT INTO background_jobs (
           firm_id, tax_case_id, source_document_id, job_type, queue_name,
           idempotency_key, requested_by, input_json, content_sha256
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
         ON CONFLICT (firm_id, idempotency_key) DO NOTHING
         RETURNING *`,
        [
          input.firmId,
          input.caseId,
          input.documentId,
          input.jobType,
          input.queueName,
          input.idempotencyKey,
          input.actorId,
          JSON.stringify({ documentId: input.documentId }),
          input.contentSha256 ?? null,
        ],
      );
      job = inserted.rows[0];
    }
    if (!job) {
      const existing = await client.query<JobRow>(
        `SELECT * FROM background_jobs WHERE firm_id = $1 AND idempotency_key = $2`,
        [input.firmId, input.idempotencyKey],
      );
      job = existing.rows[0];
      if (!job) throw new Error('Idempotent job was not readable');
      if (job.source_document_id !== input.documentId) {
        throw new ServiceError(
          'CONFLICT',
          'Idempotency-Key was already used for a different document',
        );
      }
    }

    const existingRun = await client.query<RunRow>(
      `SELECT r.id, r.source_document_id, r.firm_id, d.tax_case_id, r.job_id,
              r.extractor_name, r.extractor_version, r.status, r.started_at,
              r.completed_at, r.error_code, r.error_message
         FROM document_extraction_runs r
         JOIN source_documents d ON d.id = r.source_document_id
        WHERE r.job_id = $1 LIMIT 1`,
      [job.id],
    );
    let run = existingRun.rows[0];
    if (!run) {
      const created = await client.query<RunRow>(
        `INSERT INTO document_extraction_runs (
           source_document_id, firm_id, job_id, extractor_name, extractor_version,
           status, created_by
         ) VALUES ($1,$2,$3,'pending','0.0.0','QUEUED',$4)
         RETURNING id, source_document_id, firm_id, $5::uuid AS tax_case_id, job_id,
                   extractor_name, extractor_version, status, started_at, completed_at,
                   error_code, error_message`,
        [input.documentId, input.firmId, job.id, input.actorId, input.caseId],
      );
      run = created.rows[0];
      if (!run) throw new Error('Extraction run insert returned no row');
    }
    return { job, run };
  }

  async registerDocument(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    sha256: string;
    idempotencyKey: string;
    actorId: UUID;
    correlationId?: string;
    jobType: string;
    queueName: string;
  }): Promise<{ document: SourceDocumentRecord; job: WorkflowJobRecord; runId: UUID }> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const locked = await client.query<DocumentRow>(
          `SELECT ${DOCUMENT_COLUMNS} FROM source_documents
            WHERE firm_id = $1 AND id = $2 FOR UPDATE`,
          [input.firmId, input.documentId],
        );
        const document = locked.rows[0];
        if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
        if (document.status === 'UPLOAD_PENDING') {
          throw new ServiceError('CONFLICT', 'Document content has not been uploaded');
        }
        if (document.sha256_hex !== input.sha256) {
          throw new ServiceError('CONFLICT', 'Registered hash differs from the stored hash');
        }
        await client.query(
          `UPDATE source_documents
              SET status = 'QUEUED', accepted_at = COALESCE(accepted_at, now()),
                  accepted_by = COALESCE(accepted_by, $3)
            WHERE firm_id = $1 AND id = $2`,
          [input.firmId, input.documentId, input.actorId],
        );
        const { job, run } = await this.enqueueJob(client, {
          firmId: input.firmId,
          caseId: input.caseId,
          documentId: input.documentId,
          idempotencyKey: input.idempotencyKey,
          actorId: input.actorId,
          jobType: input.jobType,
          queueName: input.queueName,
          contentSha256: input.sha256,
        });
        await insertAudit(client, {
          firmId: input.firmId,
          caseId: input.caseId,
          entityType: 'SOURCE_DOCUMENT',
          entityId: input.documentId,
          actionCode: 'DOCUMENT_REGISTERED',
          after: { sha256: input.sha256, jobId: job.id },
          actorId: input.actorId,
          ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
        });
        const refreshed = await client.query<DocumentRow>(
          `SELECT ${DOCUMENT_COLUMNS} FROM source_documents WHERE firm_id = $1 AND id = $2`,
          [input.firmId, input.documentId],
        );
        return {
          document: mapDocument(refreshed.rows[0] ?? document),
          job: mapJob(job),
          runId: run.id,
        };
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        (error as { code?: string }).code === '23505'
      ) {
        throw new ServiceError('CONFLICT', 'These bytes are already registered in this case');
      }
      throw error;
    }
  }

  async createProcessingJob(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    idempotencyKey: string;
    actorId: UUID;
  }): Promise<{ document: SourceDocumentRecord; job: WorkflowJobRecord; runId: UUID }> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const locked = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents
          WHERE firm_id = $1 AND id = $2 FOR UPDATE`,
        [input.firmId, input.documentId],
      );
      const document = locked.rows[0];
      if (!document) throw new ServiceError('NOT_FOUND', 'Document not found in this firm');
      if (!document.sha256_hex) {
        throw new ServiceError('VALIDATION_FAILED', 'Document has no verified content hash');
      }
      await client.query(
        `UPDATE source_documents SET status = 'QUEUED' WHERE firm_id = $1 AND id = $2`,
        [input.firmId, input.documentId],
      );
      const { job, run } = await this.enqueueJob(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        documentId: input.documentId,
        idempotencyKey: input.idempotencyKey,
        actorId: input.actorId,
        jobType: 'document.extract',
        queueName: 'document-ingestion',
        contentSha256: document.sha256_hex,
      });
      const refreshed = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents WHERE firm_id = $1 AND id = $2`,
        [input.firmId, input.documentId],
      );
      return {
        document: mapDocument(refreshed.rows[0] ?? document),
        job: mapJob(job),
        runId: run.id,
      };
    });
  }

  async findJob(firmId: UUID, jobId: UUID): Promise<WorkflowJobRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<JobRow>(
        `SELECT * FROM background_jobs WHERE firm_id = $1 AND id = $2`,
        [firmId, jobId],
      );
      return rows[0] ? mapJob(rows[0]) : null;
    });
  }

  async heartbeatJob(firmId: UUID, jobId: UUID): Promise<void> {
    await withTenant(this.pool, firmId, async (client) => {
      await client.query(
        `UPDATE background_jobs
            SET heartbeat_at = now(),
                lease_expires_at = now() + (timeout_ms * interval '1 millisecond')
          WHERE id = $1 AND firm_id = $2 AND status = 'RUNNING'`,
        [jobId, firmId],
      );
    });
  }

  async replayJob(input: {
    firmId: UUID;
    jobId: UUID;
    idempotencyKey: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<{ job: WorkflowJobRecord; runId: UUID }> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const originals = await client.query<JobRow & { document_sha256: string | null }>(
        `SELECT j.*, d.sha256_hex AS document_sha256
           FROM background_jobs j
           LEFT JOIN source_documents d
             ON d.firm_id = j.firm_id AND d.id = j.source_document_id
          WHERE j.firm_id = $1 AND j.id = $2
          FOR UPDATE OF j`,
        [input.firmId, input.jobId],
      );
      const original = originals.rows[0];
      if (!original) throw new ServiceError('NOT_FOUND', 'Job not found in this firm');
      if (!original.source_document_id || !original.tax_case_id) {
        throw new ServiceError('CONFLICT', 'Only document extraction jobs can be replayed');
      }
      const leaseExpired =
        original.status === 'RUNNING' &&
        original.lease_expires_at !== null &&
        original.lease_expires_at.getTime() <= Date.now();
      if (original.status !== 'FAILED' && original.status !== 'DEAD_LETTER' && !leaseExpired) {
        throw new ServiceError(
          'CONFLICT',
          `Job is ${original.status}; only failed, dead-lettered or lease-expired jobs can be replayed`,
        );
      }

      if (leaseExpired) {
        await client.query(
          `UPDATE background_jobs
              SET status = 'CANCELLED', completed_at = now(), error_code = 'LEASE_EXPIRED',
                  lease_expires_at = NULL
            WHERE id = $1 AND firm_id = $2`,
          [original.id, input.firmId],
        );
      }

      const replayed = await client.query<JobRow>(
        `INSERT INTO background_jobs (
           firm_id, tax_case_id, source_document_id, job_type, queue_name,
           idempotency_key, requested_by, input_json, content_sha256,
           parent_job_id, replay_count, timeout_ms
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)
         ON CONFLICT (firm_id, idempotency_key) DO NOTHING
         RETURNING *`,
        [
          input.firmId,
          original.tax_case_id,
          original.source_document_id,
          original.job_type,
          original.queue_name,
          input.idempotencyKey,
          input.actorId,
          JSON.stringify(original.input_json ?? {}),
          original.content_sha256 ?? original.document_sha256,
          original.id,
          (original.replay_count ?? 0) + 1,
          original.timeout_ms,
        ],
      );
      let job = replayed.rows[0];
      if (!job) {
        const existing = await client.query<JobRow>(
          `SELECT * FROM background_jobs WHERE firm_id = $1 AND idempotency_key = $2`,
          [input.firmId, input.idempotencyKey],
        );
        job = existing.rows[0];
        if (!job) throw new Error('Idempotent replay job was not readable');
      }
      if (
        job.source_document_id !== original.source_document_id ||
        job.parent_job_id !== original.id
      ) {
        throw new ServiceError(
          'CONFLICT',
          'Idempotency-Key was already used for a different replay',
        );
      }

      const runs = await client.query<RunRow>(
        `SELECT r.id, r.source_document_id, r.firm_id, d.tax_case_id, r.job_id,
                r.extractor_name, r.extractor_version, r.status, r.started_at,
                r.completed_at, r.error_code, r.error_message
           FROM document_extraction_runs r
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE r.job_id = $1 LIMIT 1`,
        [job.id],
      );
      let run = runs.rows[0];
      if (!run) {
        const created = await client.query<RunRow>(
          `INSERT INTO document_extraction_runs (
             source_document_id, firm_id, job_id, extractor_name, extractor_version,
             status, created_by
           ) VALUES ($1,$2,$3,'pending','0.0.0','QUEUED',$4)
           RETURNING id, source_document_id, firm_id, $5::uuid AS tax_case_id, job_id,
                     extractor_name, extractor_version, status, started_at, completed_at,
                     error_code, error_message`,
          [job.source_document_id, input.firmId, job.id, input.actorId, original.tax_case_id],
        );
        run = created.rows[0];
        if (!run) throw new Error('Replay extraction run insert returned no row');
      }

      await client.query(
        `UPDATE source_documents SET status = 'QUEUED' WHERE id = $1 AND firm_id = $2`,
        [original.source_document_id, input.firmId],
      );
      await insertAudit(client, {
        firmId: input.firmId,
        caseId: original.tax_case_id,
        entityType: 'BACKGROUND_JOB',
        entityId: job.id,
        actionCode: 'JOB_REPLAYED',
        before: { jobId: original.id, status: original.status },
        after: { jobId: job.id, replayCount: job.replay_count },
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      });
      return { job: mapJob(job), runId: run.id };
    });
  }

  /** The case's client PAN fingerprint and assessment year, for the import association guard. */
  async loadImportIdentityContext(
    firmId: UUID,
    caseId: UUID,
  ): Promise<ImportIdentityContext | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const rows = await client.query<{
        pan_fingerprint: string | null;
        assessment_year_label: string | null;
      }>(
        `SELECT cl.pan_fingerprint, tp.assessment_year_label
           FROM tax_cases tc
           JOIN clients cl ON cl.id = tc.client_id AND cl.firm_id = tc.firm_id
           JOIN tax_periods tp ON tp.id = tc.tax_period_id
          WHERE tc.firm_id = $1 AND tc.id = $2`,
        [firmId, caseId],
      );
      const row = rows.rows[0];
      return row
        ? {
            clientPanFingerprint: row.pan_fingerprint,
            assessmentYearLabel: row.assessment_year_label,
          }
        : null;
    });
  }

  async loadExtractionContext(
    firmId: UUID,
    jobId: UUID,
  ): Promise<{
    job: WorkflowJobRecord;
    document: SourceDocumentRecord;
    run: ExtractionRunRecord;
  } | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const jobs = await client.query<JobRow>(
        `SELECT * FROM background_jobs WHERE firm_id = $1 AND id = $2`,
        [firmId, jobId],
      );
      const job = jobs.rows[0];
      if (!job || !job.source_document_id) return null;
      const docs = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents WHERE firm_id = $1 AND id = $2`,
        [firmId, job.source_document_id],
      );
      const document = docs.rows[0];
      if (!document) return null;
      const runs = await client.query<RunRow>(
        `SELECT r.id, r.source_document_id, r.firm_id, d.tax_case_id, r.job_id,
                r.extractor_name, r.extractor_version, r.status, r.started_at,
                r.completed_at, r.error_code, r.error_message
           FROM document_extraction_runs r
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE r.job_id = $1 ORDER BY r.created_at DESC LIMIT 1`,
        [job.id],
      );
      const run = runs.rows[0];
      if (!run) return null;
      return { job: mapJob(job), document: mapDocument(document), run: mapRun(run) };
    });
  }

  async startExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, async (client) => {
      await client.query(
        `UPDATE document_extraction_runs
            SET status = 'RUNNING', started_at = COALESCE(started_at, now())
          WHERE id = $1 AND status IN ('QUEUED','RUNNING')`,
        [input.runId],
      );
      await client.query(
        `UPDATE background_jobs
            SET status = 'RUNNING', started_at = COALESCE(started_at, now()),
                attempts_made = attempts_made + 1, progress_percent = 10,
                heartbeat_at = now(),
                lease_expires_at = now() + (timeout_ms * interval '1 millisecond')
          WHERE id = $1 AND firm_id = $2`,
        [input.jobId, input.firmId],
      );
      await client.query(
        `UPDATE source_documents SET status = 'PROCESSING' WHERE id = $1 AND firm_id = $2`,
        [input.documentId, input.firmId],
      );
    });
  }

  async completeExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
    extractorName: string;
    extractorVersion: string;
    runStatus: 'SUCCEEDED' | 'PARTIAL';
    candidates: Array<{
      factCode: string;
      value: unknown;
      confidence: number;
      page?: number;
      locator?: Record<string, unknown>;
    }>;
    result: Record<string, unknown>;
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, async (client) => {
      await client.query(`DELETE FROM extracted_facts WHERE extraction_run_id = $1`, [input.runId]);
      for (const candidate of input.candidates) {
        await client.query(
          `INSERT INTO extracted_facts (
             extraction_run_id, fact_code, extracted_value, confidence,
             source_page, source_locator
           ) VALUES ($1,$2,$3::jsonb,$4,$5,$6::jsonb)`,
          [
            input.runId,
            candidate.factCode,
            JSON.stringify(candidate.value),
            candidate.confidence,
            candidate.page ?? null,
            JSON.stringify(candidate.locator ?? {}),
          ],
        );
      }
      await client.query(
        `UPDATE document_extraction_runs
            SET status = $2, extractor_name = $3, extractor_version = $4,
                completed_at = now(), error_code = NULL, error_message = NULL
          WHERE id = $1`,
        [input.runId, input.runStatus, input.extractorName, input.extractorVersion],
      );
      await client.query(
        `UPDATE background_jobs
            SET status = 'SUCCEEDED', progress_percent = 100, completed_at = now(),
                result_json = $2::jsonb, error_code = NULL, error_message = NULL,
                heartbeat_at = now(), lease_expires_at = NULL
          WHERE id = $1`,
        [input.jobId, JSON.stringify(input.result)],
      );
      await client.query(
        `UPDATE source_documents
            SET status = CASE WHEN $3::int > 0 THEN 'REVIEW_REQUIRED'::document_status
                              ELSE 'EXTRACTED'::document_status END
          WHERE id = $1 AND firm_id = $2`,
        [input.documentId, input.firmId, input.candidates.length],
      );
      const owner = await client.query<{ requested_by: string | null }>(
        `SELECT requested_by FROM background_jobs WHERE id = $1`,
        [input.jobId],
      );
      await insertAudit(client, {
        firmId: input.firmId,
        caseId: null,
        entityType: 'DOCUMENT_EXTRACTION_RUN',
        entityId: input.runId,
        actionCode: 'EXTRACTION_COMPLETED',
        after: { candidateCount: input.candidates.length, extractor: input.extractorName },
        actorId: owner.rows[0]?.requested_by ?? null,
      });
    });
  }

  async failExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
    code: string;
    message: string;
    retryable: boolean;
  }): Promise<WorkflowJobRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const jobs = await client.query<JobRow>(
        `SELECT * FROM background_jobs WHERE id = $1 AND firm_id = $2 FOR UPDATE`,
        [input.jobId, input.firmId],
      );
      const job = jobs.rows[0];
      if (!job) return null;
      const terminal = !input.retryable || job.attempts_made >= job.max_attempts;
      const nextStatus: WorkflowJobRecord['status'] = terminal
        ? input.retryable
          ? 'DEAD_LETTER'
          : 'FAILED'
        : 'QUEUED';
      const updated = await client.query<JobRow>(
        `UPDATE background_jobs
            SET status = $2::job_status, error_code = $3, error_message = $4,
                completed_at = CASE WHEN $5::boolean THEN now() ELSE NULL END,
                progress_percent = CASE WHEN $5::boolean THEN progress_percent ELSE 0 END,
                lease_expires_at = NULL
          WHERE id = $1
          RETURNING *`,
        [input.jobId, nextStatus, input.code, input.message, terminal],
      );
      await client.query(
        `UPDATE document_extraction_runs
            SET status = 'FAILED', completed_at = now(), error_code = $2, error_message = $3
          WHERE id = $1`,
        [input.runId, input.code, input.message],
      );
      await client.query(
        `UPDATE source_documents SET status = $3::document_status
          WHERE id = $1 AND firm_id = $2`,
        [input.documentId, input.firmId, terminal ? 'FAILED' : 'QUEUED'],
      );
      await insertAudit(client, {
        firmId: input.firmId,
        caseId: null,
        entityType: 'DOCUMENT_EXTRACTION_RUN',
        entityId: input.runId,
        actionCode: 'EXTRACTION_FAILED',
        after: { code: input.code, terminal },
        actorId: job.requested_by ?? null,
      });
      return updated.rows[0] ? mapJob(updated.rows[0]) : null;
    });
  }

  async listExtraction(documentId: UUID, firmId: UUID): Promise<ExtractionBundle | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const docs = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM source_documents WHERE firm_id = $1 AND id = $2`,
        [firmId, documentId],
      );
      const document = docs.rows[0];
      if (!document) return null;
      const runs = await client.query<RunRow>(
        `SELECT r.id, r.source_document_id, r.firm_id, d.tax_case_id, r.job_id,
                r.extractor_name, r.extractor_version, r.status, r.started_at,
                r.completed_at, r.error_code, r.error_message
           FROM document_extraction_runs r
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE r.source_document_id = $1 AND d.firm_id = $2
          ORDER BY r.created_at DESC`,
        [documentId, firmId],
      );
      const facts = await client.query<ExtractedFactRow>(
        `SELECT f.id, f.extraction_run_id, f.fact_code, f.extracted_value, f.confidence,
                f.source_page, f.source_locator, f.review_state, f.reviewed_value,
                f.reviewed_by, f.reviewed_at, f.review_note, r.source_document_id
           FROM extracted_facts f
           JOIN document_extraction_runs r ON r.id = f.extraction_run_id
          WHERE r.source_document_id = $1
          ORDER BY r.created_at DESC, f.fact_code`,
        [documentId],
      );
      return {
        document: {
          id: document.id,
          caseId: document.tax_case_id,
          documentType: document.document_type,
          filename: document.original_filename,
          mimeType: document.mime_type,
          sizeBytes: Number(document.file_size_bytes),
          sha256: document.sha256_hex,
          status: document.status,
          uploadedAt: iso(document.uploaded_at) ?? new Date().toISOString(),
          pageCount: document.page_count,
          scanStatus: document.scan_status as SourceDocumentRecord['scan']['status'],
          scanEngine: document.scan_engine,
          scanCompletedAt: iso(document.scan_completed_at),
        },
        runs: runs.rows.map((run) => {
          const view = mapRun(run);
          return {
            id: view.id,
            extractorName: view.extractorName,
            extractorVersion: view.extractorVersion,
            status: view.status,
            startedAt: view.startedAt,
            completedAt: view.completedAt,
            errorCode: view.errorCode,
            errorMessage: view.errorMessage,
            facts: facts.rows
              .filter((fact) => fact.extraction_run_id === run.id)
              .map(mapExtractedFact)
              .map((fact) => ({ ...fact, sourceDocumentId: documentId })),
          };
        }),
      };
    });
  }

  async listExtractedFactHistory(input: {
    firmId: UUID;
    documentId: UUID;
    factId: UUID;
  }): Promise<ExtractedFactHistoryRecord[]> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const found = await client.query<{ id: string }>(
        `SELECT f.id
           FROM extracted_facts f
           JOIN document_extraction_runs r ON r.id = f.extraction_run_id
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE f.id = $1 AND d.id = $2 AND d.firm_id = $3`,
        [input.factId, input.documentId, input.firmId],
      );
      if (!found.rows[0]) {
        throw new ServiceError('NOT_FOUND', 'Extracted fact not found in this firm');
      }
      const rows = await client.query<{
        id: string;
        extracted_fact_id: string;
        action_code: ExtractedFactHistoryRecord['actionCode'];
        previous_review_state: string | null;
        new_review_state: string;
        previous_value: unknown;
        new_value: unknown;
        note: string | null;
        actor_user_id: string | null;
        occurred_at: Date;
      }>(
        `SELECT id, extracted_fact_id, action_code, previous_review_state, new_review_state,
                previous_value, new_value, note, actor_user_id, occurred_at
           FROM extracted_fact_history
          WHERE firm_id = $1 AND extracted_fact_id = $2
          ORDER BY occurred_at DESC, id DESC`,
        [input.firmId, input.factId],
      );
      return rows.rows.map((row) => ({
        id: row.id,
        factId: row.extracted_fact_id,
        actionCode: row.action_code,
        previousReviewState: row.previous_review_state,
        newReviewState: row.new_review_state,
        previousValue: row.previous_value,
        newValue: row.new_value,
        note: row.note,
        actorUserId: row.actor_user_id,
        occurredAt: row.occurred_at.toISOString(),
      }));
    });
  }

  async reviewExtractedFact(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    runId: UUID;
    factId: UUID;
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT';
    correctedValue?: unknown;
    note?: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<{ fact: TaxFactRecord | null; extracted: ExtractedFactRecord }> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const found = await client.query<ExtractedFactRow & { tax_case_id: string; firm_id: string }>(
        `SELECT f.id, f.extraction_run_id, f.fact_code, f.extracted_value, f.confidence,
                f.source_page, f.source_locator, f.review_state, f.reviewed_value,
                f.reviewed_by, f.reviewed_at, f.review_note, r.source_document_id,
                d.tax_case_id, d.firm_id
           FROM extracted_facts f
           JOIN document_extraction_runs r ON r.id = f.extraction_run_id
           JOIN source_documents d ON d.id = r.source_document_id
          WHERE f.id = $1 AND r.id = $2 AND d.id = $3 AND d.firm_id = $4 AND d.tax_case_id = $5
          FOR UPDATE OF f`,
        [input.factId, input.runId, input.documentId, input.firmId, input.caseId],
      );
      const extractedRow = found.rows[0];
      if (!extractedRow) throw new ServiceError('NOT_FOUND', 'Extracted fact not found in this case');

      let taxFact: TaxFactRecord | null = null;
      const reviewState =
        input.decision === 'ACCEPT'
          ? 'ACCEPTED'
          : input.decision === 'CORRECT'
            ? 'CORRECTED'
            : 'REJECTED';
      const reviewedValue =
        input.decision === 'REJECT'
          ? null
          : input.decision === 'CORRECT'
            ? (input.correctedValue ?? null)
            : extractedRow.extracted_value;

      if (input.decision !== 'REJECT') {
        if (input.decision === 'CORRECT' && input.correctedValue === undefined) {
          throw new ServiceError('VALIDATION_FAILED', 'A corrected value is required');
        }
        const reference =
          typeof extractedRow.source_locator?.['jsonPointer'] === 'string'
            ? `Form 16 ${String(extractedRow.source_locator['jsonPointer'])}`
            : `Document ${input.documentId}`;
        await client.query(
          `UPDATE tax_facts SET status = 'SUPERSEDED', updated_at = now()
            WHERE tax_case_id = $1 AND fact_code = $2 AND status = 'CONFIRMED'`,
          [input.caseId, extractedRow.fact_code],
        );
        const versionRow = await client.query<{ next: number }>(
          `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM tax_facts
            WHERE tax_case_id = $1 AND fact_code = $2`,
          [input.caseId, extractedRow.fact_code],
        );
        const inserted = await client.query<TaxFactRow>(
          `INSERT INTO tax_facts (
             tax_case_id, fact_code, fact_value, value_type, status,
             source_document_id, extracted_fact_id, source_reference,
             confirmed_by, confirmed_at, version, created_by
           ) VALUES ($1,$2,$3::jsonb,$4,'CONFIRMED',$5,$6,$7,$8,now(),$9,$8)
           RETURNING *`,
          [
            input.caseId,
            extractedRow.fact_code,
            JSON.stringify(reviewedValue),
            valueTypeOf(reviewedValue),
            input.documentId,
            input.factId,
            reference,
            input.actorId,
            versionRow.rows[0]?.next ?? 1,
          ],
        );
        const row = inserted.rows[0];
        if (!row) throw new Error('Tax fact insert returned no row');
        taxFact = mapTaxFact(row);
      }

      const updatedExtracted = await client.query<ExtractedFactRow & { source_document_id: string }>(
        `UPDATE extracted_facts
            SET review_state = $2, reviewed_value = $3::jsonb, reviewed_by = $4,
                reviewed_at = now(), review_note = $5
          WHERE id = $1
          RETURNING id, extraction_run_id, fact_code, extracted_value, confidence,
                    source_page, source_locator, review_state, reviewed_value,
                    reviewed_by, reviewed_at, review_note, $6::uuid AS source_document_id`,
        [
          input.factId,
          reviewState,
          reviewedValue === null ? null : JSON.stringify(reviewedValue),
          input.actorId,
          input.note ?? null,
          input.documentId,
        ],
      );
      const extracted = updatedExtracted.rows[0];
      if (!extracted) throw new Error('Extracted fact update returned no row');

      await client.query(
        `INSERT INTO extracted_fact_history (
           firm_id, extracted_fact_id, tax_case_id, action_code,
           previous_review_state, new_review_state, previous_value, new_value,
           note, actor_user_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10)`,
        [
          input.firmId,
          input.factId,
          input.caseId,
          reviewState,
          extractedRow.review_state,
          reviewState,
          JSON.stringify(extractedRow.reviewed_value ?? extractedRow.extracted_value),
          reviewedValue === null ? null : JSON.stringify(reviewedValue),
          input.note ?? null,
          input.actorId,
        ],
      );

      if (taxFact) {
        await insertRevision(client, {
          firmId: input.firmId,
          caseId: input.caseId,
          entityType: 'TAX_FACT',
          entityId: taxFact.id,
          actionCode: input.decision === 'CORRECT' ? 'CORRECT' : 'CONFIRM',
          before: { extractedValue: extractedRow.extracted_value, reviewState: extractedRow.review_state },
          after: taxFact,
          sourceDocumentId: input.documentId,
          sourceReference: taxFact.sourceReference,
          actorId: input.actorId,
          ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
        });
      }
      await insertRevision(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: 'EXTRACTED_FACT',
        entityId: input.factId,
        actionCode: input.decision === 'REJECT' ? 'REJECT' : input.decision === 'CORRECT' ? 'CORRECT' : 'CONFIRM',
        before: { reviewState: extractedRow.review_state, reviewedValue: extractedRow.reviewed_value },
        after: { reviewState, reviewedValue, note: input.note ?? null },
        sourceDocumentId: input.documentId,
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      });
      await insertAudit(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: 'EXTRACTED_FACT',
        entityId: input.factId,
        actionCode: `EXTRACTED_FACT_${input.decision}`,
        before: { extractedValue: extractedRow.extracted_value },
        after: { reviewState, taxFactId: taxFact?.id ?? null },
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      });
      if (!taxFact) {
        return { fact: null, extracted: { ...mapExtractedFact(extracted), sourceDocumentId: input.documentId } };
      }
      return {
        fact: taxFact,
        extracted: {
          ...mapExtractedFact(extracted),
          sourceDocumentId: input.documentId,
        },
      };
    });
  }

  async listTaxFacts(
    firmId: UUID,
    caseId: UUID,
    filter: { factCode?: string; status?: string },
  ): Promise<TaxFactRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<TaxFactRow>(
        `SELECT id, tax_case_id, fact_code, fact_value, value_type, status,
                source_document_id, extracted_fact_id, source_reference,
                confirmed_by, confirmed_at, version
           FROM tax_facts
          WHERE tax_case_id = $1
            AND ($2::text IS NULL OR fact_code = $2)
            AND ($3::text IS NULL OR status = $3)
          ORDER BY fact_code, version DESC`,
        [caseId, filter.factCode ?? null, filter.status ?? null],
      );
      return rows.map(mapTaxFact);
    });
  }

  async createTaxFact(input: {
    firmId: UUID;
    caseId: UUID;
    factCode: string;
    value: unknown;
    valueType: string;
    status: 'PROPOSED' | 'CONFIRMED';
    sourceDocumentId?: UUID | null;
    sourceReference?: string | null;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TaxFactRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const versionRow = await client.query<{ next: number }>(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM tax_facts
          WHERE tax_case_id = $1 AND fact_code = $2`,
        [input.caseId, input.factCode],
      );
      if (input.status === 'CONFIRMED') {
        await client.query(
          `UPDATE tax_facts SET status = 'SUPERSEDED', updated_at = now()
            WHERE tax_case_id = $1 AND fact_code = $2 AND status = 'CONFIRMED'`,
          [input.caseId, input.factCode],
        );
      }
      const { rows } = await client.query<TaxFactRow>(
        `INSERT INTO tax_facts (
           tax_case_id, fact_code, fact_value, value_type, status,
           source_document_id, source_reference, confirmed_by, confirmed_at,
           version, created_by
         ) VALUES ($1,$2,$3::jsonb,$4,$5::text,$6,$7,
                   CASE WHEN $5::text = 'CONFIRMED' THEN $8::uuid ELSE NULL END,
                   CASE WHEN $5::text = 'CONFIRMED' THEN now() ELSE NULL END,
                   $9, $8)
         RETURNING *`,
        [
          input.caseId,
          input.factCode,
          JSON.stringify(input.value),
          input.valueType,
          input.status,
          input.sourceDocumentId ?? null,
          input.sourceReference ?? null,
          input.actorId,
          versionRow.rows[0]?.next ?? 1,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Tax fact insert returned no row');
      const fact = mapTaxFact(row);
      await insertRevision(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: 'TAX_FACT',
        entityId: fact.id,
        actionCode: input.status === 'CONFIRMED' ? 'CONFIRM' : 'CREATE',
        before: null,
        after: fact,
        sourceDocumentId: input.sourceDocumentId ?? null,
        sourceReference: input.sourceReference ?? null,
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      });
      return fact;
    });
  }

  async confirmTaxFact(input: {
    firmId: UUID;
    caseId: UUID;
    factId: UUID;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TaxFactRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const before = await client.query<TaxFactRow>(
        `SELECT * FROM tax_facts WHERE id = $1 AND tax_case_id = $2 FOR UPDATE`,
        [input.factId, input.caseId],
      );
      const previous = before.rows[0];
      if (!previous) throw new ServiceError('NOT_FOUND', 'Tax fact not found in this case');
      if (previous.status !== 'PROPOSED') {
        throw new ServiceError('CONFLICT', `A ${previous.status} fact cannot be confirmed`);
      }
      const updated = await client.query<TaxFactRow>(
        `UPDATE tax_facts
            SET status = 'CONFIRMED', confirmed_by = $3, confirmed_at = now(),
                version = version + 1, updated_at = now()
          WHERE id = $1 AND tax_case_id = $2
          RETURNING *`,
        [input.factId, input.caseId, input.actorId],
      );
      const row = updated.rows[0];
      if (!row) throw new Error('Tax fact update returned no row');
      const fact = mapTaxFact(row);
      await insertRevision(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: 'TAX_FACT',
        entityId: fact.id,
        actionCode: 'CONFIRM',
        before: mapTaxFact(previous),
        after: fact,
        sourceDocumentId: fact.sourceDocumentId,
        sourceReference: fact.sourceReference,
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      });
      return fact;
    });
  }

  async listInputRevisions(
    firmId: UUID,
    caseId: UUID,
    filter: { entityType: string; entityId: UUID; limit: number },
  ): Promise<InputRevisionRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        entity_type: string;
        entity_id: string;
        action_code: string;
        before_json: unknown;
        after_json: unknown;
        source_document_id: string | null;
        source_reference: string | null;
        actor_user_id: string | null;
        actor_name: string | null;
        correlation_id: string | null;
        occurred_at: Date;
      }>(
        `SELECT r.id, r.entity_type, r.entity_id, r.action_code, r.before_json, r.after_json,
                r.source_document_id, r.source_reference, r.actor_user_id,
                u.full_name AS actor_name, r.correlation_id, r.occurred_at
           FROM tax_input_revisions r
           LEFT JOIN app_users u ON u.id = r.actor_user_id
          WHERE r.firm_id = $1 AND r.tax_case_id = $2
            AND r.entity_type = $3 AND r.entity_id = $4
          ORDER BY r.occurred_at DESC, r.id DESC
          LIMIT $5`,
        [firmId, caseId, filter.entityType, filter.entityId, filter.limit],
      );
      return rows.map((row) => ({
        id: row.id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        actionCode: row.action_code,
        before: row.before_json,
        after: row.after_json,
        sourceDocumentId: row.source_document_id,
        sourceReference: row.source_reference,
        actorId: row.actor_user_id,
        actorName: row.actor_name,
        correlationId: row.correlation_id,
        occurredAt: row.occurred_at.toISOString(),
      }));
    });
  }

  async recordRevision(input: {
    firmId: UUID;
    caseId: UUID;
    actorId: UUID;
    correlationId?: string;
    revision: {
      entityType: string;
      entityId: UUID;
      actionCode: string;
      before: unknown;
      after: unknown;
      sourceDocumentId?: UUID | null;
      sourceReference?: string | null;
    };
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, (client) =>
      insertRevision(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: input.revision.entityType,
        entityId: input.revision.entityId,
        actionCode: input.revision.actionCode,
        before: input.revision.before,
        after: input.revision.after,
        sourceDocumentId: input.revision.sourceDocumentId ?? null,
        sourceReference: input.revision.sourceReference ?? null,
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      }),
    );
  }

  async appendAudit(input: {
    firmId: UUID;
    actorId: UUID;
    caseId: UUID | null;
    entityType: string;
    entityId: UUID | null;
    actionCode: string;
    before?: unknown;
    after?: unknown;
    correlationId?: string;
  }): Promise<void> {
    await withTenant(this.pool, input.firmId, (client) =>
      insertAudit(client, {
        firmId: input.firmId,
        caseId: input.caseId,
        entityType: input.entityType,
        entityId: input.entityId,
        actionCode: input.actionCode,
        before: input.before,
        after: input.after,
        actorId: input.actorId,
        ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
      }),
    );
  }
}

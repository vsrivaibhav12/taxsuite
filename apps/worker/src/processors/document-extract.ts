import { z } from 'zod';
import { ExtractionService, type ObjectStorage } from '@taxsuite/application';
import { PgWorkflowRepository, assertRestrictedDatabaseRole, createPool } from '@taxsuite/database';
import { createProductionExtractionExecutor } from '@taxsuite/document-ingestion';
import { FilesystemStorageAdapter, S3StorageAdapter } from '@taxsuite/storage';
import type { Pool } from 'pg';

const PayloadSchema = z
  .object({
    jobId: z.string().uuid(),
    firmId: z.string().uuid(),
    caseId: z.string().uuid(),
    documentId: z.string().uuid(),
    runId: z.string().uuid(),
  })
  .partial({ caseId: true, documentId: true, runId: true });

let pool: Pool | undefined;
let service: Promise<ExtractionService> | undefined;

function storageFromEnv(): ObjectStorage {
  const driver = process.env.STORAGE_DRIVER ?? 'filesystem';
  if (driver === 's3') {
    const endpoint = process.env.S3_ENDPOINT;
    const bucket = process.env.S3_BUCKET;
    const accessKeyId = process.env.S3_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'S3 storage requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY',
      );
    }
    return new S3StorageAdapter({
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
      region: process.env.S3_REGION ?? 'us-east-1',
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
      ...(process.env.S3_SESSION_TOKEN ? { sessionToken: process.env.S3_SESSION_TOKEN } : {}),
    });
  }
  if (driver !== 'filesystem') throw new Error(`Unsupported STORAGE_DRIVER "${driver}"`);
  return new FilesystemStorageAdapter(process.env.STORAGE_ROOT ?? './var/document-store');
}

function extractionService(): Promise<ExtractionService> {
  service ??= (async () => {
    const connectionString = process.env.DATABASE_WORKER_URL ?? process.env.DATABASE_APP_URL;
    if (!connectionString) {
      throw new Error(
        'DATABASE_WORKER_URL (preferred) or DATABASE_APP_URL is required to process ' +
          'document extraction jobs; runtime services never fall back to DATABASE_MIGRATION_URL',
      );
    }
    pool ??= createPool({ connectionString, applicationName: 'taxsuite-worker' });
    await assertRestrictedDatabaseRole(pool, 'TaxSuite worker');
    return new ExtractionService(
      new PgWorkflowRepository(pool),
      storageFromEnv(),
      createProductionExtractionExecutor(),
    );
  })();
  return service;
}

/**
 * Worker entry point for `document.extract`. The application service owns the
 * whole lifecycle (start, extract, complete/fail); this adapter only validates
 * the broker payload so a malformed message fails loudly.
 */
export async function processDocumentExtract(payload: unknown): Promise<{ jobId: string }> {
  const parsed = PayloadSchema.parse(payload);
  const extraction = await extractionService();
  await extraction.processJob(parsed.firmId, parsed.jobId);
  return { jobId: parsed.jobId };
}

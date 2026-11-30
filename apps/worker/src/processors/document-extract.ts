import { z } from 'zod';
import { ExtractionService } from '@taxsuite/application';
import {
  PgWorkflowRepository,
  assertRestrictedDatabaseRole,
  createCaseAutoAdvanceHook,
  createPool,
} from '@taxsuite/database';
import { createProductionExtractionExecutor } from '@taxsuite/document-ingestion';
import {
  UnconfiguredFieldProtector,
  createFieldProtector,
  parseRetiredKeyList,
  type SensitiveFieldProtector,
} from '@taxsuite/security';
import { objectStorageFromEnv } from '@taxsuite/storage';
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

/**
 * The same keyed protector the API uses, so a PAN declared in an imported file can be
 * compared with the client's stored fingerprint. Null when the keys are not configured:
 * a declared PAN then cannot be verified and a structured import carrying one is rejected.
 */
function protectorFromEnv(): SensitiveFieldProtector | null {
  const encryptionKey = process.env.FIELD_ENCRYPTION_KEY;
  const fingerprintKey = process.env.FIELD_FINGERPRINT_KEY;
  if (!encryptionKey || !fingerprintKey) return null;
  const protector = createFieldProtector({
    encryptionKey,
    fingerprintKey,
    ...(process.env.FIELD_ENCRYPTION_KEY_ID ? { keyId: process.env.FIELD_ENCRYPTION_KEY_ID } : {}),
    retiredEncryptionKeys: parseRetiredKeyList(process.env.FIELD_ENCRYPTION_KEYS_RETIRED),
  });
  return protector instanceof UnconfiguredFieldProtector ? null : protector;
}
let service: Promise<ExtractionService> | undefined;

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
    const repository = new PgWorkflowRepository(pool);
    return new ExtractionService(
      repository,
      objectStorageFromEnv(),
      createProductionExtractionExecutor(),
      { provider: repository, protector: protectorFromEnv() },
      createCaseAutoAdvanceHook(pool),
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

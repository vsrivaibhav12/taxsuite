import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createFieldProtector } from '@taxsuite/security';
import {
  ExtractionService,
  IDENTITY_FLAG_FACT_CODE,
  IMPORT_IDENTITY_MISMATCH,
  type ExtractionOutcome,
} from './extraction';

const protector = createFieldProtector({
  encryptionKey: Buffer.alloc(32, 3),
  fingerprintKey: Buffer.alloc(32, 5),
});
const CLIENT_PAN = 'KLMNP4321Q'; // synthetic
const OTHER_PAN = 'WXYZA9876B'; // synthetic
const body = Buffer.from('synthetic');

function harness(outcome: ExtractionOutcome) {
  const calls: { completed: unknown[]; failed: Array<{ code: string; message: string }> } = {
    completed: [],
    failed: [],
  };
  const document = {
    id: 'doc',
    caseId: 'case',
    objectStorageKey: 'k',
    sha256: createHash('sha256').update(body).digest('hex'),
    documentType: 'AIS',
    mimeType: 'application/json',
  };
  const repository = {
    loadExtractionContext: async () => ({
      job: { status: 'QUEUED', timeoutMs: 1000, leaseExpiresAt: null },
      document,
      run: { id: 'run' },
    }),
    startExtraction: async () => undefined,
    heartbeatJob: async () => undefined,
    completeExtraction: async (input: unknown) => void calls.completed.push(input),
    failExtraction: async (input: { code: string; message: string }) =>
      void calls.failed.push(input),
    loadImportIdentityContext: async () => ({
      clientPanFingerprint: protector.protect(CLIENT_PAN).fingerprint,
      assessmentYearLabel: 'AY 2026-27',
    }),
  };
  const service = new ExtractionService(
    repository as never,
    { getObject: async () => ({ body }) } as never,
    { execute: async () => outcome },
    { provider: repository as never, protector },
  );
  return { service, calls };
}

const outcome = (over: Partial<ExtractionOutcome>): ExtractionOutcome => ({
  status: 'COMPLETED',
  extractorName: 'x',
  extractorVersion: '1.0.0',
  candidates: [{ factCode: 'A.B', value: '1', confidence: 0.9, locator: { row: 1 } }],
  warnings: [],
  ...over,
});

describe('ExtractionService association guard', () => {
  it('rejects a structured file for another client with a masked reason and no facts', async () => {
    const { service, calls } = harness(
      outcome({
        declaredIdentity: { pan: OTHER_PAN, assessmentYears: ['2026-27'], structured: true },
      }),
    );
    await service.processJob('firm', 'job');
    expect(calls.completed).toHaveLength(0);
    expect(calls.failed).toHaveLength(1);
    expect(calls.failed[0]?.code).toBe(IMPORT_IDENTITY_MISMATCH);
    expect(calls.failed[0]?.message).toContain('XXXXXX876B');
    expect(JSON.stringify(calls)).not.toContain(OTHER_PAN);
    expect(JSON.stringify(calls)).not.toContain(CLIENT_PAN);
  });

  it('turns an OCR/PDF year mismatch into a flagged pending proposal, never a block', async () => {
    const { service, calls } = harness(
      outcome({
        status: 'PARTIAL',
        declaredIdentity: { pan: OTHER_PAN, assessmentYears: ['2024-25'], structured: false },
      }),
    );
    await service.processJob('firm', 'job');
    expect(calls.failed).toHaveLength(0);
    const completed = calls.completed[0] as {
      candidates: Array<{ factCode: string; confidence: number }>;
      result: { warnings: string[] };
    };
    const flags = completed.candidates.filter((c) =>
      c.factCode.startsWith(IDENTITY_FLAG_FACT_CODE),
    );
    expect(flags).toHaveLength(2);
    expect(new Set(flags.map((flag) => flag.factCode)).size).toBe(2);
    expect(flags.every((flag) => flag.confidence < 0.9)).toBe(true);
    expect(completed.candidates.some((c) => c.factCode === 'A.B')).toBe(true);
    expect(JSON.stringify(calls)).not.toContain(OTHER_PAN);
  });

  it('adds nothing when the identity agrees, and never persists the declared identity', async () => {
    const { service, calls } = harness(
      outcome({
        declaredIdentity: { pan: CLIENT_PAN, assessmentYears: ['2026-27'], structured: true },
      }),
    );
    await service.processJob('firm', 'job');
    const completed = calls.completed[0] as { candidates: unknown[] };
    expect(completed.candidates).toHaveLength(1);
    expect(JSON.stringify(calls)).not.toContain(CLIENT_PAN);
  });
});

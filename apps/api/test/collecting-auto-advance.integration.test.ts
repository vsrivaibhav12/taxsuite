import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createDocumentWorkflowTestExecutor } from '@taxsuite/document-ingestion';
import { SignatureContentScanner, createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api collecting auto-advance');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const PERIOD_CODE = `FY2025-26-ADV-${run}`;
const STORAGE_ROOT = path.resolve(process.cwd(), '.dev', `storage-adv-${run}`);

const FORM16 = Buffer.from(
  JSON.stringify({
    synthetic: true,
    documentType: 'FORM_16',
    employer: { name: 'Example Analytics Pvt Ltd', tan: 'HYDE01234B' },
    employee: { name: 'Synthetic Employee', syntheticIdentifier: 'SYNTH-PAN-0001', assessmentYear: '2026-27' },
    salary: { gross: '1800000.00', exemptAllowances: '300000.00', taxable: '1500000.00' },
    tds: { deducted: '125000.00', deductor: 'Example Analytics Pvt Ltd' },
  }),
);
const EICAR = Buffer.from(
  String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`,
  'utf8',
);

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const SESSIONS: Record<string, ServerSession> = {
  preparer: {
    sessionId: `sess-adv-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  reviewer: {
    sessionId: `sess-adv-reviewer-${run}`,
    userId: REVIEWER,
    firmId: FIRM,
    roles: ['REVIEWER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
};
const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('COLLECTING to PROCESSING auto-advance against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  const as = (key: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', key),
    post: (url: string) => request(server).post(url).set('x-test-session', key),
    put: (url: string) => request(server).put(url).set('x-test-session', key),
    patch: (url: string) => request(server).patch(url).set('x-test-session', key),
  });

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-advance-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name) VALUES ($1,$2,'Preparer'), ($3,$4,'Reviewer')`,
      [PREPARER, `adv-preparer-${run}@example.test`, REVIEWER, `adv-reviewer-${run}@example.test`],
    );
    await withTenant(pool, FIRM, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Adv Firm','Adv Firm')`, [
        FIRM,
      ]);
      for (const [userId, role] of [
        [PREPARER, 'TAX_PREPARER'],
        [REVIEWER, 'REVIEWER'],
      ]) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM, userId, role],
        );
      }
    });
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );
    process.env.STORAGE_ROOT = STORAGE_ROOT;
    delete process.env.QUEUE_DRIVER;
    app = await createApp({
      pool,
      sessionResolver: resolver,
      contentScanner: new SignatureContentScanner(),
      extractionExecutor: createDocumentWorkflowTestExecutor(),
      fieldProtector: createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      }),
    });
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await rm(STORAGE_ROOT, { recursive: true, force: true }).catch(() => undefined);
  });

  async function newCollectingCase(name: string): Promise<string> {
    const client = await as('preparer')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: name });
    expect(client.status).toBe(201);
    const created = await as('preparer')
      .post('/api/v1/tax-cases')
      .send({ clientId: client.body.id, periodCode: PERIOD_CODE, purpose: 'ORIGINAL' });
    expect(created.status).toBe(201);
    const moved = await as('preparer')
      .patch(`/api/v1/tax-cases/${created.body.id}`)
      .set('if-match', '"1"')
      .send({ status: 'COLLECTING' });
    expect(moved.status).toBe(200);
    return created.body.id as string;
  }

  async function register(caseId: string, bytes: Buffer, filename: string) {
    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename,
        mimeType: 'application/json',
        sizeBytes: bytes.length,
        documentType: 'FORM_16',
      });
    expect(intent.status).toBe(201);
    const upload = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(bytes);
    return { intent, upload };
  }

  const statusOf = async (caseId: string) =>
    (await as('preparer').get(`/api/v1/tax-cases/${caseId}`)).body.status as string;

  it('stays COLLECTING on an income edit and while extracted facts await review, then advances once all are reviewed', async () => {
    const caseId = await newCollectingCase('Advance Client');

    // A plain edit never advances the case.
    const income = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({ headCode: 'SALARY', sourceName: 'Employer', grossAmount: '100.00', exemptAmount: '0.00' });
    expect(income.status).toBe(201);
    expect(await statusOf(caseId)).toBe('COLLECTING');

    const { intent } = await register(caseId, FORM16, 'form16.json');
    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents`)
      .set('idempotency-key', `adv-register-${run}`)
      .send({
        documentType: 'FORM_16',
        filename: 'form16.json',
        mimeType: 'application/json',
        sizeBytes: FORM16.length,
        uploadToken: intent.body.uploadToken,
        sha256: createHash('sha256').update(FORM16).digest('hex'),
      });
    expect(registered.status).toBe(202);
    expect(registered.body.document.status).toBe('REVIEW_REQUIRED');
    // Extraction finished, but every fact is still pending review.
    expect(await statusOf(caseId)).toBe('COLLECTING');

    const documentId = registered.body.document.id as string;
    const extraction = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
    const facts: Array<{ id: string }> = extraction.body.runs[0].facts;
    expect(facts.length).toBeGreaterThan(1);

    for (const [index, fact] of facts.entries()) {
      const review = await as('reviewer')
        .post(`/api/v1/documents/${documentId}/extracted-facts/${fact.id}/review`)
        .send({ decision: 'REJECT', note: 'Not used in this test' });
      expect(review.status).toBe(201);
      if (index < facts.length - 1) expect(await statusOf(caseId)).toBe('COLLECTING');
    }
    expect(await statusOf(caseId)).toBe('PROCESSING');

    const audit = await withTenant(pool, FIRM, (client) =>
      client.query<{ action_code: string; reason: string | null }>(
        `SELECT action_code, reason FROM audit_events
          WHERE firm_id = $1 AND tax_case_id = $2 AND action_code LIKE 'CASE_AUTO_ADVANCE%'
          ORDER BY action_code`,
        [FIRM, caseId],
      ),
    );
    expect(audit.rows.map((row) => row.action_code).sort()).toEqual([
      'CASE_AUTO_ADVANCED',
      'CASE_AUTO_ADVANCE_EVIDENCE',
    ]);
    expect(audit.rows.find((row) => row.action_code === 'CASE_AUTO_ADVANCED')?.reason).toBe('COLLECTING_COMPLETE:EXTRACTED_FACT_REVIEWED');
  });

  it('never advances a case with a quarantined document, even after every fact is reviewed', async () => {
    const caseId = await newCollectingCase('Quarantine Client');
    const { intent } = await register(caseId, FORM16, 'ok.json');
    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents`)
      .set('idempotency-key', `adv-register-q-${run}`)
      .send({
        documentType: 'FORM_16',
        filename: 'ok.json',
        mimeType: 'application/json',
        sizeBytes: FORM16.length,
        uploadToken: intent.body.uploadToken,
        sha256: createHash('sha256').update(FORM16).digest('hex'),
      });
    expect(registered.status).toBe(202);

    const bad = await register(caseId, EICAR, 'payload.txt');
    expect(bad.upload.status).toBe(422);

    const documentId = registered.body.document.id as string;
    const extraction = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
    for (const fact of extraction.body.runs[0].facts as Array<{ id: string }>) {
      await as('reviewer')
        .post(`/api/v1/documents/${documentId}/extracted-facts/${fact.id}/review`)
        .send({ decision: 'REJECT', note: 'Not used in this test' });
    }
    expect(await statusOf(caseId)).toBe('COLLECTING');
  });
});

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createDocumentWorkflowTestExecutor } from '@taxsuite/document-ingestion';
import { SignatureContentScanner, createFieldProtector } from '@taxsuite/security';
import PDFDocument from 'pdfkit';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api documents workflow');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-DOC-${run}`;
const STORAGE_ROOT = path.resolve(process.cwd(), '.dev', `storage-test-${run}`);

const SYNTHETIC_FORM16 = Buffer.from(
  JSON.stringify({
    synthetic: true,
    documentType: 'FORM_16',
    employer: { name: 'Example Analytics Pvt Ltd', tan: 'HYDE01234B' },
    employee: {
      name: 'Synthetic Employee',
      syntheticIdentifier: 'SYNTH-PAN-0001',
      assessmentYear: '2026-27',
    },
    salary: { gross: '1800000.00', exemptAllowances: '300000.00', taxable: '1500000.00' },
    tds: { deducted: '125000.00', deductor: 'Example Analytics Pvt Ltd' },
  }),
);
const FORM16_SHA = createHash('sha256').update(SYNTHETIC_FORM16).digest('hex');

const EICAR_PAYLOAD = Buffer.from(
  String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`,
  'utf8',
);

const INCOMPLETE_FORM16 = Buffer.from(
  JSON.stringify({ synthetic: true, documentType: 'FORM_16' }),
);

/** Text-based Part A/Part B layout with the employer TAN deliberately absent. */
async function buildPartialForm16Pdf(): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve) => {
    document.on('end', () => resolve(Buffer.concat(chunks)));
  });

  document.font('Helvetica-Bold').fontSize(16).text('FORM 16', 50, 50);
  document
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART A - DETAILS OF DEDUCTOR AND EMPLOYEE', 50, 90);
  document.font('Helvetica').fontSize(10);
  const partA = [
    'Assessment Year: 2026-27',
    'Name and address of the Employer',
    'Example Analytics Pvt Ltd',
    'Name and address of the Employee',
    'Synthetic Employee',
    'PAN of the Employee: SYNTH-PAN-0001',
  ];
  let y = 120;
  for (const line of partA) {
    document.text(line, 50, y);
    y += 20;
  }

  document.addPage();
  document
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART B - DETAILS OF SALARY PAID AND TAX DEDUCTED', 50, 50);
  document.font('Helvetica').fontSize(10);
  const partB = [
    '1. Gross Salary 1,800,000.00',
    '2. Allowances exempt under section 10 300,000.00',
    '3. Perquisites 0.00',
    '4. Income chargeable under the head Salaries 1,500,000.00',
    '5. Total tax deducted 125,000.00',
    'Name of the Deductor: Example Analytics Pvt Ltd',
  ];
  let partBy = 90;
  for (const line of partB) {
    document.text(line, 50, partBy);
    partBy += 20;
  }

  document.end();
  return finished;
}

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  preparer: {
    sessionId: `sess-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  reviewer: {
    sessionId: `sess-reviewer-${run}`,
    userId: REVIEWER,
    firmId: FIRM_A,
    roles: ['REVIEWER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  outsider: {
    sessionId: `sess-outsider-${run}`,
    userId: OUTSIDER,
    firmId: FIRM_B,
    roles: ['PARTNER'],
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

interface ExtractedFact {
  id: string;
  factCode: string;
  reviewState: string;
  extractedValue: unknown;
}

suite('document-to-confirmed-tax-data workflow against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let documentId = '';
  let uploadToken = '';
  let registrationJobId = '';
  let reconciliationRunId = '';
  let reconciliationItemId = '';
  let extractionFacts: ExtractedFact[] = [];

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-document-test' });

    const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls) {
      throw new Error('API integration tests must connect as a non-superuser role');
    }

    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer'), ($3,$4,'Reviewer'), ($5,$6,'Outsider')`,
      [
        PREPARER,
        `doc-preparer-${run}@example.test`,
        REVIEWER,
        `doc-reviewer-${run}@example.test`,
        OUTSIDER,
        `doc-outsider-${run}@example.test`,
      ],
    );
    await seedFirm(FIRM_A, 'Document Firm A', [
      [PREPARER, 'TAX_PREPARER'],
      [REVIEWER, 'REVIEWER'],
    ]);
    await seedFirm(FIRM_B, 'Document Firm B', [[OUTSIDER, 'PARTNER']]);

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

  async function seedFirm(
    firmId: string,
    name: string,
    members: Array<[string, string]>,
  ): Promise<void> {
    await withTenant(pool, firmId, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,$2,$2)`,
        [firmId, name],
      );
      for (const [userId, roleCode] of members) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [firmId, userId, roleCode],
        );
      }
    });
  }

  function as(key: string) {
    const agent = request(server);
    return {
      get: (url: string) => agent.get(url).set('x-test-session', key),
      post: (url: string) => agent.post(url).set('x-test-session', key),
      put: (url: string) => agent.put(url).set('x-test-session', key),
      patch: (url: string) => agent.patch(url).set('x-test-session', key),
      delete: (url: string) => agent.delete(url).set('x-test-session', key),
    };
  }

  it('creates a client and tax case as the preparer', async () => {
    const client = await as('preparer').post('/api/v1/clients').send({
      clientKind: 'INDIVIDUAL',
      displayName: 'Synthetic Form 16 Client',
    });
    expect(client.status).toBe(201);

    const taxCase = await as('preparer').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
    });
    expect(taxCase.status).toBe(201);
    expect(taxCase.body.framework).toBe('ACT_1961');
    caseId = taxCase.body.id;
  });

  it('rejects an upload intent from a reviewer without document:write', async () => {
    const response = await as('reviewer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename: 'form16.json',
        mimeType: 'application/json',
        sizeBytes: SYNTHETIC_FORM16.length,
        documentType: 'FORM_16',
      });
    expect(response.status).toBe(403);
  });

  it('issues a server-controlled upload intent', async () => {
    const response = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename: 'form16.json',
        mimeType: 'application/json',
        sizeBytes: SYNTHETIC_FORM16.length,
        documentType: 'FORM_16',
      });
    expect(response.status).toBe(201);
    expect(response.body.uploadUrl).toContain('/api/v1/document-uploads/');
    expect(response.body.method).toBe('PUT');
    documentId = response.body.documentId;
    uploadToken = response.body.uploadToken;
  });

  it('stores raw bytes through the single-use upload target', async () => {
    const response = await as('preparer')
      .put(`/api/v1/document-uploads/${uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(SYNTHETIC_FORM16);
    expect(response.status).toBe(200);
    expect(response.body.sha256).toBe(FORM16_SHA);
    expect(response.body.sizeBytes).toBe(SYNTHETIC_FORM16.length);

    const stored = await as('preparer').get(`/api/v1/documents/${documentId}`);
    expect(stored.status).toBe(200);
    expect(stored.body.status).toBe('UPLOADED');
    expect(stored.body.scanStatus).toBe('CLEAN');
    expect(stored.body.scanEngine).toBe('signature-scanner');
    expect(stored.body.scanCompletedAt).toBeTruthy();
  });

  it('quarantines content that fails the malware scan and withholds the bytes', async () => {
    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename: 'payload.txt',
        mimeType: 'text/csv',
        sizeBytes: EICAR_PAYLOAD.length,
        documentType: 'FORM_16',
      });
    expect(intent.status).toBe(201);

    const upload = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(EICAR_PAYLOAD);
    expect(upload.status).toBe(422);
    expect(upload.body.code).toBe('VALIDATION_FAILED');

    const quarantined = await as('preparer').get(`/api/v1/documents/${intent.body.documentId}`);
    expect(quarantined.status).toBe(200);
    expect(quarantined.body.status).toBe('QUARANTINED');
    expect(quarantined.body.scanStatus).toBe('INFECTED');

    const download = await as('preparer').get(
      `/api/v1/documents/${intent.body.documentId}/content`,
    );
    expect(download.status).toBe(409);

    const rescan = await as('preparer').post(
      `/api/v1/documents/${intent.body.documentId}/scan`,
    );
    expect(rescan.status).toBe(409);
  });

  it('parses a real text PDF, reports PARTIAL and invents nothing for a missing field', async () => {
    const pdf = await buildPartialForm16Pdf();
    const sha256 = createHash('sha256').update(pdf).digest('hex');

    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename: 'form16-partial.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        documentType: 'FORM_16',
      });
    expect(intent.status).toBe(201);

    const upload = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(pdf);
    expect(upload.status).toBe(200);
    expect(upload.body.sha256).toBe(sha256);

    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents`)
      .set('idempotency-key', `register-pdf-${run}`)
      .send({
        documentType: 'FORM_16',
        filename: 'form16-partial.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        uploadToken: intent.body.uploadToken,
        sha256,
      });
    expect(registered.status).toBe(202);
    expect(registered.body.job.status).toBe('SUCCEEDED');
    expect(registered.body.document.status).toBe('REVIEW_REQUIRED');
    expect(registered.body.job.result).toMatchObject({ status: 'PARTIAL' });
    expect(registered.body.job.result.warnings.length).toBeGreaterThan(0);

    const content = await as('reviewer').get(
      `/api/v1/documents/${intent.body.documentId}/content`,
    );
    expect(content.status).toBe(200);
    expect(content.headers['content-disposition']).toMatch(
      /^inline; filename="form16-partial\.pdf"$/,
    );

    const extraction = await as('reviewer').get(
      `/api/v1/documents/${intent.body.documentId}/extraction`,
    );
    expect(extraction.status).toBe(200);
    expect(extraction.body.runs).toHaveLength(1);
    expect(extraction.body.runs[0].status).toBe('PARTIAL');
    const facts: Array<{
      factCode: string;
      extractedValue: unknown;
      sourcePage: number | null;
      sourceLocator: Record<string, unknown> | null;
      confidence: number;
    }> = extraction.body.runs[0].facts;
    const codes = facts.map((fact) => fact.factCode);
    expect(codes).not.toContain('EMPLOYER_TAN');
    expect(codes).toContain('SALARY_TAXABLE');
    const taxable = facts.find((fact) => fact.factCode === 'SALARY_TAXABLE');
    expect(taxable?.extractedValue).toBe('1500000.00');
    expect(taxable?.sourcePage).toBe(2);
    expect(taxable?.sourceLocator).toBeTruthy();
    expect(taxable?.confidence).toBeGreaterThan(0.8);
  });

  it('registers the document, runs extraction and keeps facts as proposals', async () => {
    const response = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents`)
      .set('idempotency-key', `register-${run}`)
      .send({
        documentType: 'FORM_16',
        filename: 'form16.json',
        mimeType: 'application/json',
        sizeBytes: SYNTHETIC_FORM16.length,
        uploadToken,
        sha256: FORM16_SHA,
      });
    expect(response.status).toBe(202);
    expect(response.body.document.sha256).toBe(FORM16_SHA);
    expect(response.body.job.status).toBe('SUCCEEDED');
    expect(response.body.document.status).toBe('REVIEW_REQUIRED');
    registrationJobId = response.body.job.id;

    const facts = await as('preparer').get(`/api/v1/tax-cases/${caseId}/facts`);
    expect(facts.status).toBe(200);
    expect(facts.body.items).toEqual([]);
  });

  it('replays only failed jobs and leaves the original job immutable', async () => {
    const sha256 = createHash('sha256').update(INCOMPLETE_FORM16).digest('hex');
    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`)
      .send({
        filename: 'incomplete.json',
        mimeType: 'application/json',
        sizeBytes: INCOMPLETE_FORM16.length,
        documentType: 'FORM_16',
      });
    expect(intent.status).toBe(201);

    const upload = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(INCOMPLETE_FORM16);
    expect(upload.status).toBe(200);

    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/documents`)
      .set('idempotency-key', `register-incomplete-${run}`)
      .send({
        documentType: 'FORM_16',
        filename: 'incomplete.json',
        mimeType: 'application/json',
        sizeBytes: INCOMPLETE_FORM16.length,
        uploadToken: intent.body.uploadToken,
        sha256,
      });
    expect(registered.status).toBe(202);
    // A first failure is retryable, so the job returns to QUEUED for the worker.
    expect(registered.body.job.status).toBe('QUEUED');
    const failedJobId: string = registered.body.job.id;

    const retried = await as('preparer')
      .post(`/api/v1/documents/${intent.body.documentId}/process`)
      .set('idempotency-key', `process-retry-${run}`);
    expect(retried.status).toBe(202);
    expect(retried.body.id).toBe(failedJobId);

    const exhausted = await as('preparer')
      .post(`/api/v1/documents/${intent.body.documentId}/process`)
      .set('idempotency-key', `process-exhaust-${run}`);
    expect(exhausted.status).toBe(202);
    expect(exhausted.body.status).toBe('DEAD_LETTER');

    const refused = await as('preparer')
      .post(`/api/v1/jobs/${registrationJobId}/replay`)
      .set('idempotency-key', `replay-succeeded-${run}`);
    expect(refused.status).toBe(409);

    const replayKey = `replay-failed-${run}`;
    const replayed = await as('preparer')
      .post(`/api/v1/jobs/${failedJobId}/replay`)
      .set('idempotency-key', replayKey);
    expect(replayed.status).toBe(202);
    expect(replayed.body.parentJobId).toBe(failedJobId);
    expect(replayed.body.replayCount).toBe(1);
    expect(replayed.headers.location).toBe(`/api/v1/jobs/${replayed.body.id}`);

    const repeated = await as('preparer')
      .post(`/api/v1/jobs/${failedJobId}/replay`)
      .set('idempotency-key', replayKey);
    expect(repeated.status).toBe(202);
    expect(repeated.body.id).toBe(replayed.body.id);

    const original = await as('preparer').get(`/api/v1/jobs/${failedJobId}`);
    expect(original.status).toBe(200);
    expect(original.body.status).toBe('DEAD_LETTER');
    expect(original.body.replayCount).toBe(0);
    expect(original.body.parentJobId).toBeNull();
  });

  it('lists extracted facts with source locators and confidence', async () => {
    const response = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
    expect(response.status).toBe(200);
    expect(response.body.runs).toHaveLength(1);
    const facts: ExtractedFact[] = response.body.runs[0].facts;
    expect(facts.length).toBeGreaterThanOrEqual(10);
    expect(facts.every((fact) => fact.reviewState === 'PENDING')).toBe(true);
    const tds = facts.find((fact) => fact.factCode === 'TDS_DEDUCTED');
    expect(tds?.extractedValue).toBe('125000.00');
    extractionFacts = facts;
  });

  it('confirms, corrects and rejects proposals as a reviewer', async () => {
    const find = (code: string): ExtractedFact => {
      const fact = extractionFacts.find((candidate) => candidate.factCode === code);
      if (!fact) throw new Error(`missing extracted fact ${code}`);
      return fact;
    };

    const accepted = await as('reviewer')
      .post(
        `/api/v1/documents/${documentId}/extracted-facts/${find('TDS_DEDUCTED').id}/review`,
      )
      .send({ decision: 'ACCEPT', note: 'Matches Form 16 Part B' });
    expect(accepted.status).toBe(201);
    expect(accepted.body.fact.status).toBe('CONFIRMED');
    expect(accepted.body.fact.value).toBe('125000.00');
    expect(accepted.body.fact.sourceReference).toMatch(/^Form 16 /);

    const corrected = await as('reviewer')
      .post(
        `/api/v1/documents/${documentId}/extracted-facts/${find('SALARY_TAXABLE').id}/review`,
      )
      .send({ decision: 'CORRECT', correctedValue: '1500000.00', note: 'Rounded check' });
    expect(corrected.status).toBe(201);
    expect(corrected.body.fact.status).toBe('CONFIRMED');
    expect(corrected.body.extracted.reviewState).toBe('CORRECTED');

    const rejected = await as('reviewer')
      .post(
        `/api/v1/documents/${documentId}/extracted-facts/${find('EMPLOYER_TAN').id}/review`,
      )
      .send({ decision: 'REJECT', note: 'Not needed for ITR-1' });
    expect(rejected.status).toBe(201);
    expect(rejected.body.fact).toBeNull();
    expect(rejected.body.extracted.reviewState).toBe('REJECTED');

    const confirmed = await as('reviewer').get(
      `/api/v1/tax-cases/${caseId}/facts?status=CONFIRMED`,
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.items.map((fact: { factCode: string }) => fact.factCode).sort()).toEqual([
      'SALARY_TAXABLE',
      'TDS_DEDUCTED',
    ]);

    const firstHistory = await as('reviewer').get(
      `/api/v1/documents/${documentId}/extracted-facts/${find('TDS_DEDUCTED').id}/history`,
    );
    expect(firstHistory.status).toBe(200);
    expect(firstHistory.body.items).toHaveLength(1);
    expect(firstHistory.body.items[0]).toMatchObject({
      actionCode: 'ACCEPTED',
      previousReviewState: 'PENDING',
      newReviewState: 'ACCEPTED',
      actorUserId: REVIEWER,
    });

    const reReviewed = await as('reviewer')
      .post(
        `/api/v1/documents/${documentId}/extracted-facts/${find('TDS_DEDUCTED').id}/review`,
      )
      .send({ decision: 'CORRECT', correctedValue: '125000.00', note: 'Second pass on same field' });
    expect(reReviewed.status).toBe(201);
    expect(reReviewed.body.extracted.reviewState).toBe('CORRECTED');

    const history = await as('reviewer').get(
      `/api/v1/documents/${documentId}/extracted-facts/${find('TDS_DEDUCTED').id}/history`,
    );
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(2);
    expect(history.body.items[0]).toMatchObject({
      actionCode: 'CORRECTED',
      previousReviewState: 'ACCEPTED',
      newReviewState: 'CORRECTED',
      note: 'Second pass on same field',
    });
  });

  it('stores and retrieves the document with an integrity hash', async () => {
    const response = await as('reviewer').get(`/api/v1/documents/${documentId}/content`);
    expect(response.status).toBe(200);
    expect(response.headers.etag).toBe(`"${FORM16_SHA}"`);
    expect(response.headers['x-content-sha256']).toBe(FORM16_SHA);
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="form16\.json"$/,
    );
    const returned = Buffer.isBuffer(response.body)
      ? response.body
      : Buffer.from(JSON.stringify(response.body));
    expect(returned.toString('utf8')).toBe(SYNTHETIC_FORM16.toString('utf8'));
  });

  it('records structured inputs, reconciles them and freezes a snapshot', async () => {
    const income = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Example Analytics Pvt Ltd',
        grossAmount: '1800000.00',
        exemptAmount: '300000.00',
        taxableAmount: '1500000.00',
        sourceDocumentId: documentId,
        sourceReference: 'Form 16 Part B',
      });
    expect(income.status).toBe(201);
    expect(income.headers.etag).toBe('"1"');

    const credit = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/tax-credits`)
      .send({
        creditType: 'TDS',
        deductorOrBank: 'Example Analytics Pvt Ltd',
        amountClaimed: '125000.00',
        sourceDocumentId: documentId,
      });
    expect(credit.status).toBe(201);

    const election = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' });
    expect(election.status).toBe(201);

    const reconciliation = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/reconciliations`)
      .send({
        reconciliationType: 'FORM16_TDS_VS_TAX_CREDITS',
        sourceA: 'FORM_16',
        sourceB: 'TAX_CREDITS',
      });
    expect(reconciliation.status).toBe(201);
    expect(reconciliation.body.summary).toMatchObject({ matched: 1, mismatches: 0 });
    expect(reconciliation.body.items[0].matchStatus).toBe('MATCHED');
    reconciliationRunId = reconciliation.body.id;
    reconciliationItemId = reconciliation.body.items[0].id;

    const salaryReconciliation = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/reconciliations`)
      .send({
        reconciliationType: 'FORM16_SALARY_VS_INCOME_ITEMS',
        sourceA: 'FORM_16',
        sourceB: 'INCOME_ITEMS',
      });
    expect(salaryReconciliation.status).toBe(201);
    expect(salaryReconciliation.body.items[0].matchStatus).toBe('MATCHED');

    const requirements = await as('preparer').get(
      `/api/v1/tax-cases/${caseId}/input-snapshot-requirements`,
    );
    expect(requirements.status).toBe(200);
    expect(requirements.body.status).toBe('COMPLETE');
    expect(requirements.body.blockers).toEqual([]);
    expect(requirements.body.overrideToken).toMatch(/^[0-9a-f]{64}$/);

    const snapshot = await as('preparer').post(`/api/v1/tax-cases/${caseId}/input-snapshots`);
    expect(snapshot.status).toBe(201);
    expect(snapshot.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshot.body.snapshotVersion).toBe(1);

    const stored = await as('preparer').get(
      `/api/v1/tax-cases/${caseId}/input-snapshots/${snapshot.body.id}`,
    );
    expect(stored.status).toBe(200);
    expect(stored.body.payload.schemaVersion).toBe('taxsuite.confirmed-inputs.v2');
    expect(stored.body.payload.completeness).toMatchObject({
      status: 'COMPLETE',
      blockers: [],
      override: { used: false, reason: null, token: null },
    });
    expect(stored.body.payload.confirmedFacts).toHaveLength(2);
    expect(stored.body.payload.incomeItems).toHaveLength(1);
    expect(stored.body.payload.taxCredits).toHaveLength(1);
    expect(stored.body.payload.taxElections).toHaveLength(1);
  });

  it('resolves a reconciliation item with version control and audit history', async () => {
    const items = await as('preparer').get(
      `/api/v1/tax-cases/${caseId}/reconciliations/${reconciliationRunId}/items`,
    );
    expect(items.status).toBe(200);
    const item = items.body.items.find(
      (candidate: { id: string }) => candidate.id === reconciliationItemId,
    );
    expect(item.matchStatus).toBe('MATCHED');
    expect(item.resolutionCode).toBeNull();
    expect(item.version).toBe(1);

    const missingVersion = await as('preparer').patch(
      `/api/v1/tax-cases/${caseId}/reconciliations/${reconciliationRunId}/items/${reconciliationItemId}`,
    );
    expect(missingVersion.status).toBe(422);

    const resolved = await as('preparer')
      .patch(
        `/api/v1/tax-cases/${caseId}/reconciliations/${reconciliationRunId}/items/${reconciliationItemId}`,
      )
      .set('if-match', '"1"')
      .send({
        resolutionCode: 'ACCEPTED',
        note: 'Form 16 Part B TDS agrees with the tax credit entry',
      });
    expect(resolved.status).toBe(200);
    expect(resolved.headers.etag).toBe('"2"');
    expect(resolved.body).toMatchObject({
      resolutionCode: 'ACCEPTED',
      resolutionNote: 'Form 16 Part B TDS agrees with the tax credit entry',
      reviewedBy: PREPARER,
      version: 2,
    });

    const stale = await as('preparer')
      .patch(
        `/api/v1/tax-cases/${caseId}/reconciliations/${reconciliationRunId}/items/${reconciliationItemId}`,
      )
      .set('if-match', '"1"')
      .send({ resolutionCode: 'WAIVED', note: 'Ignores the version it just read' });
    expect(stale.status).toBe(412);

    const revision = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ action_code: string; before_json: unknown; after_json: unknown }>(
        `SELECT action_code, before_json, after_json FROM tax_input_revisions
          WHERE tax_case_id = $1 AND entity_type = 'RECONCILIATION_ITEM' AND entity_id = $2`,
        [caseId, reconciliationItemId],
      ),
    );
    expect(revision.rows).toHaveLength(1);
    expect(revision.rows[0]?.action_code).toBe('UPDATE');
    expect(revision.rows[0]?.after_json).toMatchObject({ resolutionCode: 'ACCEPTED' });
  });

  it('blocks an incomplete snapshot, then accepts a reasoned override with the current token', async () => {
    const client = await as('preparer').post('/api/v1/clients').send({
      clientKind: 'INDIVIDUAL',
      displayName: 'Incomplete Snapshot Client',
    });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
    });
    expect(taxCase.status).toBe(201);
    const emptyCaseId: string = taxCase.body.id;

    const requirements = await as('preparer').get(
      `/api/v1/tax-cases/${emptyCaseId}/input-snapshot-requirements`,
    );
    expect(requirements.status).toBe(200);
    expect(requirements.body.status).toBe('INCOMPLETE');
    expect(requirements.body.blockers.map((blocker: { code: string }) => blocker.code)).toContain(
      'CONFIRMED_FACTS_PRESENT',
    );
    const token: string = requirements.body.overrideToken;
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    const blocked = await as('preparer').post(
      `/api/v1/tax-cases/${emptyCaseId}/input-snapshots`,
    );
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('VALIDATION_FAILED');
    expect(
      blocked.body.fieldErrors.map((fieldError: { code: string }) => fieldError.code),
    ).toContain('REQUIRED');

    const stale = await as('preparer')
      .post(`/api/v1/tax-cases/${emptyCaseId}/input-snapshots`)
      .send({ override: { reason: 'Case is intentionally empty for the override test', token: 'a'.repeat(64) } });
    expect(stale.status).toBe(422);
    expect(stale.body.code).toBe('VALIDATION_FAILED');
    expect(
      stale.body.fieldErrors.map((fieldError: { code: string }) => fieldError.code),
    ).toContain('STALE_TOKEN');

    const overridden = await as('preparer')
      .post(`/api/v1/tax-cases/${emptyCaseId}/input-snapshots`)
      .send({
        override: {
          reason: 'Owner accepted an incomplete synthetic snapshot for workflow testing',
          token,
        },
      });
    expect(overridden.status).toBe(201);
    const stored = await as('preparer').get(
      `/api/v1/tax-cases/${emptyCaseId}/input-snapshots/${overridden.body.id}`,
    );
    expect(stored.status).toBe(200);
    expect(stored.body.payload.completeness).toMatchObject({
      status: 'INCOMPLETE',
      override: { used: true, token },
    });
    expect(stored.body.payload.completeness.override.reason).toContain('incomplete synthetic');
  });

  it('versions structured inputs and keeps correction history', async () => {
    const created = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/deductions`)
      .send({ provisionCode: 'SECTION_80C', claimedAmount: '150000.00', evidenceStatus: 'SUPPORTED' });
    expect(created.status).toBe(201);
    expect(created.headers.etag).toBe('"1"');
    const itemId = created.body.id;

    const missingMatch = await as('preparer')
      .patch(`/api/v1/tax-cases/${caseId}/deductions/${itemId}`)
      .send({ claimedAmount: '160000.00' });
    expect(missingMatch.status).toBe(422);

    const stale = await as('preparer')
      .patch(`/api/v1/tax-cases/${caseId}/deductions/${itemId}`)
      .set('if-match', '"9"')
      .send({ claimedAmount: '160000.00' });
    expect(stale.status).toBe(412);

    const updated = await as('preparer')
      .patch(`/api/v1/tax-cases/${caseId}/deductions/${itemId}`)
      .set('if-match', created.headers.etag)
      .send({ claimedAmount: '160000.00' });
    expect(updated.status).toBe(200);
    expect(updated.headers.etag).toBe('"2"');
    expect(updated.body.claimedAmount).toBe('160000.00');

    const staleDelete = await as('preparer')
      .delete(`/api/v1/tax-cases/${caseId}/deductions/${itemId}`)
      .set('if-match', created.headers.etag);
    expect(staleDelete.status).toBe(412);

    const removed = await as('preparer')
      .delete(`/api/v1/tax-cases/${caseId}/deductions/${itemId}`)
      .set('if-match', updated.headers.etag);
    expect(removed.status).toBe(204);

    const revisions = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ action_code: string; actor_user_id: string }>(
        `SELECT action_code, actor_user_id FROM tax_input_revisions
          WHERE tax_case_id = $1 AND entity_type = 'DEDUCTION_CLAIM' AND entity_id = $2
          ORDER BY occurred_at, action_code`,
        [caseId, itemId],
      ),
    );
    expect(revisions.rows.map((row) => row.action_code).sort()).toEqual([
      'CREATE',
      'DELETE',
      'UPDATE',
    ]);
    expect(revisions.rows.every((row) => row.actor_user_id === PREPARER)).toBe(true);
  });

  it('never exposes the document to another firm', async () => {
    const response = await as('outsider').get(`/api/v1/documents/${documentId}`);
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('NOT_FOUND');

    const scan = await as('outsider').post(`/api/v1/documents/${documentId}/scan`);
    expect(scan.status).toBe(404);

    const replay = await as('outsider')
      .post(`/api/v1/jobs/${registrationJobId}/replay`)
      .set('idempotency-key', `cross-firm-replay-${run}`);
    expect(replay.status).toBe(404);

    const history = await as('outsider').get(
      `/api/v1/documents/${documentId}/extracted-facts/${extractionFacts[0]?.id}/history`,
    );
    expect(history.status).toBe(404);

    const resolution = await as('outsider')
      .patch(
        `/api/v1/tax-cases/${caseId}/reconciliations/${reconciliationRunId}/items/${reconciliationItemId}`,
      )
      .set('if-match', '"2"')
      .send({ resolutionCode: 'WAIVED', note: 'Cross-firm resolution attempt' });
    expect(resolution.status).toBe(404);
  });
});

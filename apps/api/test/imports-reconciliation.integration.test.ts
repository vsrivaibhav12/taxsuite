import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import {
  SYNTHETIC_FORM26AS_CSV,
  createProductionExtractionExecutor,
  syntheticAis,
  syntheticPrefill,
} from '@taxsuite/document-ingestion';
import { SignatureContentScanner, createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api imports reconciliation');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const STORAGE_ROOT = path.resolve(process.cwd(), '.dev', `storage-imports-${run}`);
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const session = (userId: string, firmId: string, role: string, mfa = false): ServerSession => ({
  sessionId: `sess-${role}-${userId}`,
  userId,
  firmId,
  roles: [role] as ServerSession['roles'],
  mfaSatisfied: mfa,
  expiresAt: farFuture(),
});
const SESSIONS: Record<string, ServerSession> = {
  preparer: session(PREPARER, FIRM_A, 'TAX_PREPARER'),
  reviewer: session(REVIEWER, FIRM_A, 'REVIEWER', true),
  readonly: session(READ_ONLY, FIRM_A, 'READ_ONLY'),
  outsider: session(OUTSIDER, FIRM_B, 'PARTNER', true),
};
const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

interface Item {
  id: string;
  matchStatus: string;
  amountA: string | null;
  amountB: string | null;
  differenceAmount: string | null;
  explanation: string | null;
  resolutionCode: string | null;
  version: number;
  itemData: {
    category: string;
    subject: string;
    factIds: string[];
    enteredIds: string[];
    correctable: { factId: string; field: string } | null;
    [key: string]: unknown;
  };
}

suite('imports, reconciliation and reviewer decisions against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let runId = '';
  let items: Item[] = [];
  const documents: Record<string, { id: string; sha256: string }> = {};
  const entered: Record<string, { id: string; etag: string }> = {};

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Reviewer A'), ($5,$6,'Read Only A'), ($7,$8,'Outsider')`,
      [
        PREPARER,
        `p-${run}@example.test`,
        REVIEWER,
        `r-${run}@example.test`,
        READ_ONLY,
        `o-${run}@example.test`,
        OUTSIDER,
        `x-${run}@example.test`,
      ],
    );
    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A','Firm A')`,
        [FIRM_A],
      );
      for (const [userId, role] of [
        [PREPARER, 'TAX_PREPARER'],
        [REVIEWER, 'REVIEWER'],
        [READ_ONLY, 'READ_ONLY'],
      ] as Array<[string, string]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM_A, userId, role],
        );
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B','Firm B')`,
        [FIRM_B],
      );
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`,
        [FIRM_B, OUTSIDER],
      );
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
      // The production registry itself, so the adapters are proven registered where they run.
      extractionExecutor: createProductionExtractionExecutor(),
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

  const as = (role: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', role),
    post: (url: string) => request(server).post(url).set('x-test-session', role),
    put: (url: string) => request(server).put(url).set('x-test-session', role),
  });

  async function openCase(name: string): Promise<string> {
    const client = await as('preparer')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: name });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(taxCase.status).toBe(201);
    return taxCase.body.id;
  }

  async function upload(
    target: string,
    documentType: string,
    filename: string,
    mimeType: string,
    body: Buffer,
  ) {
    const sha256 = createHash('sha256').update(body).digest('hex');
    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/documents/upload-intents`)
      .send({ filename, mimeType, sizeBytes: body.length, documentType });
    expect(intent.status).toBe(201);
    const stored = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(body);
    expect(stored.status).toBe(200);
    expect(stored.body.sha256).toBe(sha256);
    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/documents`)
      .set('idempotency-key', `import-${filename}-${run}`)
      .send({
        documentType,
        filename,
        mimeType,
        sizeBytes: body.length,
        uploadToken: intent.body.uploadToken,
        sha256,
      });
    return { documentId: intent.body.documentId as string, sha256, registered };
  }

  const json = (value: unknown) => Buffer.from(JSON.stringify(value));

  async function seedForm16(target: string): Promise<void> {
    await withTenant(pool, FIRM_A, async (client) => {
      for (const [code, value] of [
        ['SALARY_TAXABLE', '1500000.00'],
        ['TDS_DEDUCTED', '100000.00'],
      ] as const) {
        await client.query(
          `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status, confirmed_by, confirmed_at, created_by)
           VALUES ($1,$2,to_jsonb($3::text),'MONEY','CONFIRMED',$4,now(),$4)`,
          [target, code, value, PREPARER],
        );
      }
    });
  }

  async function itemsOf(target: string, id: string): Promise<Item[]> {
    const response = await as('reviewer').get(`/api/v1/tax-cases/${target}/reconciliations/${id}`);
    expect(response.status).toBe(200);
    return response.body.items as Item[];
  }

  const find = (subject: RegExp | string) =>
    items.find((item) =>
      typeof subject === 'string'
        ? item.itemData.subject === subject
        : subject.test(item.itemData.subject),
    ) as Item;

  async function decide(
    item: Item,
    body: Record<string, unknown>,
    options: { role?: string; version?: number } = {},
  ) {
    return as(options.role ?? 'reviewer')
      .post(`/api/v1/tax-cases/${caseId}/reconciliations/${runId}/items/${item.id}/decision`)
      .set('if-match', `"${options.version ?? item.version}"`)
      .send(body);
  }

  async function confirmedFacts(target = caseId) {
    const response = await as('reviewer').get(`/api/v1/tax-cases/${target}/facts?status=CONFIRMED`);
    expect(response.status).toBe(200);
    return response.body.items as Array<{ factCode: string; value: unknown }>;
  }

  it('imports an AIS file, keeping the original, its hash, the format version and record provenance', async () => {
    caseId = await openCase('Synthetic Taxpayer');
    const body = json(syntheticAis());
    const { documentId, sha256, registered } = await upload(
      caseId,
      'AIS',
      'ais-synthetic.json',
      'application/json',
      body,
    );
    documents['ais'] = { id: documentId, sha256 };
    expect(registered.status).toBe(202);
    expect(registered.body.job.status).toBe('SUCCEEDED');
    expect(registered.body.job.result).toMatchObject({ status: 'COMPLETED' });
    expect(registered.body.document.status).toBe('REVIEW_REQUIRED');

    const extraction = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
    expect(extraction.status).toBe(200);
    expect(extraction.body.runs).toHaveLength(1);
    const runRecord = extraction.body.runs[0];
    expect(runRecord).toMatchObject({
      extractorName: 'ais.json',
      extractorVersion: '1.0.0',
      status: 'SUCCEEDED',
    });
    const facts = runRecord.facts as Array<{
      factCode: string;
      extractedValue: Record<string, unknown>;
      reviewState: string;
      sourceLocator: Record<string, unknown>;
    }>;
    expect(facts).toHaveLength(6);
    expect(facts.every((fact) => fact.reviewState === 'PENDING')).toBe(true);
    const source = facts.find((fact) => fact.factCode.startsWith('IMPORT.SOURCE.'));
    expect(source?.extractedValue).toMatchObject({
      contract: 'taxsuite.ais.v1',
      formatVersion: 'v1',
      specStatus: 'TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT',
      sha256,
      recordCount: 5,
      retrievedOn: '2026-07-01',
    });
    const tds = facts.find((fact) => fact.factCode.startsWith('AIS.TDS_ENTRY.'));
    expect(tds?.sourceLocator).toMatchObject({ jsonPointer: '/records/0', recordId: 'AIS-TDS-1' });

    // The original bytes are retained and identical.
    const content = await as('reviewer')
      .get(`/api/v1/documents/${documentId}/content`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(
      createHash('sha256')
        .update(content.body as Buffer)
        .digest('hex'),
    ).toBe(sha256);

    // Proposals only: nothing was confirmed by importing.
    expect((await confirmedFacts()).some((fact) => fact.factCode.startsWith('AIS.'))).toBe(false);
  });

  it('imports Form 26AS and prefill, and refuses formats it cannot read, with visible failures', async () => {
    const csv = await upload(
      caseId,
      'FORM_26AS',
      'form26as-synthetic.csv',
      'text/csv',
      Buffer.from(SYNTHETIC_FORM26AS_CSV),
    );
    documents['26as'] = { id: csv.documentId, sha256: csv.sha256 };
    expect(csv.registered.body.job.result).toMatchObject({ status: 'COMPLETED' });
    const prefill = await upload(
      caseId,
      'TAXPAYER_PREFILL',
      'prefill-synthetic.json',
      'application/json',
      json(syntheticPrefill()),
    );
    documents['prefill'] = { id: prefill.documentId, sha256: prefill.sha256 };
    expect(prefill.registered.body.job.result).toMatchObject({ status: 'COMPLETED' });

    // Form 26AS has no official JSON export: JSON is not read.
    const wrongFormat = await upload(
      caseId,
      'FORM_26AS',
      'form26as-as-json.json',
      'application/json',
      json({ rows: [] }),
    );
    expect(wrongFormat.registered.body.job.status).not.toBe('SUCCEEDED');
    const failedExtraction = await as('reviewer').get(
      `/api/v1/documents/${wrongFormat.documentId}/extraction`,
    );
    expect(JSON.stringify(failedExtraction.body)).not.toContain('FORM26AS.TDS_ENTRY');
    expect(
      (failedExtraction.body.runs as Array<{ facts: unknown[] }>).every(
        (entry) => entry.facts.length === 0,
      ),
    ).toBe(true);

    // A file that declares an unknown contract version produces no facts.
    const wrongVersion = await upload(
      caseId,
      'AIS',
      'ais-v2.json',
      'application/json',
      json(syntheticAis({ contract: 'taxsuite.ais.v2' })),
    );
    expect(wrongVersion.registered.body.job.status).not.toBe('SUCCEEDED');
    const noFacts = await as('reviewer').get(
      `/api/v1/documents/${wrongVersion.documentId}/extraction`,
    );
    expect(
      (noFacts.body.runs as Array<{ facts: unknown[] }>).every((entry) => entry.facts.length === 0),
    ).toBe(true);
  });

  it('enters schedules by hand and confirms Form 16 facts', async () => {
    await seedForm16(caseId);
    const post = async (key: string, url: string, body: Record<string, unknown>) => {
      const response = await as('preparer').post(`/api/v1/tax-cases/${caseId}/${url}`).send(body);
      expect(response.status).toBe(201);
      entered[key] = { id: response.body.id, etag: response.headers.etag as string };
    };
    await post('salary', 'income-items', {
      headCode: 'SALARY',
      sourceName: 'Synthetic Employer Pvt Ltd',
      grossAmount: '1500000.00',
      exemptAmount: '0.00',
      details: { employerName: 'Synthetic Employer Pvt Ltd' },
    });
    await post('savings', 'income-items', {
      headCode: 'OTHER_SOURCES',
      subheadCode: 'BANK_INTEREST',
      sourceName: 'Synthetic Savings Bank',
      grossAmount: '12500.00',
      exemptAmount: '0.00',
      details: { sourceCategory: 'SAVINGS_ACCOUNT_INTEREST' },
    });
    await post('fd', 'income-items', {
      headCode: 'OTHER_SOURCES',
      subheadCode: 'FIXED_DEPOSIT_INTEREST',
      sourceName: 'Synthetic FD Bank',
      grossAmount: '31000.00',
      exemptAmount: '0.00',
      details: { sourceCategory: 'FIXED_DEPOSIT_INTEREST' },
    });
    await post('tds', 'tax-credits', {
      creditType: 'TDS',
      deductorOrBank: 'Synthetic Employer Pvt Ltd',
      amountClaimed: '100000.00',
    });
    await post('stray', 'tax-credits', {
      creditType: 'TDS',
      deductorOrBank: 'Unknown Payer',
      amountClaimed: '777.00',
    });
  });

  it('reconciles imports with entered data, counting overlapping records once and changing nothing entered', async () => {
    const created = await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/reconciliations`)
      .send({ reconciliationType: 'IMPORTS_VS_ENTERED', sourceA: 'ENTERED', sourceB: 'IMPORTS' });
    expect(created.status).toBe(201);
    runId = created.body.id;
    items = created.body.items as Item[];
    expect(created.body.summary).toMatchObject({
      importedFactCount: 12,
      sources: { AIS: true, FORM_26AS: true, TAXPAYER_PREFILL: true },
    });

    // Salary: entered vs Form 16 vs AIS agree.
    for (const subject of [
      'Salary: entered vs Form 16',
      'Salary: entered vs AIS',
      'Salary: Form 16 vs AIS',
    ]) {
      expect(find(subject).matchStatus).toBe('MATCHED');
    }
    // Interest: savings agree, fixed deposit differs by exactly 1,000.00.
    expect(find('Savings account interest: entered vs AIS').matchStatus).toBe('MATCHED');
    expect(find('Fixed deposit interest: entered vs AIS')).toMatchObject({
      matchStatus: 'MISMATCHED',
      amountA: '31000.00',
      amountB: '30000.00',
      differenceAmount: '1000.00',
    });
    // TDS: the salary credit is in AIS and Form 26AS but is one credit, matched to the entered one.
    const salaryTds = find(/^TDS 192 /);
    expect(salaryTds).toMatchObject({
      matchStatus: 'MATCHED',
      amountA: '100000.00',
      amountB: '100000.00',
    });
    expect(salaryTds.itemData.factIds).toHaveLength(2);
    expect(created.body.summary.tds).toMatchObject({
      entriesImported: 3,
      importedSumBeforeOverlap: '203000.00',
      importedSumCountedOnce: '103000.00',
      overlapRemoved: '100000.00',
    });
    expect(find('TDS total: entered vs Form 16').matchStatus).toBe('MISMATCHED'); // 100,777.00 vs 100,000.00
    expect(find('Salary TDS: Form 16 vs imported (each credit once)').matchStatus).toBe('MATCHED');
    // An imported credit nobody entered, and an entered credit nobody reports.
    expect(find(/^TDS 194A /).matchStatus).toBe('MISSING_A');
    expect(items.find((item) => item.matchStatus === 'MISSING_B')?.itemData.enteredIds).toEqual([
      entered['stray']?.id,
    ]);
    // Prefill vs client and case.
    expect(find('Name: prefill vs client and case').matchStatus).toBe('MATCHED');
    expect(find('Assessment year: prefill vs client and case').matchStatus).toBe('MATCHED');
    expect(find('Residential status: prefill vs client and case').matchStatus).toBe('MISSING_A');

    // Nothing entered was touched: same versions, same values.
    for (const [key, url] of [
      ['salary', 'income-items'],
      ['fd', 'income-items'],
      ['tds', 'tax-credits'],
    ] as const) {
      const after = await as('preparer').get(
        `/api/v1/tax-cases/${caseId}/${url}/${entered[key]?.id}`,
      );
      expect(after.headers.etag).toBe(entered[key]?.etag);
    }
    // And importing or reconciling confirmed no fact.
    expect(
      (await confirmedFacts()).filter((fact) => /^(AIS|FORM26AS|PREFILL)\./.test(fact.factCode)),
    ).toEqual([]);
  });

  it('lets a reviewer accept a difference: the imported proposal becomes a confirmed fact, the entry stays as entered', async () => {
    const fd = find('Fixed deposit interest: entered vs AIS');
    // The reviewer cannot decide on a stale version.
    const stale = await decide(
      fd,
      { decision: 'ACCEPT', note: 'Bank certificate seen' },
      { version: fd.version + 5 },
    );
    expect(stale.status).toBe(412);
    const noNote = await decide(fd, { decision: 'ACCEPT', note: 'ok' });
    expect(noNote.status).toBe(422);

    const accepted = await decide(fd, {
      decision: 'ACCEPT',
      note: 'FD interest certificate checked by reviewer',
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      resolutionCode: 'ACCEPTED',
      version: fd.version + 1,
      reviewedBy: REVIEWER,
    });
    expect(accepted.headers.etag).toBe(`"${fd.version + 1}"`);

    const confirmed = await confirmedFacts();
    const fact = confirmed.find((entry) => entry.factCode.startsWith('AIS.FD_INTEREST_ENTRY.'));
    expect(fact?.value).toMatchObject({
      source: 'AIS',
      recordType: 'FD_INTEREST',
      reportedAmount: '30000.00',
    });
    // The manually entered fixed-deposit item is exactly as it was.
    const entry = await as('preparer').get(
      `/api/v1/tax-cases/${caseId}/income-items/${entered['fd']?.id}`,
    );
    expect(entry.body.grossAmount).toBe('31000.00');
    expect(entry.headers.etag).toBe(entered['fd']?.etag);

    // A decided item cannot be decided again; a matched item needs no decision.
    expect(
      (
        await decide(
          { ...fd, version: fd.version + 1 },
          { decision: 'REJECT', note: 'Changed my mind' },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await decide(find('Salary: entered vs AIS'), {
          decision: 'ACCEPT',
          note: 'Looks fine to me',
        })
      ).status,
    ).toBe(409);
  });

  it('lets a reviewer correct a single imported amount, reject a record, and escalate for later', async () => {
    // CORRECT: one Form 26AS-only record whose amount the reviewer fixes before confirming it.
    const only26as = find(/^TDS 194A /);
    expect(only26as.itemData.correctable).toMatchObject({ field: 'taxDeducted' });
    expect(
      (await decide(only26as, { decision: 'CORRECT', note: 'Amount differs on certificate' }))
        .status,
    ).toBe(422);
    expect(
      (
        await decide(only26as, {
          decision: 'CORRECT',
          note: 'Amount differs on certificate',
          correctedValue: '3,000',
        })
      ).status,
    ).toBe(422);
    const corrected = await decide(only26as, {
      decision: 'CORRECT',
      note: 'Certificate shows 3500.00 deducted',
      correctedValue: '3500.00',
    });
    expect(corrected.status).toBe(200);
    expect(corrected.body.resolutionCode).toBe('CORRECTED');
    const confirmed = await confirmedFacts();
    expect(
      confirmed.find((entry) => entry.factCode.startsWith('FORM26AS.TDS_ENTRY.'))?.value,
    ).toMatchObject({
      taxDeducted: '3500.00',
      partyTan: 'SYNB12345B',
    });

    // REJECT: the entered credit nobody reports is resolved without confirming anything.
    const stray = items.find((item) => item.matchStatus === 'MISSING_B') as Item;
    const rejected = await decide(stray, {
      decision: 'REJECT',
      note: 'Credit not on any statement; to be removed',
    });
    expect(rejected.body.resolutionCode).toBe('REJECTED');
    const strayAfter = await as('preparer').get(
      `/api/v1/tax-cases/${caseId}/tax-credits/${entered['stray']?.id}`,
    );
    expect(strayAfter.headers.etag).toBe(entered['stray']?.etag);

    // ESCALATE leaves the imported proposal untouched and can be decided later.
    const status = find('Residential status: prefill vs client and case');
    const escalated = await decide(status, {
      decision: 'ESCALATE',
      note: 'Ask the taxpayer for residency evidence',
    });
    expect(escalated.body.resolutionCode).toBe('ESCALATED');
    const extraction = await as('reviewer').get(
      `/api/v1/documents/${documents['prefill']?.id}/extraction`,
    );
    const residency = (
      extraction.body.runs[0].facts as Array<{ factCode: string; reviewState: string }>
    ).find((fact) => fact.factCode === 'PREFILL.RESIDENTIAL_STATUS');
    expect(residency?.reviewState).toBe('PENDING');
    const later = await decide(
      { ...status, version: escalated.body.version },
      { decision: 'ACCEPT', note: 'Residency evidence received' },
    );
    expect(later.status).toBe(200);
    expect(later.body.resolutionCode).toBe('ACCEPTED');
    expect(
      (await confirmedFacts()).some((fact) => fact.factCode === 'PREFILL.RESIDENTIAL_STATUS'),
    ).toBe(true);
  });

  it('enforces permissions and firm isolation, and keeps the run readable with each decision recorded', async () => {
    const open = find('Name: prefill vs client and case');
    expect(
      (
        await decide(
          open,
          { decision: 'ESCALATE', note: 'Read-only cannot decide' },
          { role: 'readonly' },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await decide(
          open,
          { decision: 'ESCALATE', note: 'Another firm cannot decide' },
          { role: 'outsider' },
        )
      ).status,
    ).toBe(404);
    expect(
      (await as('outsider').get(`/api/v1/tax-cases/${caseId}/reconciliations/${runId}`)).status,
    ).toBe(404);
    const anonymous = await request(server).post(
      `/api/v1/tax-cases/${caseId}/reconciliations/${runId}/items/${open.id}/decision`,
    );
    expect(anonymous.status).toBe(401);
    expect(
      (
        await as('readonly').post(`/api/v1/tax-cases/${caseId}/reconciliations`).send({
          reconciliationType: 'IMPORTS_VS_ENTERED',
          sourceA: 'ENTERED',
          sourceB: 'IMPORTS',
        })
      ).status,
    ).toBe(403);

    const after = await itemsOf(caseId, runId);
    expect(
      after
        .filter((item) => item.resolutionCode !== null)
        .map((item) => item.resolutionCode)
        .sort(),
    ).toEqual(['ACCEPTED', 'ACCEPTED', 'CORRECTED', 'REJECTED']);
    const audit = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM tax_input_revisions
          WHERE tax_case_id = $1 AND entity_type IN ('RECONCILIATION_RUN','RECONCILIATION_ITEM')`,
        [caseId],
      ),
    );
    expect(Number(audit.rows[0]?.n)).toBeGreaterThanOrEqual(6);
  });

  it('flags identical entries within one source as a possible duplicate and counts them once', async () => {
    const target = await openCase('Duplicate Import Client');
    const body = syntheticAis();
    const records = body['records'] as Array<Record<string, unknown>>;
    records.push({ ...records[0], recordId: 'AIS-TDS-1-REPEAT' });
    const uploaded = await upload(
      target,
      'AIS',
      'ais-duplicate.json',
      'application/json',
      json(body),
    );
    expect(uploaded.registered.body.job.result).toMatchObject({ status: 'COMPLETED' });
    const created = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/reconciliations`)
      .send({ reconciliationType: 'IMPORTS_VS_ENTERED', sourceA: 'ENTERED', sourceB: 'IMPORTS' });
    expect(created.status).toBe(201);
    const found = created.body.items as Item[];
    const duplicate = found.find((item) => item.matchStatus === 'POSSIBLE_DUPLICATE');
    expect(duplicate?.itemData['countedOnce']).toBe(true);
    expect(duplicate?.itemData.factIds).toHaveLength(2);
    expect(created.body.summary.tds).toMatchObject({
      importedSumBeforeOverlap: '200000.00',
      importedSumCountedOnce: '100000.00',
    });
    // CORRECT is refused where two records stand behind the item.
    const refused = await as('reviewer')
      .post(
        `/api/v1/tax-cases/${target}/reconciliations/${created.body.id}/items/${duplicate?.id}/decision`,
      )
      .set('if-match', `"${duplicate?.version}"`)
      .send({ decision: 'CORRECT', note: 'Trying to correct a pair', correctedValue: '1.00' });
    expect(refused.status).toBe(422);
    // Confirming the pair confirms one fact, because identical records share a fact code.
    const accepted = await as('reviewer')
      .post(
        `/api/v1/tax-cases/${target}/reconciliations/${created.body.id}/items/${duplicate?.id}/decision`,
      )
      .set('if-match', `"${duplicate?.version}"`)
      .send({ decision: 'ACCEPT', note: 'Same entry listed twice; keep one' });
    expect(accepted.status).toBe(200);
    const confirmed = (await confirmedFacts(target)).filter((fact) =>
      fact.factCode.startsWith('AIS.TDS_ENTRY.'),
    );
    expect(confirmed).toHaveLength(1);
    const review = await as('reviewer').get(`/api/v1/documents/${uploaded.documentId}/extraction`);
    const states = (review.body.runs[0].facts as Array<{ factCode: string; reviewState: string }>)
      .filter((fact) => fact.factCode.startsWith('AIS.TDS_ENTRY.'))
      .map((fact) => fact.reviewState)
      .sort();
    expect(states).toEqual(['ACCEPTED', 'REJECTED']);
  });

  describe('case association guard (advisory)', () => {
    const CLIENT_PAN = 'KLMNP4321Q'; // synthetic
    const OTHER_PAN = 'WXYZA9876B'; // synthetic
    let guarded = '';

    async function openPanCase(name: string, pan: string | null): Promise<string> {
      const client = await as('preparer')
        .post('/api/v1/clients')
        .send({ clientKind: 'INDIVIDUAL', displayName: name, ...(pan ? { pan } : {}) });
      expect(client.status).toBe(201);
      const taxCase = await as('preparer').post('/api/v1/tax-cases').send({
        clientId: client.body.id,
        periodCode: PERIOD_CODE,
        purpose: 'ORIGINAL',
        assignedPreparerId: PREPARER,
        assignedReviewerId: REVIEWER,
      });
      expect(taxCase.status).toBe(201);
      return taxCase.body.id;
    }

    const withIdentity = (pan: string | null, year: string) => {
      const ais = syntheticAis();
      ais['source'] = {
        ...(ais['source'] as Record<string, unknown>),
        assessmentYear: year,
        ...(pan ? { taxpayerPan: pan } : {}),
      };
      return ais;
    };

    async function extractionOf(documentId: string) {
      const response = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
      expect(response.status).toBe(200);
      return response.body as {
        runs: Array<{
          status: string;
          errorCode: string | null;
          errorMessage: string | null;
          facts: Array<{ factCode: string; extractedValue: unknown; reviewState: string }>;
        }>;
      };
    }

    it('accepts a file whose PAN and assessment year belong to the case, and stores neither PAN', async () => {
      guarded = await openPanCase('Guarded Client', CLIENT_PAN);
      const outcome = await upload(
        guarded,
        'AIS',
        'ais-own-identity.json',
        'application/json',
        json(withIdentity(CLIENT_PAN, '2026-27')),
      );
      expect(outcome.registered.body.job.status).toBe('SUCCEEDED');
      const bundle = await extractionOf(outcome.documentId);
      expect(bundle.runs[0]?.facts.length).toBeGreaterThan(1);
      expect(JSON.stringify(bundle)).not.toContain(CLIENT_PAN);
    });

    it('rejects a structured file carrying another client PAN, masking it everywhere', async () => {
      const outcome = await upload(
        guarded,
        'AIS',
        'ais-other-client.json',
        'application/json',
        json(withIdentity(OTHER_PAN, '2026-27')),
      );
      expect(outcome.registered.body.job.status).not.toBe('SUCCEEDED');
      const bundle = await extractionOf(outcome.documentId);
      const failedRun = bundle.runs[0];
      expect(failedRun?.errorCode).toBe('IMPORT_IDENTITY_MISMATCH');
      expect(failedRun?.errorMessage).toContain('XXXXXX876B');
      expect(failedRun?.facts ?? []).toHaveLength(0);
      const everything = JSON.stringify([outcome.registered.body, bundle]);
      expect(everything).not.toContain(OTHER_PAN);
      expect(everything).not.toContain(CLIENT_PAN);
      const anywhere = await withTenant(pool, FIRM_A, async (client) =>
        client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM audit_events
            WHERE firm_id = $1 AND (coalesce(before_json::text,'') || coalesce(after_json::text,'')) ~ $2`,
          [FIRM_A, `${OTHER_PAN}|${CLIENT_PAN}`],
        ),
      );
      expect(anywhere.rows[0]?.n).toBe('0');
      expect(await confirmedFacts(guarded)).toHaveLength(0);
    });

    it('rejects structured files for the wrong assessment year (AIS, prefill, Form 26AS)', async () => {
      const ais = await upload(
        guarded,
        'AIS',
        'ais-prior-year.json',
        'application/json',
        json(withIdentity(null, '2025-26')),
      );
      const prefill = await upload(
        guarded,
        'TAXPAYER_PREFILL',
        'prefill-prior-year.json',
        'application/json',
        json(
          syntheticPrefill({
            profile: {
              name: 'Synthetic Taxpayer',
              residentialStatus: 'RESIDENT',
              assessmentYear: '2025-26',
            },
          }),
        ),
      );
      const csv = await upload(
        guarded,
        'FORM_26AS',
        'form26as-prior-year.csv',
        'text/csv',
        Buffer.from(SYNTHETIC_FORM26AS_CSV.replace('#assessmentYear=2026-27', '#assessmentYear=2025-26')),
      );
      for (const attempt of [ais, prefill, csv]) {
        expect(attempt.registered.body.job.status).not.toBe('SUCCEEDED');
        const bundle = await extractionOf(attempt.documentId);
        expect(bundle.runs[0]?.errorCode).toBe('IMPORT_IDENTITY_MISMATCH');
        expect(bundle.runs[0]?.errorMessage).toContain('2025-26');
        expect(bundle.runs[0]?.errorMessage).toContain('2026-27');
        expect(bundle.runs[0]?.facts ?? []).toHaveLength(0);
      }
    });

    it('rejects a Form 26AS carrying another PAN', async () => {
      const csv = await upload(
        guarded,
        'FORM_26AS',
        'form26as-other-client.csv',
        'text/csv',
        Buffer.from(SYNTHETIC_FORM26AS_CSV.replace('#origin=', `#taxpayerPan=${OTHER_PAN}\n#origin=`)),
      );
      expect(csv.registered.body.job.status).not.toBe('SUCCEEDED');
      const bundle = await extractionOf(csv.documentId);
      expect(bundle.runs[0]?.errorCode).toBe('IMPORT_IDENTITY_MISMATCH');
      expect(JSON.stringify(bundle)).not.toContain(OTHER_PAN);
    });

    it('imports with a flagged proposal, not a block, when the client has no PAN on record', async () => {
      const target = await openPanCase('No PAN Client', null);
      const outcome = await upload(
        target,
        'AIS',
        'ais-client-without-pan.json',
        'application/json',
        json(withIdentity(OTHER_PAN, '2026-27')),
      );
      expect(outcome.registered.body.job.status).toBe('SUCCEEDED');
      const bundle = await extractionOf(outcome.documentId);
      const flag = bundle.runs[0]?.facts.find((fact) => fact.factCode.startsWith('IDENTITY.MISMATCH_FLAG.'));
      expect(flag?.reviewState).toBe('PENDING');
      expect(JSON.stringify(bundle)).not.toContain(OTHER_PAN);
      expect(await confirmedFacts(target)).toHaveLength(0);

      // A flag is not tax data: reconciliation ignores it, and the preparer can dismiss it.
      const baseline = await as('preparer')
        .post(`/api/v1/tax-cases/${target}/reconciliations`)
        .send({ reconciliationType: 'IMPORTS_VS_ENTERED', sourceA: 'ENTERED', sourceB: 'IMPORTS' });
      expect(baseline.status).toBe(201);
      expect(baseline.body.summary.importedFactCount).toBe(
        (bundle.runs[0]?.facts.length ?? 0) - 2, // the source fact and the flag are not records
      );
      const flagId = (flag as unknown as { id: string }).id;
      const dismissed = await as('preparer')
        .post(`/api/v1/documents/${outcome.documentId}/extracted-facts/${flagId}/review`)
        .send({ decision: 'REJECT', note: 'Checked: the file is right for this client' });
      expect(dismissed.status).toBe(201);
    });
  });
});

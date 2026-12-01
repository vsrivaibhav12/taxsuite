import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createProductionExtractionExecutor, syntheticAis } from '@taxsuite/document-ingestion';
import { SignatureContentScanner, createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api recon matrix clusters 37ba');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const STORAGE_ROOT = path.resolve(process.cwd(), '.dev', `storage-recon3-${run}`);
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;
const NEXT_PERIOD_CODE = `FY2026-27-${run}`;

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
  amountB: string | null;
  resolutionCode: string | null;
  version: number;
  itemData: { category: string; factIds: string[]; [key: string]: unknown };
}

suite('reconciliation matrix, AIS duplicate clusters and the rule 37BA ledger (PostgreSQL)', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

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
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE),
              ('ACT_1961','FINANCIAL_YEAR',$2, DATE '2026-04-01', DATE '2027-03-31', 'AY 2027-28', TRUE)`,
      [PERIOD_CODE, NEXT_PERIOD_CODE],
    );
    process.env.STORAGE_ROOT = STORAGE_ROOT;
    delete process.env.QUEUE_DRIVER;
    app = await createApp({
      pool,
      sessionResolver: resolver,
      contentScanner: new SignatureContentScanner(),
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
    patch: (url: string) => request(server).patch(url).set('x-test-session', role),
  });

  async function openCase(
    name: string,
    existingClient?: string,
    periodCode = PERIOD_CODE,
  ): Promise<{ caseId: string; clientId: string }> {
    let clientId = existingClient ?? '';
    if (!clientId) {
      const client = await as('preparer')
        .post('/api/v1/clients')
        .send({ clientKind: 'INDIVIDUAL', displayName: name });
      expect(client.status).toBe(201);
      clientId = client.body.id as string;
    }
    const taxCase = await as('preparer').post('/api/v1/tax-cases').send({
      clientId,
      periodCode,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(taxCase.status).toBe(201);
    return { caseId: taxCase.body.id as string, clientId };
  }

  async function uploadAis(target: string, filename: string, content: unknown) {
    const body = Buffer.from(JSON.stringify(content));
    const sha256 = createHash('sha256').update(body).digest('hex');
    const intent = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/documents/upload-intents`)
      .send({
        filename,
        mimeType: 'application/json',
        sizeBytes: body.length,
        documentType: 'AIS',
      });
    expect(intent.status).toBe(201);
    const stored = await as('preparer')
      .put(`/api/v1/document-uploads/${intent.body.uploadToken}`)
      .set('content-type', 'application/octet-stream')
      .send(body);
    expect(stored.status).toBe(200);
    const registered = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/documents`)
      .set('idempotency-key', `recon3-${filename}-${run}`)
      .send({
        documentType: 'AIS',
        filename,
        mimeType: 'application/json',
        sizeBytes: body.length,
        uploadToken: intent.body.uploadToken,
        sha256,
      });
    expect(registered.status).toBe(202);
    expect(registered.body.job.result).toMatchObject({ status: 'COMPLETED' });
    return intent.body.documentId as string;
  }

  async function reconcile(target: string) {
    const created = await as('preparer')
      .post(`/api/v1/tax-cases/${target}/reconciliations`)
      .send({ reconciliationType: 'IMPORTS_VS_ENTERED', sourceA: 'ENTERED', sourceB: 'IMPORTS' });
    expect(created.status).toBe(201);
    return created.body as {
      id: string;
      summary: { matrix: { rows: Array<{ category: string; cells: Record<string, string | null> }> } };
      items: Item[];
    };
  }

  const bank = { name: 'Synthetic Bank Ltd', tan: 'SYNB12345A' };
  const duplicateRecords = [
    { recordType: 'FD_INTEREST', recordId: 'SFT-1', payer: bank, reportedAmount: '10000.00' },
    {
      recordType: 'TDS',
      recordId: 'TDS-194A-1',
      deductor: bank,
      section: '194A',
      amountPaid: '10000.00',
      taxDeducted: '1000.00',
      transactionDate: '2026-03-31',
    },
  ];

  it('stores a four-way matrix on the run summary', async () => {
    const { caseId } = await openCase('Matrix Taxpayer');
    await uploadAis(caseId, 'ais-matrix.json', syntheticAis());
    const created = await reconcile(caseId);
    const rows = created.summary.matrix.rows;
    expect(rows.map((row) => row.category)).toEqual([
      'SALARY',
      'SAVINGS_INTEREST',
      'FD_INTEREST',
      'TDS',
    ]);
    expect(rows.find((row) => row.category === 'SALARY')?.cells).toMatchObject({
      AIS: '1500000.00',
      ENTERED: null,
    });
    expect(rows.find((row) => row.category === 'TDS')?.cells['AIS']).toBe('100000.00');
  });

  it('clusters a 194A line with its SFT line; merge keeps the TDS fact, feedback is record-only', async () => {
    const { caseId } = await openCase('Cluster Taxpayer');
    const base = syntheticAis() as Record<string, unknown>;
    const documentId = await uploadAis(caseId, 'ais-cluster.json', {
      ...base,
      records: duplicateRecords,
    });
    const created = await reconcile(caseId);
    const cluster = created.items.find((item) => item.itemData['cluster'] !== undefined) as Item;
    expect(cluster).toMatchObject({ matchStatus: 'POSSIBLE_DUPLICATE', amountB: '10000.00' });
    expect(cluster.itemData.category).toBe('FD_INTEREST');
    expect(cluster.itemData.factIds).toHaveLength(1);

    const decisionUrl = `/api/v1/tax-cases/${caseId}/reconciliations/${created.id}/items/${cluster.id}/decision`;
    const marked = await request(server)
      .post(decisionUrl)
      .set('x-test-session', 'reviewer')
      .set('if-match', `"${cluster.version}"`)
      .send({ decision: 'MARK_AIS_FEEDBACK', note: 'Bank reported twice' });
    expect(marked.status).toBe(200);
    expect(marked.body.resolutionCode).toBe('ESCALATED');
    expect(marked.body.resolutionNote).toBe('[AIS_FEEDBACK] Bank reported twice');
    // Record only: nothing was confirmed and nothing was sent anywhere.
    const confirmed = await as('reviewer').get(`/api/v1/tax-cases/${caseId}/facts?status=CONFIRMED`);
    expect(
      (confirmed.body.items as Array<{ factCode: string }>).some((f) =>
        f.factCode.startsWith('AIS.'),
      ),
    ).toBe(false);

    const merged = await request(server)
      .post(decisionUrl)
      .set('x-test-session', 'reviewer')
      .set('if-match', `"${marked.body.version}"`)
      .send({ decision: 'ACCEPT', note: 'Merge duplicate, count once' });
    expect(merged.status).toBe(200);
    expect(merged.body.resolutionCode).toBe('ACCEPTED');

    // The 194A TDS fact is untouched by the merge, so its credit survives.
    const extraction = await as('reviewer').get(`/api/v1/documents/${documentId}/extraction`);
    const states = Object.fromEntries(
      (extraction.body.runs[0].facts as Array<{ factCode: string; reviewState: string }>).map(
        (fact) => [fact.factCode.split('.').slice(0, 2).join('.'), fact.reviewState],
      ),
    );
    expect(states['AIS.FD_INTEREST_ENTRY']).toBe('ACCEPTED');
    expect(states['AIS.TDS_ENTRY']).toBe('PENDING');
  });

  it('records a rule 37BA cross-year entry and surfaces it in the next year case', async () => {
    const first = await openCase('Ledger Taxpayer');
    const second = await openCase('', first.clientId, NEXT_PERIOD_CODE);
    const body = {
      claimablePeriodCode: NEXT_PERIOD_CODE,
      deductorTan: 'SYNB12345A',
      deductorName: 'Synthetic Bank Ltd',
      sectionCode: '194A',
      amountDeducted: '1000.5',
      reason: 'Income offered in the next year',
    };
    const url = `/api/v1/tax-cases/${first.caseId}/tds-cross-year`;
    expect((await as('readonly').post(url).send(body)).status).toBe(403);
    expect(
      (await as('preparer').post(url).send({ ...body, claimablePeriodCode: PERIOD_CODE })).status,
    ).toBe(422);
    const created = await as('preparer').post(url).send(body);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: 'OPEN',
      amountDeducted: '1000.50',
      deductedPeriodCode: PERIOD_CODE,
      version: 1,
    });

    const next = await as('preparer').get(`/api/v1/tax-cases/${second.caseId}/tds-cross-year`);
    expect(next.status).toBe(200);
    expect(next.body.incoming.map((entry: { id: string }) => entry.id)).toEqual([created.body.id]);
    // Surfacing creates no tax credit.
    const credits = await as('preparer').get(`/api/v1/tax-cases/${second.caseId}/tax-credits`);
    expect(credits.status).toBe(200);
    expect(JSON.stringify(credits.body)).not.toContain(created.body.id);

    // A different firm cannot see it.
    expect((await as('outsider').get(url)).status).toBe(404);

    // Claiming is allowed only in the claimable year's case.
    const wrongCase = await as('preparer')
      .patch(`${url}/${created.body.id}`)
      .set('if-match', '"1"')
      .send({ status: 'CLAIMED' });
    expect(wrongCase.status).toBe(409);
    const claimUrl = `/api/v1/tax-cases/${second.caseId}/tds-cross-year/${created.body.id}`;
    const claimed = await as('preparer')
      .patch(claimUrl)
      .set('if-match', '"1"')
      .send({ status: 'CLAIMED' });
    expect(claimed.status).toBe(200);
    expect(claimed.body).toMatchObject({ status: 'CLAIMED', claimedCaseId: second.caseId });
    const again = await as('preparer')
      .patch(claimUrl)
      .set('if-match', '"2"')
      .send({ status: 'WITHDRAWN' });
    expect(again.status).toBe(409);
  });
});

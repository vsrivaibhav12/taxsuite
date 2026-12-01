import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api firm partners');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-FP-${run}`;
const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': {
    sessionId: `sess-fp-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'partner-b': {
    sessionId: `sess-fpb-${run}`,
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

suite('firm partners and proposals against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let firmClientId = '';
  let firmCaseId = '';
  let asha = { clientId: '', caseId: '' };
  let ravi = { clientId: '', caseId: '' };

  const as = (key: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', key),
    post: (url: string) => request(server).post(url).set('x-test-session', key),
    put: (url: string) => request(server).put(url).set('x-test-session', key),
  });

  async function openCase(kind: 'FIRM' | 'INDIVIDUAL', label: string) {
    const client = await as('preparer-a').post('/api/v1/clients').send({ clientKind: kind, displayName: label });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
    });
    expect(taxCase.status).toBe(201);
    return { clientId: client.body.id as string, caseId: taxCase.body.id as string };
  }

  const figures = {
    netProfitPerBooks: '600000.00',
    bookDepreciation: '100000.00',
    taxDepreciation: '100000.00',
    otherAdditions: '0.00',
    otherDeductions: '0.00',
  };

  const partnerRows = () => [
    {
      key: 'asha',
      partnerClientId: asha.clientId,
      partnerName: 'Asha Sharma',
      profitSharePercent: '50',
      isWorkingPartner: true,
      deedAuthorisesRemuneration: true,
      deedAuthorisesInterest: true,
      remunerationPaid: '250000.00',
      interestPaid: '40000.00',
      interestRatePercent: '12',
    },
    {
      key: 'ravi',
      partnerClientId: ravi.clientId,
      partnerName: 'Ravi Rao',
      profitSharePercent: '50',
      isWorkingPartner: true,
      deedAuthorisesRemuneration: true,
      deedAuthorisesInterest: true,
      remunerationPaid: '150000.00',
      interestPaid: '20000.00',
      interestRatePercent: '12',
    },
  ];

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-firm-partners-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name) VALUES ($1,$2,'Preparer FP'),($3,$4,'Partner B FP')`,
      [PREPARER, `preparer-fp-${run}@example.test`, OUTSIDER, `outsider-fp-${run}@example.test`],
    );
    await withTenant(pool, FIRM_A, async (c) => {
      await c.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A FP','Firm A FP')`, [FIRM_A]);
      await c.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code, is_active) VALUES ($1,$2,'TAX_PREPARER',true)`,
        [FIRM_A, PREPARER],
      );
    });
    await withTenant(pool, FIRM_B, async (c) => {
      await c.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B FP','Firm B FP')`, [FIRM_B]);
      await c.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code, is_active) VALUES ($1,$2,'PARTNER',true)`,
        [FIRM_B, OUTSIDER],
      );
    });
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );
    app = await createApp({
      pool,
      sessionResolver: resolver,
      fieldProtector: createFieldProtector({ encryptionKey: randomBytes(32), fingerprintKey: randomBytes(32) }),
    });
    await app.init();
    server = app.getHttpServer();
    const firm = await openCase('FIRM', 'Sharma and Rao');
    firmClientId = firm.clientId;
    firmCaseId = firm.caseId;
    asha = await openCase('INDIVIDUAL', 'Asha Sharma');
    ravi = await openCase('INDIVIDUAL', 'Ravi Rao');
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('refuses partners on an individual client and distribution on an individual case', async () => {
    expect((await as('preparer-a').get(`/api/v1/clients/${asha.clientId}/firm-partners`)).status).toBe(409);
    const res = await as('preparer-a').post(`/api/v1/tax-cases/${asha.caseId}/firm-distribution`).send(figures);
    expect(res.status).toBe(409);
  });

  it('blocks the distribution while the deed facts are unconfirmed, and stores nothing', async () => {
    const rows = partnerRows().map((r) => ({ ...r, deedAuthorisesRemuneration: null }));
    const put = await as('preparer-a')
      .put(`/api/v1/clients/${firmClientId}/firm-partners`)
      .send({ partners: rows, links: [] });
    expect(put.status).toBe(200);
    const res = await as('preparer-a').post(`/api/v1/tax-cases/${firmCaseId}/firm-distribution`).send(figures);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('BLOCKED');
    expect(res.body.proposals).toEqual([]);
  });

  it('proposes allowed remuneration, interest and exempt shares as pending, idempotently', async () => {
    const put = await as('preparer-a')
      .put(`/api/v1/clients/${firmClientId}/firm-partners`)
      .send({
        partners: partnerRows(),
        links: [{ partnerKey: 'asha', relation: 'SPOUSE', linkedPartnerKey: 'ravi' }],
      });
    expect(put.status).toBe(200);
    expect(put.body.partners).toHaveLength(2);
    const first = await as('preparer-a').post(`/api/v1/tax-cases/${firmCaseId}/firm-distribution`).send(figures);
    expect(first.body.status).toBe('PROPOSED');
    expect(first.body.computation.businessIncome).toBe('600000.00');
    const byKind = (name: string, kind: string) =>
      first.body.proposals.find((p: { partnerName: string; kind: string }) => p.partnerName === name && p.kind === kind);
    expect(byKind('Asha Sharma', 'REMUNERATION_AND_INTEREST').amount).toBe('290000.00');
    expect(byKind('Ravi Rao', 'REMUNERATION_AND_INTEREST').amount).toBe('170000.00');
    expect(byKind('Asha Sharma', 'EXEMPT_SHARE').amount).toBe('300000.00');
    expect(first.body.proposals.every((p: { status: string }) => p.status === 'PENDING')).toBe(true);
    // Nothing reached the partner cases.
    expect((await as('preparer-a').get(`/api/v1/tax-cases/${asha.caseId}/income-items`)).body.items).toHaveLength(0);
    // Same figures again: the same four proposals, no duplicates.
    const again = await as('preparer-a').post(`/api/v1/tax-cases/${firmCaseId}/firm-distribution`).send(figures);
    expect(again.body.proposals.map((p: { id: string }) => p.id).sort()).toEqual(
      first.body.proposals.map((p: { id: string }) => p.id).sort(),
    );
    const listed = await as('preparer-a').get(`/api/v1/tax-cases/${firmCaseId}/firm-proposals`);
    expect(listed.body).toHaveLength(4);
  });

  it('masks the partner PAN and keeps the proposals out of reach of another firm', async () => {
    const mine = await as('preparer-a').get(`/api/v1/tax-cases/${asha.caseId}/partner-proposals?status=PENDING`);
    expect(mine.status).toBe(200);
    expect(mine.body).toHaveLength(2);
    expect(Object.keys(mine.body[0])).not.toContain('pan');
    const other = await as('partner-b').get(`/api/v1/tax-cases/${firmCaseId}/firm-proposals`);
    expect(other.status).toBe(404);
  });

  it('writes to a partner case only when a preparer accepts, and only once', async () => {
    const pending = (await as('preparer-a').get(`/api/v1/tax-cases/${asha.caseId}/partner-proposals?status=PENDING`)).body;
    const share = pending.find((p: { kind: string }) => p.kind === 'EXEMPT_SHARE');
    const pay = pending.find((p: { kind: string }) => p.kind === 'REMUNERATION_AND_INTEREST');
    const decide = (id: string, version: number, body: object) =>
      request(server)
        .post(`/api/v1/firm-proposals/${id}/decision`)
        .set('x-test-session', 'preparer-a')
        .set('If-Match', `"${version}"`)
        .send(body);

    // Remuneration needs the nature-of-business code.
    expect((await decide(pay.id, pay.version, { decision: 'ACCEPT' })).status).toBe(422);
    const accepted = await decide(share.id, share.version, { decision: 'ACCEPT' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('ACCEPTED');
    expect(accepted.body.acceptedIncomeItemIds).toHaveLength(1);
    const items = (await as('preparer-a').get(`/api/v1/tax-cases/${asha.caseId}/income-items`)).body.items;
    expect(items).toHaveLength(1);
    expect(items[0].headCode).toBe('EXEMPT');
    expect(items[0].exemptAmount).toBe('300000.00');
    expect(items[0].sourceReference).toContain(share.id);
    // A second decision on the same proposal is refused.
    expect((await decide(share.id, share.version + 1, { decision: 'REJECT' })).status).toBe(409);

    const paid = await decide(pay.id, pay.version, { decision: 'ACCEPT', natureOfBusiness: '14001' });
    expect(paid.status).toBe(200);
    const items2 = (await as('preparer-a').get(`/api/v1/tax-cases/${asha.caseId}/income-items`)).body.items;
    expect(items2).toHaveLength(2);

    // Rejecting a proposal for the other partner writes nothing.
    const raviPending = (await as('preparer-a').get(`/api/v1/tax-cases/${ravi.caseId}/partner-proposals?status=PENDING`)).body;
    const rejected = await decide(raviPending[0].id, raviPending[0].version, { decision: 'REJECT', note: 'not now' });
    expect(rejected.body.status).toBe('REJECTED');
    expect((await as('preparer-a').get(`/api/v1/tax-cases/${ravi.caseId}/income-items`)).body.items).toHaveLength(0);
  });

  it('supersedes pending proposals when the firm figures change', async () => {
    const res = await as('preparer-a')
      .post(`/api/v1/tax-cases/${firmCaseId}/firm-distribution`)
      .send({ ...figures, netProfitPerBooks: '700000.00' });
    expect(res.body.status).toBe('PROPOSED');
    const all = (await as('preparer-a').get(`/api/v1/tax-cases/${firmCaseId}/firm-proposals`)).body as Array<{
      status: string;
    }>;
    expect(all.filter((p) => p.status === 'SUPERSEDED').length).toBe(1);
    expect(all.filter((p) => p.status === 'PENDING').length).toBeGreaterThan(0);
  });
});

import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { syntheticTrialBalance } from '@taxsuite/application';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api books');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-BK-${run}`;
const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': {
    sessionId: `sess-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'readonly-a': {
    sessionId: `sess-readonly-${run}`,
    userId: READ_ONLY,
    firmId: FIRM_A,
    roles: ['READ_ONLY'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'partner-b': {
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

suite('accounting books import against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-books-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Read Only A'), ($5,$6,'Partner B')`,
      [
        PREPARER,
        `preparer-bk-${run}@example.test`,
        READ_ONLY,
        `readonly-bk-${run}@example.test`,
        OUTSIDER,
        `outsider-bk-${run}@example.test`,
      ],
    );
    for (const [firm, label, members] of [
      [
        FIRM_A,
        'Firm A Books',
        [
          [PREPARER, 'TAX_PREPARER'],
          [READ_ONLY, 'READ_ONLY'],
        ],
      ],
      [FIRM_B, 'Firm B Books', [[OUTSIDER, 'PARTNER']]],
    ] as Array<[string, string, Array<[string, string]>]>) {
      await withTenant(pool, firm, async (client) => {
        await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,$2,$2)`, [
          firm,
          label,
        ]);
        for (const [userId, roleCode] of members) {
          await client.query(
            `INSERT INTO firm_memberships (firm_id, user_id, role_code, is_active)
             VALUES ($1,$2,$3,true)`,
            [firm, userId, roleCode],
          );
        }
      });
    }
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );
    app = await createApp({
      pool,
      sessionResolver: resolver,
      fieldProtector: createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      }),
    });
    await app.init();
    server = app.getHttpServer();
    caseId = await openCase('Books Client');
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const as = (roleKey: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
    post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
    put: (url: string) => request(server).put(url).set('x-test-session', roleKey),
  });

  async function openCase(label: string): Promise<string> {
    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: label });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer-a')
      .post('/api/v1/tax-cases')
      .send({
        clientId: client.body.id,
        periodCode: PERIOD_CODE,
        purpose: 'ORIGINAL',
        assignedPreparerId: PREPARER,
      });
    expect(taxCase.status).toBe(201);
    return taxCase.body.id;
  }

  const base = (id = caseId) => `/api/v1/tax-cases/${id}/books`;
  const json = (tb = syntheticTrialBalance()) => ({ format: 'JSON', content: JSON.stringify(tb) });

  it('requires a session and the right permission', async () => {
    expect((await request(server).get(`${base()}/imports`)).status).toBe(401);
    expect((await as('readonly-a').get(`${base()}/imports`)).status).toBe(200);
    expect((await as('readonly-a').post(`${base()}/imports`).send(json())).status).toBe(403);
    expect((await as('readonly-a').put(`${base()}/mappings`).send({ mappings: [] })).status).toBe(
      403,
    );
  });

  it('reports the Tally connector honestly while none is configured, and fetches nothing', async () => {
    const handshake = await as('preparer-a').get(`${base()}/connector`);
    expect(handshake.status).toBe(200);
    expect(handshake.body.status).toBe('NOT_CONFIGURED');
    const fetched = await as('preparer-a').post(`${base()}/imports/from-connector`);
    expect(fetched.status).toBe(503);
  });

  it('imports a trial balance as a proposal with hand-worked tie-outs, once', async () => {
    const created = await as('preparer-a').post(`${base()}/imports`).send(json());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: 'REVIEW_REQUIRED',
      sourceKind: 'FILE_JSON',
      ledgerCount: 11,
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      confirmedAt: null,
    });
    expect(created.body.statements.trialBalance.difference).toBe('0.00');
    expect(created.body.statements.profitAndLoss.netProfit).toBe('100000.00');
    expect(created.body.statements.balanceSheet.difference).toBe('0.00');

    const again = await as('preparer-a').post(`${base()}/imports`).send(json());
    expect(again.status).toBe(409);

    const detail = await as('preparer-a').get(`${base()}/imports/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.ledgers).toHaveLength(11);
    expect(detail.body.ledgers[0]).toMatchObject({ ledgerName: 'Owner Capital' });
  });

  it('binds the snapshot to the case period', async () => {
    const wrong = await as('preparer-a')
      .post(`${base()}/imports`)
      .send(json(syntheticTrialBalance('2024-04-01', '2025-03-31')));
    expect(wrong.status).toBe(422);
    expect(JSON.stringify(wrong.body)).toContain('PERIOD_MISMATCH');
  });

  it('accepts the CSV fallback and a large trial balance in one request', async () => {
    const csvCase = await openCase('Books CSV Client');
    const rows = ['Cash,Cash-in-hand,Current Assets,0,DR,10,0,10,DR'];
    rows.push('Sales,Sales Accounts,Sales Accounts,0,CR,0,10,10,CR');
    const csv = [
      'Company,CSV Co',
      'Period Start,2025-04-01',
      'Period End,2026-03-31',
      'Ledger,Group,Primary Group,Opening,Opening Dr/Cr,Debit,Credit,Closing,Closing Dr/Cr',
      ...rows,
    ].join('\n');
    const created = await as('preparer-a')
      .post(`${base(csvCase)}/imports`)
      .send({ format: 'CSV', content: csv });
    expect(created.status).toBe(201);
    expect(created.body.sourceKind).toBe('FILE_CSV');

    const bigCase = await openCase('Books Big Client');
    const big = syntheticTrialBalance();
    for (let i = 0; i < 1500; i += 1) {
      const name = `Debtor ${i} ${'x'.repeat(40)}`;
      big.ledgers.push(
        {
          ledgerName: `${name} (a)`,
          tallyGroup: 'Sundry Debtors',
          primaryGroup: 'Current Assets',
          opening: { amount: '1.00', side: 'DR' },
          debit: '1.00',
          credit: '0.00',
          closing: { amount: '1.00', side: 'DR' },
        },
        {
          ledgerName: `${name} (b)`,
          tallyGroup: 'Sundry Creditors',
          primaryGroup: 'Current Liabilities',
          opening: { amount: '1.00', side: 'CR' },
          debit: '0.00',
          credit: '1.00',
          closing: { amount: '1.00', side: 'CR' },
        },
      );
    }
    const content = JSON.stringify(big);
    expect(content.length).toBeGreaterThan(100 * 1024);
    const bulk = await as('preparer-a')
      .post(`${base(bigCase)}/imports`)
      .send({ format: 'JSON', content });
    expect(bulk.status).toBe(201);
    expect(bulk.body.ledgerCount).toBe(3011);
    expect(bulk.body.statements.trialBalance.difference).toBe('0.00');
  });

  it('refuses to confirm an unbalanced trial balance and confirms a balanced one exactly once', async () => {
    const badCase = await openCase('Books Unbalanced Client');
    const tb = syntheticTrialBalance();
    tb.ledgers[4] = { ...tb.ledgers[4]!, closing: { amount: '91000.00', side: 'DR' } };
    const bad = await as('preparer-a').post(`${base(badCase)}/imports`).send(json(tb));
    expect(bad.status).toBe(201);
    expect(bad.body.statements.trialBalance.difference).toBe('1000.00');
    const refused = await as('preparer-a').post(`${base(badCase)}/imports/${bad.body.id}/confirm`);
    expect(refused.status).toBe(409);

    const list = await as('preparer-a').get(`${base()}/imports`);
    const target = list.body.items.find((item: { status: string }) => item.status === 'REVIEW_REQUIRED');
    const ok = await as('preparer-a').post(`${base()}/imports/${target.id}/confirm`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('IMPORTED');
    expect(ok.body.confirmedBy).toBe(PREPARER);
    expect((await as('preparer-a').post(`${base()}/imports/${target.id}/confirm`)).status).toBe(
      409,
    );
  });

  it('saves a per-client ledger classification that shows on the snapshot', async () => {
    const list = await as('preparer-a').get(`${base()}/imports`);
    const importId = list.body.items[0].id;
    const saved = await as('preparer-a')
      .put(`${base()}/mappings`)
      .send({
        mappings: [
          { ledgerName: 'Sales', line: 'TURNOVER' },
          { ledgerName: 'Salaries', line: 'INDIRECT_EXPENSES' },
        ],
      });
    expect(saved.status).toBe(200);
    const detail = await as('preparer-a').get(`${base()}/imports/${importId}`);
    expect(detail.body.mappings).toEqual(
      expect.arrayContaining([
        { ledgerName: 'Sales', line: 'TURNOVER' },
        { ledgerName: 'Salaries', line: 'INDIRECT_EXPENSES' },
      ]),
    );
    const invalid = await as('preparer-a')
      .put(`${base()}/mappings`)
      .send({ mappings: [{ ledgerName: 'Sales', line: 'MADE_UP' }] });
    expect(invalid.status).toBe(422);
  });

  it('hides another firm’s books', async () => {
    const list = await as('preparer-a').get(`${base()}/imports`);
    const importId = list.body.items[0].id;
    expect((await as('partner-b').get(`${base()}/imports`)).status).toBe(404);
    expect((await as('partner-b').get(`${base()}/imports/${importId}`)).status).toBe(404);
  });
});

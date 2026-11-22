import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api case setup');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const PARTNER_B = randomUUID();
const PERIOD_CODE = `TY2026-27-${run}`;

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': {
    sessionId: `sess-setup-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'reviewer-a': {
    sessionId: `sess-setup-reviewer-${run}`,
    userId: REVIEWER,
    firmId: FIRM_A,
    roles: ['REVIEWER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  'readonly-a': {
    sessionId: `sess-setup-readonly-${run}`,
    userId: READ_ONLY,
    firmId: FIRM_A,
    roles: ['READ_ONLY'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'partner-b': {
    sessionId: `sess-setup-partner-${run}`,
    userId: PARTNER_B,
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

suite('case setup persistence against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientA = '';
  let clientB = '';
  let caseA = '';
  let caseB = '';

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-test' });

    const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls) {
      throw new Error('API integration tests must connect as a non-superuser role');
    }

    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Setup Preparer A'), ($3,$4,'Setup Reviewer A'),
              ($5,$6,'Setup Read Only A'), ($7,$8,'Setup Partner B')`,
      [
        PREPARER,
        `setup-preparer-${run}@example.test`,
        REVIEWER,
        `setup-reviewer-${run}@example.test`,
        READ_ONLY,
        `setup-readonly-${run}@example.test`,
        PARTNER_B,
        `setup-partner-${run}@example.test`,
      ],
    );

    await seedFirm(FIRM_A, 'Setup Firm A', [
      [PREPARER, 'TAX_PREPARER'],
      [REVIEWER, 'REVIEWER'],
      [READ_ONLY, 'READ_ONLY'],
    ]);
    await seedFirm(FIRM_B, 'Setup Firm B', [[PARTNER_B, 'PARTNER']]);

    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                tax_year_label, is_open_for_new_cases)
       VALUES ('ACT_2025','TAX_YEAR',$1, DATE '2026-04-01', DATE '2027-03-31', 'TY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );

    clientA = await seedClient(FIRM_A, 'Setup Client A');
    clientB = await seedClient(FIRM_B, 'Setup Client B');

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
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function seedFirm(
    firmId: string,
    name: string,
    members: Array<[string, string]>,
  ): Promise<void> {
    await withTenant(pool, firmId, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,$2,$2)`, [
        firmId,
        name,
      ]);
      for (const [userId, roleCode] of members) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [firmId, userId, roleCode],
        );
      }
    });
  }

  async function seedClient(firmId: string, displayName: string): Promise<string> {
    return withTenant(pool, firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO clients (firm_id, client_kind, display_name)
         VALUES ($1,'INDIVIDUAL',$2) RETURNING id`,
        [firmId, displayName],
      );
      const row = rows[0];
      if (!row) throw new Error('Client seed returned no row');
      return row.id;
    });
  }

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      patch: (url: string) => request(server).patch(url).set('x-test-session', roleKey),
      put: (url: string) => request(server).put(url).set('x-test-session', roleKey),
    };
  }

  const setupUrl = (caseId: string) => `/api/v1/tax-cases/${caseId}/case-setup`;

  it('creates a case without a setup and reports it as unrecorded', async () => {
    const created = await as('preparer-a')
      .post('/api/v1/tax-cases')
      .send({ clientId: clientA, periodCode: PERIOD_CODE, purpose: 'ORIGINAL' });
    expect(created.status).toBe(201);
    expect(created.body.caseSetup).toBeNull();
    caseA = created.body.id;
  });

  it('records the setup on the first revision and persists it across reads', async () => {
    const response = await as('preparer-a')
      .put(setupUrl(caseA))
      .set('if-match', '"1"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'] });

    expect(response.status).toBe(200);
    expect(response.body.version).toBe(2);
    expect(response.headers.etag).toBe('"2"');
    expect(response.body.caseSetup).toMatchObject({
      schemaVersion: 1,
      incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'],
      recordedBy: PREPARER,
    });
    expect(Number.isNaN(Date.parse(response.body.caseSetup.recordedAt))).toBe(false);

    const reread = await as('readonly-a').get(`/api/v1/tax-cases/${caseA}`);
    expect(reread.status).toBe(200);
    expect(reread.body.caseSetup).toEqual(response.body.caseSetup);

    const stored = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ setup: unknown }>(
        `SELECT metadata_json->'caseSetup' AS setup FROM tax_cases WHERE id = $1`,
        [caseA],
      ),
    );
    expect(stored.rows[0]?.setup).toMatchObject({
      schemaVersion: 1,
      incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'],
    });
  });

  it('replaces the setup on a new revision and rejects a stale one', async () => {
    const replaced = await as('preparer-a')
      .put(setupUrl(caseA))
      .set('if-match', '"2"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['CAPITAL_GAINS'] });
    expect(replaced.status).toBe(200);
    expect(replaced.body.version).toBe(3);
    expect(replaced.body.caseSetup.incomeSourceCategories).toEqual(['CAPITAL_GAINS']);

    const stale = await as('preparer-a')
      .put(setupUrl(caseA))
      .set('if-match', '"2"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe('PRECONDITION_FAILED');

    const missing = await as('preparer-a')
      .put(setupUrl(caseA))
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(missing.status).toBe(422);

    const wildcard = await as('preparer-a')
      .put(setupUrl(caseA))
      .set('if-match', '*')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(wildcard.status).toBe(422);
  });

  it('rejects malformed setups without touching the stored revision', async () => {
    const before = await as('preparer-a').get(`/api/v1/tax-cases/${caseA}`);
    expect(before.body.version).toBe(3);

    const bodies = [
      { schemaVersion: 1, incomeSourceCategories: [] },
      { schemaVersion: 1, incomeSourceCategories: ['SALARY', 'SALARY'] },
      { schemaVersion: 1, incomeSourceCategories: ['NOT_A_HEAD'] },
      { schemaVersion: 2, incomeSourceCategories: ['SALARY'] },
      { schemaVersion: 1, incomeSourceCategories: ['SALARY'], recordedBy: PREPARER },
      { incomeSourceCategories: ['SALARY'] },
    ];
    for (const body of bodies) {
      const response = await as('preparer-a')
        .put(setupUrl(caseA))
        .set('if-match', '"3"')
        .send(body);
      expect(response.status).toBe(422);
    }

    const after = await as('preparer-a').get(`/api/v1/tax-cases/${caseA}`);
    expect(after.body.version).toBe(3);
    expect(after.body.caseSetup.incomeSourceCategories).toEqual(['CAPITAL_GAINS']);
  });

  it('accepts a setup at creation from the same request', async () => {
    const created = await as('preparer-a')
      .post('/api/v1/tax-cases')
      .send({
        clientId: clientA,
        periodCode: PERIOD_CODE,
        purpose: 'REVISED',
        caseSetup: { schemaVersion: 1, incomeSourceCategories: ['OTHER_SOURCES'] },
      });
    expect(created.status).toBe(201);
    expect(created.body.caseSetup).toMatchObject({
      incomeSourceCategories: ['OTHER_SOURCES'],
      recordedBy: PREPARER,
    });
  });

  it('enforces write permission and tenant isolation', async () => {
    const readOnly = await as('readonly-a')
      .put(setupUrl(caseA))
      .set('if-match', '"3"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(readOnly.status).toBe(403);

    const reviewer = await as('reviewer-a')
      .put(setupUrl(caseA))
      .set('if-match', '"3"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(reviewer.status).toBe(403);

    const otherFirmWrite = await as('partner-b')
      .put(setupUrl(caseA))
      .set('if-match', '"3"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(otherFirmWrite.status).toBe(404);

    const otherFirmRead = await as('partner-b').get(`/api/v1/tax-cases/${caseA}`);
    expect(otherFirmRead.status).toBe(404);

    const ownCase = await as('partner-b')
      .post('/api/v1/tax-cases')
      .send({
        clientId: clientB,
        periodCode: PERIOD_CODE,
        purpose: 'ORIGINAL',
        caseSetup: { schemaVersion: 1, incomeSourceCategories: ['BUSINESS_PROFESSION'] },
      });
    expect(ownCase.status).toBe(201);
    expect(ownCase.body.caseSetup.incomeSourceCategories).toEqual(['BUSINESS_PROFESSION']);
    caseB = ownCase.body.id;

    const leak = await as('preparer-a').get(`/api/v1/tax-cases/${caseB}`);
    expect(leak.status).toBe(404);
  });

  it('rejects setup changes on a cancelled case', async () => {
    const cancelled = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseA}`)
      .set('if-match', '"3"')
      .send({ status: 'CANCELLED' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.version).toBe(4);

    const locked = await as('preparer-a')
      .put(setupUrl(caseA))
      .set('if-match', '"4"')
      .send({ schemaVersion: 1, incomeSourceCategories: ['SALARY'] });
    expect(locked.status).toBe(409);
  });
});

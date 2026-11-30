import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api bulk readiness');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER_A = randomUUID();
const PREPARER_B = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;

const session = (userId: string, firmId: string): ServerSession => ({
  sessionId: `sess-${userId}`,
  userId,
  firmId,
  roles: ['TAX_PREPARER'],
  mfaSatisfied: false,
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': session(PREPARER_A, FIRM_A),
  'preparer-b': session(PREPARER_B, FIRM_B),
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('bulk readiness (read-only, per-case isolation, firm isolation)', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  const as = (key: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', key),
    post: (url: string) => request(server).post(url).set('x-test-session', key),
  });

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name) VALUES ($1,$2,'Preparer A'), ($3,$4,'Preparer B')`,
      [PREPARER_A, `bulk-a-${run}@example.test`, PREPARER_B, `bulk-b-${run}@example.test`],
    );
    for (const [firmId, userId, name] of [
      [FIRM_A, PREPARER_A, 'Bulk Firm A'],
      [FIRM_B, PREPARER_B, 'Bulk Firm B'],
    ] as const) {
      await withTenant(pool, firmId, async (client) => {
        await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,$2,$2)`, [
          firmId,
          name,
        ]);
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'TAX_PREPARER')`,
          [firmId, userId],
        );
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
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function openCase(key: string, userId: string, label: string): Promise<string> {
    const client = await as(key)
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: `${label} ${run}` });
    expect(client.status).toBe(201);
    const created = await as(key).post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: userId,
    });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  it('reports each case on its own, isolates failures and never leaks another firm', async () => {
    const mine1 = await openCase('preparer-a', PREPARER_A, 'Mine one');
    const mine2 = await openCase('preparer-a', PREPARER_A, 'Mine two');
    const theirs = await openCase('preparer-b', PREPARER_B, 'Theirs');
    const missing = randomUUID();

    const response = await as('preparer-a')
      .post('/api/v1/tax-cases/bulk-readiness')
      .send({ caseIds: [mine1, theirs, mine2, missing, mine1] });
    expect(response.status).toBe(200);

    // Duplicates are removed and the order given is kept.
    expect(response.body.total).toBe(4);
    expect(response.body.results.map((r: { caseId: string }) => r.caseId)).toEqual([
      mine1,
      theirs,
      mine2,
      missing,
    ]);
    // The other firm's case and the unknown id look the same: blocked, failed, no detail leaked.
    const byId = new Map(
      response.body.results.map((r: { caseId: string }) => [r.caseId, r] as const),
    );
    for (const id of [theirs, missing]) {
      expect(byId.get(id)).toMatchObject({ outcome: 'BLOCKED', failed: true });
    }
    // The firm's own empty cases are readable, not failed, and are not reported as complete.
    for (const id of [mine1, mine2]) {
      expect(byId.get(id)).toMatchObject({ failed: false });
      expect((byId.get(id) as { outcome: string }).outcome).not.toBe('COMPLETED');
    }
    expect(
      response.body.completed.length + response.body.blocked.length + response.body.reviewRequired.length,
    ).toBe(4);
  });

  it('writes nothing', async () => {
    const id = await openCase('preparer-a', PREPARER_A, 'Read only');
    const before = await as('preparer-a').get(`/api/v1/tax-cases/${id}`);
    await as('preparer-a').post('/api/v1/tax-cases/bulk-readiness').send({ caseIds: [id] });
    const after = await as('preparer-a').get(`/api/v1/tax-cases/${id}`);
    expect(after.body).toEqual(before.body);
  });

  it('rejects empty, oversized, malformed and unknown-field bodies', async () => {
    const post = (body: unknown) =>
      as('preparer-a').post('/api/v1/tax-cases/bulk-readiness').send(body as object);
    expect((await post({ caseIds: [] })).status).toBe(422);
    expect(
      (await post({ caseIds: Array.from({ length: 201 }, () => randomUUID()) })).status,
    ).toBe(422);
    expect((await post({ caseIds: ['not-a-uuid'] })).status).toBe(422);
    expect((await post({ caseIds: [randomUUID()], approve: true })).status).toBe(422);
  });
});

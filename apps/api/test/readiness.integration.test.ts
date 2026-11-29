import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api readiness');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER_A = randomUUID();
const REVIEWER_A = randomUUID();
const PREPARER_B = randomUUID();
const REVIEWER_B = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const session = (userId: string, firmId: string, role: string, mfa: boolean): ServerSession => ({
  sessionId: `sess-${role}-${userId}`,
  userId,
  firmId,
  roles: [role],
  mfaSatisfied: mfa,
  expiresAt: farFuture(),
});

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': session(PREPARER_A, FIRM_A, 'TAX_PREPARER', false),
  'reviewer-a': session(REVIEWER_A, FIRM_A, 'REVIEWER', true),
  'preparer-b': session(PREPARER_B, FIRM_B, 'TAX_PREPARER', false),
  'reviewer-b': session(REVIEWER_B, FIRM_B, 'REVIEWER', true),
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

const MERGE_PATCH = 'application/merge-patch+json';

suite('server-authoritative readiness and snapshot currency (PostgreSQL, RLS)', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      put: (url: string) => request(server).put(url).set('x-test-session', roleKey),
      delete: (url: string) => request(server).delete(url).set('x-test-session', roleKey),
      patch: (url: string) =>
        request(server).patch(url).set('x-test-session', roleKey).set('content-type', MERGE_PATCH),
    };
  }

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
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Reviewer A'), ($5,$6,'Preparer B'), ($7,$8,'Reviewer B')`,
      [
        PREPARER_A,
        `ready-prep-a-${run}@example.test`,
        REVIEWER_A,
        `ready-rev-a-${run}@example.test`,
        PREPARER_B,
        `ready-prep-b-${run}@example.test`,
        REVIEWER_B,
        `ready-rev-b-${run}@example.test`,
      ],
    );
    for (const [firmId, name, members] of [
      [
        FIRM_A,
        'Readiness Firm A',
        [
          [PREPARER_A, 'TAX_PREPARER'],
          [REVIEWER_A, 'REVIEWER'],
        ],
      ],
      [
        FIRM_B,
        'Readiness Firm B',
        [
          [PREPARER_B, 'TAX_PREPARER'],
          [REVIEWER_B, 'REVIEWER'],
        ],
      ],
    ] as Array<[string, string, Array<[string, string]>]>) {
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

  const caseUrl = (caseId: string) => `/api/v1/tax-cases/${caseId}`;

  async function openCase(
    preparer: string,
    firmId: string,
    preparerId: string,
    reviewerId: string,
    label: string,
  ): Promise<string> {
    const client = await as(preparer)
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: `${label} ${run}` });
    expect(client.status).toBe(201);
    const created = await as(preparer).post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: preparerId,
      assignedReviewerId: reviewerId,
    });
    expect(created.status).toBe(201);
    void firmId;
    return created.body.id as string;
  }

  /** Confirmed facts are inserted the way a confirmed extraction or decision leaves them. */
  async function seedFacts(firmId: string, caseId: string, userId: string): Promise<void> {
    await withTenant(pool, firmId, async (client) => {
      for (const [code, value, type] of [
        ['SALARY_TAXABLE', '1500000.00', 'MONEY'],
        ['TDS_DEDUCTED', '100000.00', 'MONEY'],
      ] as Array<[string, string, string]>) {
        await client.query(
          `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status,
                                  confirmed_by, confirmed_at, created_by)
           VALUES ($1,$2,to_jsonb($3::text),$4,'CONFIRMED',$5,now(),$5)`,
          [caseId, code, value, type, userId],
        );
      }
    });
  }

  async function completeInputs(
    preparer: string,
    caseId: string,
  ): Promise<{ extraItemId: string }> {
    const base = `${caseUrl(caseId)}`;
    expect(
      (
        await as(preparer)
          .post(`${base}/income-items`)
          .send({
            headCode: 'SALARY',
            sourceName: 'Synthetic Employer',
            grossAmount: '1500000.00',
            exemptAmount: '0.00',
            details: { employerName: 'Synthetic Employer' },
          })
      ).status,
    ).toBe(201);
    const extra = await as(preparer)
      .post(`${base}/income-items`)
      .send({
        headCode: 'OTHER_SOURCES',
        subheadCode: 'BANK_INTEREST',
        sourceName: 'Synthetic Savings Bank',
        grossAmount: '12500.00',
        exemptAmount: '0.00',
        details: { sourceCategory: 'SAVINGS_ACCOUNT_INTEREST' },
      });
    expect(extra.status).toBe(201);
    expect(
      (
        await as(preparer).post(`${base}/tax-credits`).send({
          creditType: 'TDS',
          deductorOrBank: 'Synthetic Employer',
          amountClaimed: '100000.00',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await as(preparer)
          .post(`${base}/elections`)
          .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' })
      ).status,
    ).toBe(201);
    return { extraItemId: extra.body.id as string };
  }

  async function readiness(roleKey: string, caseId: string) {
    const response = await as(roleKey).get(`${caseUrl(caseId)}/readiness`);
    expect(response.status).toBe(200);
    return response.body;
  }

  async function snapshot(roleKey: string, caseId: string) {
    const response = await as(roleKey)
      .post(`${caseUrl(caseId)}/input-snapshots`)
      .send({});
    expect(response.status).toBe(201);
    return response.body as { id: string; sha256: string };
  }

  async function advance(roleKey: string, caseId: string, status: string) {
    const current = await as(roleKey).get(caseUrl(caseId));
    return as(roleKey)
      .patch(caseUrl(caseId))
      .set('if-match', current.headers.etag as string)
      .send({ status });
  }

  async function snapshotText(roleKey: string, caseId: string, id: string): Promise<string> {
    const response = await as(roleKey).get(`${caseUrl(caseId)}/input-snapshots/${id}`);
    expect(response.status).toBe(200);
    return JSON.stringify({ sha256: response.body.sha256, payload: response.body.payload });
  }

  let caseA = '';
  let extraItem = '';
  let firstSnapshot = { id: '', sha256: '' };
  let firstSnapshotText = '';

  it('classifies an empty case: blocking items, no snapshot, submission refused', async () => {
    caseA = await openCase('preparer-a', FIRM_A, PREPARER_A, REVIEWER_A, 'Readiness A');
    const result = await readiness('preparer-a', caseA);

    expect(result.snapshot.state).toBe('NONE');
    expect(result.submission.allowed).toBe(false);
    expect(result.submission.reasons.map((reason: { code: string }) => reason.code)).toContain(
      'NO_SNAPSHOT',
    );
    expect(result.counts.BLOCKING).toBeGreaterThan(0);
    const ids = result.items.map((item: { id: string }) => item.id);
    expect(ids).toContain('REQUIREMENT_SALARY_INCOME_PRESENT');
    expect(ids).toContain('PROFILE_NOT_RECORDED');
    // Work nobody started is distinguished from a contradiction.
    const salary = result.items.find(
      (item: { id: string }) => item.id === 'REQUIREMENT_SALARY_INCOME_PRESENT',
    );
    expect(salary).toMatchObject({
      classification: 'BLOCKING',
      workState: 'NOT_STARTED',
      section: 'income',
    });
    // Identifiers are stable across requests.
    const again = await readiness('preparer-a', caseA);
    expect(again.items.map((item: { id: string }) => item.id)).toEqual(ids);
  });

  it('refuses READY_FOR_REVIEW for a case with no snapshot, even by direct API request', async () => {
    expect((await advance('preparer-a', caseA, 'COLLECTING')).status).toBe(200);
    expect((await advance('preparer-a', caseA, 'PROCESSING')).status).toBe(200);
    const direct = await advance('preparer-a', caseA, 'READY_FOR_REVIEW');
    expect(direct.status).toBe(409);
    expect(direct.body.detail).toContain('Cannot submit for review');
    expect(direct.body.detail).toContain('snapshot');
    expect((await as('preparer-a').get(caseUrl(caseA))).body.status).toBe('PROCESSING');
  });

  it('reports a complete case with a current snapshot as submittable', async () => {
    await seedFacts(FIRM_A, caseA, PREPARER_A);
    ({ extraItemId: extraItem } = await completeInputs('preparer-a', caseA));

    const before = await readiness('preparer-a', caseA);
    expect(before.snapshot.state).toBe('NONE');

    firstSnapshot = await snapshot('preparer-a', caseA);
    firstSnapshotText = await snapshotText('preparer-a', caseA, firstSnapshot.id);

    const result = await readiness('preparer-a', caseA);
    expect(result.snapshot).toMatchObject({
      state: 'CURRENT',
      latestSnapshotId: firstSnapshot.id,
      snapshotVersion: 1,
    });
    expect(result.snapshot.currentStateSha256).toBe(result.snapshot.snapshotStateSha256);
    expect(result.counts.BLOCKING).toBe(0);
    expect(result.counts.REVIEW_REQUIRED).toBe(0);
    expect(result.submission).toEqual({ allowed: true, reasons: [] });
    expect(
      result.items.find((item: { id: string }) => item.id === 'SNAPSHOT_CURRENT'),
    ).toMatchObject({ classification: 'RESOLVED' });
  });

  it('flags an entry added after the snapshot and refuses submission until a new snapshot', async () => {
    const added = await as('preparer-a')
      .post(`${caseUrl(caseA)}/income-items`)
      .send({
        headCode: 'OTHER_SOURCES',
        subheadCode: 'FIXED_DEPOSIT_INTEREST',
        sourceName: 'Synthetic FD Bank',
        grossAmount: '30000.00',
        exemptAmount: '0.00',
        details: { sourceCategory: 'FIXED_DEPOSIT_INTEREST' },
      });
    expect(added.status).toBe(201);

    const stale = await readiness('preparer-a', caseA);
    expect(stale.snapshot.state).toBe('STALE');
    expect(stale.snapshot.currentStateSha256).not.toBe(stale.snapshot.snapshotStateSha256);
    expect(stale.submission.allowed).toBe(false);
    expect(stale.items.map((item: { id: string }) => item.id)).toContain(
      'INPUTS_CHANGED_AFTER_SNAPSHOT',
    );

    const refused = await advance('preparer-a', caseA, 'READY_FOR_REVIEW');
    expect(refused.status).toBe(409);
    expect(refused.body.detail).toContain('no longer matches');

    // The historical snapshot is exactly what it was.
    expect(await snapshotText('preparer-a', caseA, firstSnapshot.id)).toBe(firstSnapshotText);
  });

  it('flags an edit after a snapshot', async () => {
    const fresh = await snapshot('preparer-a', caseA);
    expect((await readiness('preparer-a', caseA)).snapshot.state).toBe('CURRENT');

    const item = await as('preparer-a').get(`${caseUrl(caseA)}/income-items/${extraItem}`);
    const edit = await as('preparer-a')
      .patch(`${caseUrl(caseA)}/income-items/${extraItem}`)
      .set('if-match', item.headers.etag as string)
      .send({ grossAmount: '12600.00' });
    expect(edit.status).toBe(200);

    const result = await readiness('preparer-a', caseA);
    expect(result.snapshot.state).toBe('STALE');
    expect(result.snapshot.latestSnapshotId).toBe(fresh.id);
  });

  it('flags a deletion after a snapshot, which a timestamp comparison would miss', async () => {
    await snapshot('preparer-a', caseA);
    expect((await readiness('preparer-a', caseA)).snapshot.state).toBe('CURRENT');

    const item = await as('preparer-a').get(`${caseUrl(caseA)}/income-items/${extraItem}`);
    const removed = await as('preparer-a')
      .delete(`${caseUrl(caseA)}/income-items/${extraItem}`)
      .set('if-match', item.headers.etag as string);
    expect(removed.status).toBe(204);

    const result = await readiness('preparer-a', caseA);
    expect(result.snapshot.state).toBe('STALE');
    expect(result.submission.allowed).toBe(false);
  });

  it('flags a change to confirmed facts, which is what a reconciliation decision produces', async () => {
    await snapshot('preparer-a', caseA);
    expect((await readiness('preparer-a', caseA)).snapshot.state).toBe('CURRENT');

    const proposed = await as('preparer-a')
      .post(`${caseUrl(caseA)}/facts`)
      .send({ factCode: 'AIS.FD_INTEREST_ENTRY.test', value: '30000.00', valueType: 'MONEY' });
    expect(proposed.status).toBe(201);
    // A proposal is not a confirmed input: the snapshot is still current.
    expect((await readiness('preparer-a', caseA)).snapshot.state).toBe('CURRENT');

    const confirmed = await as('preparer-a').post(
      `${caseUrl(caseA)}/facts/${proposed.body.id}/confirm`,
    );
    expect(confirmed.status).toBe(201);
    expect((await readiness('preparer-a', caseA)).snapshot.state).toBe('STALE');
  });

  it('accepts submission only when the snapshot is current, and honours If-Match', async () => {
    const latest = await snapshot('preparer-a', caseA);
    const ready = await readiness('preparer-a', caseA);
    expect(ready.submission.allowed).toBe(true);
    expect(ready.snapshot.latestSnapshotId).toBe(latest.id);

    const current = await as('preparer-a').get(caseUrl(caseA));
    const stale = await as('preparer-a')
      .patch(caseUrl(caseA))
      .set('if-match', '"1"')
      .send({ status: 'READY_FOR_REVIEW' });
    expect(stale.status).toBe(412);

    const submitted = await as('preparer-a')
      .patch(caseUrl(caseA))
      .set('if-match', current.headers.etag as string)
      .send({ status: 'READY_FOR_REVIEW' });
    expect(submitted.status).toBe(200);
    expect(submitted.body.status).toBe('READY_FOR_REVIEW');

    // A reviewer cannot move the case through the preparer workflow.
    const byReviewer = await as('reviewer-a')
      .patch(caseUrl(caseA))
      .set('if-match', submitted.headers.etag as string)
      .send({ status: 'COLLECTING' });
    expect([403, 409]).toContain(byReviewer.status);
  });

  it('keeps earlier snapshots readable and unchanged once superseded', async () => {
    const list = await as('preparer-a').get(`${caseUrl(caseA)}/input-snapshots`);
    expect(list.body.items.length).toBeGreaterThanOrEqual(5);
    expect(await snapshotText('preparer-a', caseA, firstSnapshot.id)).toBe(firstSnapshotText);
  });

  describe('two tenants', () => {
    let caseB = '';
    let itemA = '';
    let itemB = '';
    let snapshotA = '';
    let snapshotAText = '';

    it('each tenant reads and writes its own records', async () => {
      caseB = await openCase('preparer-b', FIRM_B, PREPARER_B, REVIEWER_B, 'Readiness B');
      await seedFacts(FIRM_B, caseB, PREPARER_B);
      await completeInputs('preparer-b', caseB);
      const own = await snapshot('preparer-b', caseB);
      expect((await readiness('preparer-b', caseB)).snapshot.latestSnapshotId).toBe(own.id);

      const incomeA = await as('preparer-a').get(`${caseUrl(caseA)}/income-items`);
      itemA = incomeA.body.items[0].id;
      const incomeB = await as('preparer-b').get(`${caseUrl(caseB)}/income-items`);
      itemB = incomeB.body.items[0].id;
      expect(incomeA.body.items.length).toBeGreaterThan(0);
      expect(incomeB.body.items.length).toBeGreaterThan(0);
      snapshotA = (await as('preparer-a').get(`${caseUrl(caseA)}/input-snapshots`)).body.items[0]
        .id;
      snapshotAText = await snapshotText('preparer-a', caseA, snapshotA);
    });

    it('tenant B cannot read tenant A through any case path', async () => {
      for (const path of [
        '',
        '/readiness',
        '/income-items',
        `/income-items/${itemA}`,
        '/tax-credits',
        '/deductions',
        '/elections',
        '/facts',
        '/documents',
        '/input-snapshots',
        `/input-snapshots/${snapshotA}`,
        '/input-snapshot-requirements',
        '/calculations',
        '/reconciliations',
      ]) {
        for (const actor of ['preparer-b', 'reviewer-b']) {
          const response = await as(actor).get(`${caseUrl(caseA)}${path}`);
          expect(response.status, `${actor} GET ${path}`).toBe(404);
        }
      }
      const clientId = (await as('preparer-a').get(caseUrl(caseA))).body.clientId;
      expect((await as('preparer-b').get(`/api/v1/clients/${clientId}`)).status).toBe(404);
      expect(
        (await as('preparer-b').get(`/api/v1/clients/${clientId}/taxpayer-profile`)).status,
      ).toBe(404);
    });

    it('tenant B cannot modify tenant A and nothing changes', async () => {
      const before = await readiness('preparer-a', caseA);
      const attempts = [
        as('preparer-b')
          .post(`${caseUrl(caseA)}/income-items`)
          .send({
            headCode: 'SALARY',
            sourceName: 'Injected',
            grossAmount: '1.00',
            exemptAmount: '0.00',
          }),
        as('preparer-b')
          .patch(`${caseUrl(caseA)}/income-items/${itemA}`)
          .set('if-match', '"1"')
          .send({ grossAmount: '1.00' }),
        as('preparer-b')
          .delete(`${caseUrl(caseA)}/income-items/${itemA}`)
          .set('if-match', '"1"'),
        as('preparer-b')
          .post(`${caseUrl(caseA)}/input-snapshots`)
          .send({}),
        as('preparer-b').patch(caseUrl(caseA)).set('if-match', '"1"').send({ status: 'CANCELLED' }),
        as('reviewer-b')
          .post(`${caseUrl(caseA)}/calculations`)
          .send({
            ruleReleaseCode: 'ENGINE-TEST-NON-STATUTORY',
            snapshotId: snapshotA,
            mode: 'PREVIEW',
          }),
      ];
      for (const attempt of await Promise.all(attempts)) {
        expect([403, 404, 412]).toContain(attempt.status);
        expect(attempt.status).not.toBeLessThan(400);
      }
      const after = await readiness('preparer-a', caseA);
      expect(after.snapshot).toEqual(before.snapshot);
      expect(after.items).toEqual(before.items);
      expect(await snapshotText('preparer-a', caseA, snapshotA)).toBe(snapshotAText);
    });

    it('guessing identifiers does not cross the boundary in either direction', async () => {
      expect((await as('preparer-b').get(`${caseUrl(randomUUID())}/readiness`)).status).toBe(404);
      // A's item id under B's case is not found, and B's item id under A's case is not found.
      expect((await as('preparer-b').get(`${caseUrl(caseB)}/income-items/${itemA}`)).status).toBe(
        404,
      );
      expect((await as('preparer-a').get(`${caseUrl(caseA)}/income-items/${itemB}`)).status).toBe(
        404,
      );
      expect(
        (await as('preparer-a').get(`${caseUrl(caseA)}/input-snapshots/${randomUUID()}`)).status,
      ).toBe(404);
      // B's own readiness still works and never mentions A's case.
      const own = await readiness('preparer-b', caseB);
      expect(own.caseId).toBe(caseB);
      expect(JSON.stringify(own)).not.toContain(caseA);
    });
  });
  it('serves the canvas read model identical to the individual endpoints, and no other firm', async () => {
    const caseId = await openCase('preparer-a', FIRM_A, PREPARER_A, REVIEWER_A, 'Canvas');
    await seedFacts(FIRM_A, caseId, PREPARER_A);
    await completeInputs('preparer-a', caseId);
    const base = caseUrl(caseId);

    const canvas = await as('preparer-a').get(`${base}/canvas`);
    expect(canvas.status).toBe(200);
    expect(canvas.headers['cache-control']).toBe('no-store');
    expect(canvas.body.failed).toEqual([]);

    const single = async (path: string) => (await as('preparer-a').get(`${base}/${path}`)).body;
    const taxCase = await as('preparer-a').get(base);
    expect(canvas.body.taxCase).toEqual(taxCase.body);
    expect(canvas.body.taxCaseEtag).toBe(taxCase.headers.etag);
    expect(canvas.body.income).toEqual((await single('income-items')).items);
    expect(canvas.body.credits).toEqual((await single('tax-credits')).items);
    expect(canvas.body.deductions).toEqual((await single('deductions')).items);
    expect(canvas.body.elections).toEqual((await single('elections')).items);
    expect(canvas.body.facts).toEqual((await single('facts')).items);
    expect(canvas.body.documents).toEqual((await single('documents')).items);
    expect(canvas.body.capitalTransactions).toEqual((await single('capital-transactions')).items);
    expect(canvas.body.losses).toEqual((await single('losses')).items);
    expect(canvas.body.runs).toEqual((await single('calculations?limit=25')).items);
    expect(canvas.body.packages).toEqual((await single('return-packages')).items);
    expect(canvas.body.income.length).toBeGreaterThan(0);

    const clientId = taxCase.body.clientId as string;
    const client = await as('preparer-a').get(`/api/v1/clients/${clientId}`);
    expect(canvas.body.client).toEqual(client.body);
    const profile = await as('preparer-a').get(`/api/v1/clients/${clientId}/taxpayer-profile`);
    expect(canvas.body.profile).toEqual(profile.status === 200 ? profile.body : null);
    expect(canvas.body.readiness.submission).toEqual((await single('readiness')).submission);

    expect((await as('preparer-b').get(`${base}/canvas`)).status).toBe(404);
    expect((await request(server).get(`${base}/canvas`)).status).toBe(401);
  });
});

import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api workflow');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const ADMIN_NO_MFA = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;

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
  'reviewer-a': {
    sessionId: `sess-reviewer-${run}`,
    userId: REVIEWER,
    firmId: FIRM_A,
    roles: ['REVIEWER'],
    mfaSatisfied: true,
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
  'admin-a-nomfa': {
    sessionId: `sess-admin-${run}`,
    userId: ADMIN_NO_MFA,
    firmId: FIRM_A,
    roles: ['ADMIN'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'admin-b': {
    sessionId: `sess-outsider-${run}`,
    userId: OUTSIDER,
    firmId: FIRM_B,
    roles: ['ADMIN', 'PARTNER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  expired: {
    sessionId: `sess-expired-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  },
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('client and case workflow against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientId = '';
  let clientEtag = '';
  let caseId = '';
  let secondCaseId = '';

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
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Reviewer A'), ($5,$6,'Read Only A'),
              ($7,$8,'Admin No MFA A'), ($9,$10,'Outsider B')`,
      [
        PREPARER,
        `preparer-${run}@example.test`,
        REVIEWER,
        `reviewer-${run}@example.test`,
        READ_ONLY,
        `readonly-${run}@example.test`,
        ADMIN_NO_MFA,
        `admin-${run}@example.test`,
        OUTSIDER,
        `outsider-${run}@example.test`,
      ],
    );

    await seedFirm(FIRM_A, 'Firm A', [
      [PREPARER, 'TAX_PREPARER'],
      [REVIEWER, 'REVIEWER'],
      [READ_ONLY, 'READ_ONLY'],
      [ADMIN_NO_MFA, 'ADMIN'],
    ]);
    await seedFirm(FIRM_B, 'Firm B', [[OUTSIDER, 'PARTNER']]);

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

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      patch: (url: string) => request(server).patch(url).set('x-test-session', roleKey),
    };
  }

  it('rejects every workflow request without a server session', async () => {
    const response = await request(server).get('/api/v1/clients');
    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects an expired session', async () => {
    const response = await as('expired').get('/api/v1/clients');
    expect(response.status).toBe(401);
    expect(response.body.detail).toMatch(/expired/i);
  });

  it('creates a client and masks sensitive identifiers', async () => {
    const response = await as('preparer-a')
      .post('/api/v1/clients')
      .send({
        clientKind: 'INDIVIDUAL',
        displayName: 'Ananya Rao',
        pan: 'abcde1234f',
        email: 'Ananya@Example.test',
        mobile: '+91 98765 43210',
        address: { city: 'Hyderabad' },
      });

    expect(response.status).toBe(201);
    expect(response.body.panMasked).toBe('******234F');
    expect(response.body.emailMasked).toBe('a***@example.test');
    expect(response.body.mobileMasked).toBe('***********3210');
    expect(response.body.displayName).toBe('Ananya Rao');
    expect(response.headers.etag).toBeDefined();
    expect(response.headers.location).toBe(`/api/v1/clients/${response.body.id}`);

    clientId = response.body.id;
    clientEtag = response.headers.etag;

    const stored = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ pan_ciphertext: string; pan_fingerprint: string; pan_last4: string }>(
        `SELECT pan_ciphertext, pan_fingerprint, pan_last4 FROM clients WHERE id = $1`,
        [clientId],
      ),
    );
    expect(stored.rows[0]?.pan_ciphertext).not.toContain('ABCDE1234F');
    expect(stored.rows[0]?.pan_fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.rows[0]?.pan_last4).toBe('234F');
  });

  it('rejects a duplicate PAN within the firm', async () => {
    const response = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Ananya Rao Duplicate', pan: 'ABCDE1234F' });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('CONFLICT');
  });

  it('enforces permissions and mandatory MFA', async () => {
    const readOnly = await as('readonly-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Blocked' });
    expect(readOnly.status).toBe(403);
    expect(readOnly.body.code).toBe('FORBIDDEN');

    const admin = await as('admin-a-nomfa')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Blocked' });
    expect(admin.status).toBe(403);
    expect(admin.body.detail).toMatch(/multi-factor/i);
  });

  it('never exposes another firm through a reused pooled connection', async () => {
    const visible = await as('preparer-a').get(`/api/v1/clients/${clientId}`);
    expect(visible.status).toBe(200);

    const hidden = await as('admin-b').get(`/api/v1/clients/${clientId}`);
    expect(hidden.status).toBe(404);
    expect(hidden.body.code).toBe('NOT_FOUND');

    const visibleAgain = await as('preparer-a').get(`/api/v1/clients/${clientId}`);
    expect(visibleAgain.status).toBe(200);
    expect(visibleAgain.body.id).toBe(clientId);

    expect(pool.totalCount).toBeLessThanOrEqual(4);
    expect(pool.waitingCount).toBe(0);
  });

  it('enforces ETag concurrency on client updates', async () => {
    const stale = await as('preparer-a')
      .patch(`/api/v1/clients/${clientId}`)
      .set('if-match', '"2026-01-01 00:00:00+00"')
      .send({ displayName: 'Ananya R' });
    expect(stale.status).toBe(412);

    const updated = await as('preparer-a')
      .patch(`/api/v1/clients/${clientId}`)
      .set('if-match', clientEtag)
      .send({ displayName: 'Ananya R' });
    expect(updated.status).toBe(200);
    expect(updated.body.displayName).toBe('Ananya R');
    expect(updated.headers.etag).not.toBe(clientEtag);
    clientEtag = updated.headers.etag;

    const missing = await as('preparer-a')
      .patch(`/api/v1/clients/${clientId}`)
      .send({ displayName: 'Ananya' });
    expect(missing.status).toBe(422);
  });

  it('opens a case with assignment checks and rejects duplicates', async () => {
    const created = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('DRAFT');
    expect(created.body.version).toBe(1);
    expect(created.body.framework).toBe('ACT_1961');
    expect(created.headers.etag).toBe('"1"');
    caseId = created.body.id;

    const duplicate = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
    });
    expect(duplicate.status).toBe(409);

    const crossFirm = await as('admin-b').post('/api/v1/tax-cases').send({
      clientId,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
    });
    expect(crossFirm.status).toBe(404);

    const second = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId,
      periodCode: PERIOD_CODE,
      purpose: 'REVISED',
    });
    expect(second.status).toBe(201);
    secondCaseId = second.body.id;
  });

  it('applies workflow transitions and optimistic versioning', async () => {
    const collected = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseId}`)
      .set('if-match', '"1"')
      .send({ status: 'COLLECTING' });
    expect(collected.status).toBe(200);
    expect(collected.body.status).toBe('COLLECTING');
    expect(collected.body.version).toBe(2);
    expect(collected.headers.etag).toBe('"2"');

    const stale = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseId}`)
      .set('if-match', '"1"')
      .send({ status: 'PROCESSING' });
    expect(stale.status).toBe(412);

    const invalidTransition = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseId}`)
      .set('if-match', '"2"')
      .send({ status: 'APPROVED' });
    expect(invalidTransition.status).toBe(409);

    const reviewerEdit = await as('reviewer-a')
      .patch(`/api/v1/tax-cases/${caseId}`)
      .set('if-match', '"2"')
      .send({ itrFormCode: 'ITR-1' });
    expect(reviewerEdit.status).toBe(403);

    const reviewerRead = await as('reviewer-a').get(`/api/v1/tax-cases/${caseId}`);
    expect(reviewerRead.status).toBe(200);
    expect(reviewerRead.body.status).toBe('COLLECTING');
  });

  it('pages cases with an opaque cursor and keeps tenants separated', async () => {
    const first = await as('preparer-a').get('/api/v1/tax-cases?limit=1');
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(1);
    expect(first.body.nextCursor).toBeTruthy();

    const second = await as('preparer-a')
      .get(`/api/v1/tax-cases?limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`);
    expect(second.status).toBe(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);

    const hidden = await as('admin-b').get(`/api/v1/tax-cases/${caseId}`);
    expect(hidden.status).toBe(404);
    expect(secondCaseId).toBeTruthy();

    const filtered = await as('preparer-a').get(`/api/v1/tax-cases?status=DRAFT`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].id).toBe(secondCaseId);
  });

  it('lists the statutory period registry with framework and openness filters', async () => {
    const all = await as('readonly-a').get('/api/v1/tax-periods');
    expect(all.status).toBe(200);
    const period = all.body.items.find(
      (item: { periodCode: string }) => item.periodCode === PERIOD_CODE,
    );
    expect(period).toMatchObject({
      framework: 'ACT_1961',
      periodKind: 'FINANCIAL_YEAR',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      assessmentYearLabel: 'AY 2026-27',
      taxYearLabel: null,
      isOpenForNewCases: true,
    });

    const closed = await as('readonly-a').get('/api/v1/tax-periods?openForNewCases=false');
    expect(closed.status).toBe(200);
    expect(
      closed.body.items.some((item: { periodCode: string }) => item.periodCode === PERIOD_CODE),
    ).toBe(false);
    expect(
      closed.body.items.every((item: { isOpenForNewCases: boolean }) => !item.isOpenForNewCases),
    ).toBe(true);

    const act2025 = await as('readonly-a').get('/api/v1/tax-periods?framework=ACT_2025');
    expect(act2025.status).toBe(200);
    expect(
      act2025.body.items.some((item: { periodCode: string }) => item.periodCode === PERIOD_CODE),
    ).toBe(false);
    expect(
      act2025.body.items.every(
        (item: { framework: string }) => item.framework === 'ACT_2025',
      ),
    ).toBe(true);

    const unknownFramework = await as('readonly-a').get('/api/v1/tax-periods?framework=ACT_1999');
    expect(unknownFramework.status).toBe(422);
  });

  it('filters cases by the authenticated user assignment slot', async () => {
    const preparer = await as('preparer-a').get('/api/v1/tax-cases?assignedTo=me');
    expect(preparer.status).toBe(200);
    expect(preparer.body.items.map((item: { id: string }) => item.id)).toEqual([caseId]);
    expect(preparer.body.items[0]).toMatchObject({
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
      dueDate: null,
    });

    const wrongSlot = await as('preparer-a').get(
      '/api/v1/tax-cases?assignedTo=me&assignedRole=reviewer',
    );
    expect(wrongSlot.status).toBe(200);
    expect(wrongSlot.body.items).toHaveLength(0);

    const reviewer = await as('reviewer-a').get(
      '/api/v1/tax-cases?assignedTo=me&assignedRole=reviewer',
    );
    expect(reviewer.status).toBe(200);
    expect(reviewer.body.items.map((item: { id: string }) => item.id)).toEqual([caseId]);

    const reviewerAsPreparer = await as('reviewer-a').get(
      '/api/v1/tax-cases?assignedTo=me&assignedRole=preparer',
    );
    expect(reviewerAsPreparer.body.items).toHaveLength(0);

    const outsider = await as('admin-b').get('/api/v1/tax-cases?assignedTo=me');
    expect(outsider.status).toBe(200);
    expect(outsider.body.items).toHaveLength(0);
  });

  it('lists reconciliation run summaries without recomputing or leaking firms', async () => {
    const created = await as('preparer-a')
      .post(`/api/v1/tax-cases/${secondCaseId}/reconciliations`)
      .send({
        reconciliationType: 'FORM16_TDS_VS_TAX_CREDITS',
        sourceA: 'FORM_16',
        sourceB: 'TAX_CREDITS',
      });
    expect(created.status).toBe(201);
    expect(created.body.summary).toMatchObject({ itemCount: 1, matched: 1, mismatches: 0 });

    const listed = await as('readonly-a').get(
      `/api/v1/tax-cases/${secondCaseId}/reconciliations`,
    );
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).toMatchObject({
      id: created.body.id,
      reconciliationType: 'FORM16_TDS_VS_TAX_CREDITS',
      sourceA: 'FORM_16',
      sourceB: 'TAX_CREDITS',
      status: 'COMPLETED',
    });
    expect(listed.body.items[0].summary).toMatchObject({
      itemCount: 1,
      matched: 1,
      mismatches: 0,
    });
    expect(listed.body.items[0].items).toBeUndefined();

    const otherFirm = await as('admin-b').get(
      `/api/v1/tax-cases/${secondCaseId}/reconciliations`,
    );
    expect(otherFirm.status).toBe(404);
  });
});

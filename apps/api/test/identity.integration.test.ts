import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { UnconfiguredFieldProtector, createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api taxpayer identity');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const session = (userId: string, firmId: string, roles: ServerSession['roles'], mfa = false) => ({
  sessionId: `sess-${userId}`,
  userId,
  firmId,
  roles,
  mfaSatisfied: mfa,
  expiresAt: farFuture(),
});

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': session(PREPARER, FIRM_A, ['TAX_PREPARER']),
  'reviewer-a': session(REVIEWER, FIRM_A, ['REVIEWER'], true),
  'readonly-a': session(READ_ONLY, FIRM_A, ['READ_ONLY']),
  'partner-b': session(OUTSIDER, FIRM_B, ['PARTNER'], true),
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

const IDENTITY = {
  firstName: 'Asha',
  surnameOrOrgName: 'Sharma',
  dateOfBirth: '1985-04-12',
  fatherName: 'Ravi Sharma',
  employerCategory: 'OTH',
  address: {
    residenceNo: '12',
    localityOrArea: 'MG Road',
    cityOrTownOrDistrict: 'Bengaluru',
    stateCode: '15',
    countryCode: '91',
    pinCode: '560001',
  },
  mobileCountryCode: '91',
  bankAccounts: [
    {
      ifscCode: 'hdfc0001234',
      bankName: 'Example Bank',
      accountNo: '123456789012',
      accountType: 'SB',
      useForRefund: true,
    },
  ],
};

suite('taxpayer identity against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientId = '';
  let etag = '';

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-identity-test' });
    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer'), ($3,$4,'Reviewer'), ($5,$6,'Read Only'), ($7,$8,'Outsider')`,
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
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'A','A')`, [
        FIRM_A,
      ]);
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
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'B','B')`, [
        FIRM_B,
      ]);
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`,
        [FIRM_B, OUTSIDER],
      );
    });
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

    const created = await request(server)
      .post('/api/v1/clients')
      .set('x-test-session', 'preparer-a')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Identity Client' });
    expect(created.status).toBe(201);
    clientId = created.body.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const as = (key: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', key),
    put: (url: string) => request(server).put(url).set('x-test-session', key),
  });
  const url = () => `/api/v1/clients/${clientId}/taxpayer-identity`;

  it('reports an unrecorded identity with the unrecorded ETag', async () => {
    const response = await as('preparer-a').get(url());
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ clientId, recorded: false, identity: null });
    expect(response.headers.etag).toBe('"unrecorded"');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('records, normalises and returns the identity', async () => {
    const response = await as('preparer-a').put(url()).set('If-Match', '*').send(IDENTITY);
    expect(response.status).toBe(200);
    expect(response.body.recorded).toBe(true);
    expect(response.body.identity.bankAccounts[0].ifscCode).toBe('HDFC0001234');
    etag = response.headers.etag;
    expect(etag).toMatch(/^"\d{4}-/);
  });

  it('stores the identity only as ciphertext', async () => {
    const stored = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ identity_ciphertext: string }>(
        `SELECT identity_ciphertext FROM taxpayer_identities WHERE client_id = $1`,
        [clientId],
      ),
    );
    const text = stored.rows[0]?.identity_ciphertext ?? '';
    expect(text.length).toBeGreaterThan(20);
    for (const secret of ['1985-04-12', '123456789012', 'Ravi Sharma', 'HDFC0001234']) {
      expect(text).not.toContain(secret);
    }
  });

  it('rejects a stale or missing If-Match and refuses to overwrite blindly', async () => {
    expect((await as('preparer-a').put(url()).send(IDENTITY)).status).toBe(422);
    expect((await as('preparer-a').put(url()).set('If-Match', '*').send(IDENTITY)).status).toBe(
      409,
    );
    expect(
      (await as('preparer-a').put(url()).set('If-Match', '"2000-01-01 00:00:00+00"').send(IDENTITY))
        .status,
    ).toBe(412);
    const next = await as('preparer-a')
      .put(url())
      .set('If-Match', etag)
      .send({ ...IDENTITY, fatherName: 'Ravi K Sharma' });
    expect(next.status).toBe(200);
    expect(next.headers.etag).not.toBe(etag);
    expect((await as('preparer-a').put(url()).set('If-Match', etag).send(IDENTITY)).status).toBe(
      412,
    );
    etag = next.headers.etag;
  });

  it('validates input and names the field at fault', async () => {
    const bad = async (patch: Record<string, unknown>, field: string) => {
      const response = await as('preparer-a')
        .put(url())
        .set('If-Match', etag)
        .send({ ...IDENTITY, ...patch });
      expect(response.status).toBe(422);
      expect(JSON.stringify(response.body)).toContain(field);
    };
    await bad({ dateOfBirth: '1985-02-30' }, 'dateOfBirth');
    await bad({ dateOfBirth: '2999-01-01' }, 'dateOfBirth');
    await bad({ employerCategory: 'XYZ' }, 'employerCategory');
    await bad({ address: { ...IDENTITY.address, pinCode: '012345' } }, 'pinCode');
    await bad({ bankAccounts: [{ ...IDENTITY.bankAccounts[0], ifscCode: 'BAD' }] }, 'ifscCode');
    await bad(
      { bankAccounts: [IDENTITY.bankAccounts[0], IDENTITY.bankAccounts[0]] },
      'bankAccounts',
    );
    await bad({ panNumber: 'ABCDE1234F' }, 'panNumber');
  });

  it('is limited to roles that can write client data', async () => {
    expect((await as('readonly-a').get(url())).status).toBe(403);
    expect((await as('reviewer-a').get(url())).status).toBe(403);
    expect((await as('readonly-a').put(url()).set('If-Match', etag).send(IDENTITY)).status).toBe(
      403,
    );
    expect((await request(server).get(url())).status).toBe(401);
  });

  it('audits every write and every read of the identity, without any value', async () => {
    expect((await as('preparer-a').get(url())).status).toBe(200);
    const rows = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{
        action_code: string;
        reason: string | null;
        actor_user_id: string | null;
        before_json: unknown;
        after_json: unknown;
      }>(
        `SELECT action_code, reason, actor_user_id, before_json, after_json
           FROM audit_events
          WHERE entity_type = 'taxpayer_identity' AND entity_id = $1
          ORDER BY occurred_at`,
        [clientId],
      ),
    );
    const codes = rows.rows.map((row) => row.action_code);
    expect(codes).toContain('IDENTITY_RECORDED');
    expect(codes).toContain('IDENTITY_UPDATED');
    expect(codes).toContain('IDENTITY_REVEALED');
    expect(
      rows.rows.filter((row) => row.action_code === 'IDENTITY_REVEALED').map((row) => row.reason),
    ).toContain('IDENTITY_PAGE');
    expect(rows.rows.every((row) => row.actor_user_id === PREPARER)).toBe(true);
    const serialised = JSON.stringify(rows.rows);
    for (const secret of ['1985-04-12', '123456789012', 'Ravi', 'HDFC0001234']) {
      expect(serialised).not.toContain(secret);
    }
  });

  it('reports unavailable protection keys as 503 without naming any key', async () => {
    const unconfigured = await createApp({
      pool,
      sessionResolver: resolver,
      fieldProtector: new UnconfiguredFieldProtector(),
    });
    await unconfigured.init();
    try {
      const response = await request(unconfigured.getHttpServer())
        .put(url())
        .set('x-test-session', 'preparer-a')
        .set('If-Match', etag)
        .send(IDENTITY);
      expect(response.status).toBe(503);
      expect(response.body.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(response.body)).not.toMatch(/FIELD_|key|configured|protector/i);
    } finally {
      await unconfigured.close();
    }
  });

  it('is invisible to another firm', async () => {
    expect((await as('partner-b').get(url())).status).toBe(404);
    expect((await as('partner-b').put(url()).set('If-Match', '*').send(IDENTITY)).status).toBe(404);
  });
});

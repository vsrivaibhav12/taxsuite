import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api taxpayer profile');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const PARTNER_B = randomUUID();

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': {
    sessionId: `sess-profile-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'reviewer-a': {
    sessionId: `sess-profile-reviewer-${run}`,
    userId: REVIEWER,
    firmId: FIRM_A,
    roles: ['REVIEWER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  'readonly-a': {
    sessionId: `sess-profile-readonly-${run}`,
    userId: READ_ONLY,
    firmId: FIRM_A,
    roles: ['READ_ONLY'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'partner-b': {
    sessionId: `sess-profile-partner-${run}`,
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

suite('taxpayer profile API against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientA = '';
  let clientB = '';
  let profileEtag = '';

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
       VALUES ($1,$2,'Profile Preparer A'), ($3,$4,'Profile Reviewer A'),
              ($5,$6,'Profile Read Only A'), ($7,$8,'Profile Partner B')`,
      [
        PREPARER,
        `profile-preparer-${run}@example.test`,
        REVIEWER,
        `profile-reviewer-${run}@example.test`,
        READ_ONLY,
        `profile-readonly-${run}@example.test`,
        PARTNER_B,
        `profile-partner-${run}@example.test`,
      ],
    );

    await seedFirm(FIRM_A, 'Profile Firm A', [
      [PREPARER, 'TAX_PREPARER'],
      [REVIEWER, 'REVIEWER'],
      [READ_ONLY, 'READ_ONLY'],
    ]);
    await seedFirm(FIRM_B, 'Profile Firm B', [[PARTNER_B, 'PARTNER']]);

    clientA = await seedClient(FIRM_A, 'Profile Client A');
    clientB = await seedClient(FIRM_B, 'Profile Client B');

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
      put: (url: string) => request(server).put(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
    };
  }

  const profileUrl = (clientId: string) => `/api/v1/clients/${clientId}/taxpayer-profile`;

  it('requires a server session', async () => {
    const response = await request(server).get(profileUrl(clientA));
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('returns unrecorded defaults without inventing a profile', async () => {
    const response = await as('preparer-a').get(profileUrl(clientA));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      clientId: clientA,
      recorded: false,
      taxpayerCategory: null,
      residentialStatusDefault: null,
      citizenshipCountry: null,
      passportCountry: null,
      representativeAssessee: false,
      profileJson: {},
      verifiedAt: null,
      verifiedBy: null,
      updatedAt: null,
    });
    expect(response.headers.etag).toBe('"unrecorded"');
  });

  it('hides another firm and an unknown client behind 404', async () => {
    const otherFirm = await as('partner-b').get(profileUrl(clientA));
    expect(otherFirm.status).toBe(404);
    expect(otherFirm.body.code).toBe('NOT_FOUND');

    const otherFirmProfile = await as('preparer-a').get(profileUrl(clientB));
    expect(otherFirmProfile.status).toBe(404);

    const unknown = await as('preparer-a').get(profileUrl(randomUUID()));
    expect(unknown.status).toBe(404);
  });

  it('creates the profile on the first write with the unrecorded ETag', async () => {
    const response = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', '"unrecorded"')
      .send({
        taxpayerCategory: ' INDIVIDUAL ',
        residentialStatusDefault: 'RESIDENT',
        citizenshipCountry: 'in',
        passportCountry: 'in',
        representativeAssessee: false,
        profileJson: { occupation: 'Salaried', employer: { category: 'Private' } },
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      clientId: clientA,
      recorded: true,
      taxpayerCategory: 'INDIVIDUAL',
      residentialStatusDefault: 'RESIDENT',
      citizenshipCountry: 'IN',
      passportCountry: 'IN',
      representativeAssessee: false,
      profileJson: { occupation: 'Salaried', employer: { category: 'Private' } },
    });
    expect(response.headers.etag).toMatch(/^".+"$/);
    expect(response.headers.etag).not.toBe('"unrecorded"');
    profileEtag = response.headers.etag;

    const stored = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM taxpayer_profiles WHERE client_id = $1',
        [clientA],
      ),
    );
    expect(stored.rows[0]?.count).toBe('1');
  });

  it('returns the recorded profile with its ETag', async () => {
    const response = await as('readonly-a').get(profileUrl(clientA));
    expect(response.status).toBe(200);
    expect(response.body.recorded).toBe(true);
    expect(response.body.citizenshipCountry).toBe('IN');
    expect(response.headers.etag).toBe(profileEtag);
  });

  it('replaces the profile with the current ETag and resets omitted fields', async () => {
    const response = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ taxpayerCategory: 'HUF', citizenshipCountry: 'us' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      taxpayerCategory: 'HUF',
      citizenshipCountry: 'US',
      residentialStatusDefault: null,
      passportCountry: null,
      representativeAssessee: false,
      profileJson: {},
    });
    expect(response.headers.etag).not.toBe(profileEtag);
    profileEtag = response.headers.etag;
  });

  it('rejects stale, wildcard and missing If-Match on an existing profile', async () => {
    const stale = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', '"2026-01-01T00:00:00+00"')
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe('PRECONDITION_FAILED');

    const wildcard = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', '*')
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(wildcard.status).toBe(422);

    const missing = await as('preparer-a')
      .put(profileUrl(clientA))
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(missing.status).toBe(422);
    expect(missing.body.detail).toMatch(/if-match/i);
  });

  it('rejects identifiers in profileJson and server-managed fields in the body', async () => {
    const pan = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ profileJson: { note: 'PAN ABCDE1234F' } });
    expect(pan.status).toBe(422);
    expect(pan.body.code).toBe('VALIDATION_FAILED');

    const aadhaar = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ profileJson: { aadhaarNumber: '1234 5678 9012' } });
    expect(aadhaar.status).toBe(422);

    const verified = await as('preparer-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ taxpayerCategory: 'INDIVIDUAL', verifiedAt: '2026-11-22T00:00:00Z' });
    expect(verified.status).toBe(422);
  });

  it('enforces client permissions and firm isolation on writes', async () => {
    const readOnly = await as('readonly-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(readOnly.status).toBe(403);
    expect(readOnly.body.code).toBe('FORBIDDEN');

    const reviewer = await as('reviewer-a')
      .put(profileUrl(clientA))
      .set('if-match', profileEtag)
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(reviewer.status).toBe(403);

    const otherFirm = await as('partner-b')
      .put(profileUrl(clientA))
      .set('if-match', '*')
      .send({ taxpayerCategory: 'INDIVIDUAL' });
    expect(otherFirm.status).toBe(404);

    const ownClient = await as('partner-b')
      .put(profileUrl(clientB))
      .set('if-match', '*')
      .send({ taxpayerCategory: 'COMPANY', citizenshipCountry: 'GB' });
    expect(ownClient.status).toBe(200);

    const leak = await as('preparer-a').get(profileUrl(clientB));
    expect(leak.status).toBe(404);

    const untouched = await as('preparer-a').get(profileUrl(clientA));
    expect(untouched.body.recorded).toBe(true);
    expect(untouched.body.taxpayerCategory).toBe('HUF');
  });
});

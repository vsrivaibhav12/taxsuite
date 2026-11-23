import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector, hashToken, type OidcClient } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api auth');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const REALM = 'https://idp.test/realms/taxsuite';
const SUBJECT = `subject-${run}`;
const FIRM = randomUUID();
const USER = randomUUID();

const fakeOidc = {
  discover: async () => ({
    issuer: REALM,
    authorizationEndpoint: 'https://idp.test/authorize',
    tokenEndpoint: 'https://idp.test/token',
    jwksUri: 'https://idp.test/certs',
  }),
  authorizationUrl: async (input: { state: string; nonce: string; codeChallenge: string }) =>
    `https://idp.test/authorize?state=${encodeURIComponent(input.state)}&nonce=${encodeURIComponent(
      input.nonce,
    )}&code_challenge=${input.codeChallenge}`,
  exchangeCode: async (code: string, verifier: string) => {
    if (code !== 'code-1' || verifier.length < 43) throw new Error('unexpected code exchange');
    return { idToken: 'fake-id-token' };
  },
  verifyIdToken: async (idToken: string, nonce: string) => {
    if (idToken !== 'fake-id-token' || nonce.length < 43) throw new Error('unexpected token');
    return { issuer: REALM, subject: SUBJECT, mfaSatisfied: true, claims: {} };
  },
} as unknown as OidcClient;

function cookiesOf(headers: Record<string, unknown>): Record<string, string> {
  const raw = headers['set-cookie'];
  const entries = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const cookies: Record<string, string> = {};
  for (const entry of entries) {
    const pair = entry.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index > 0) cookies[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return cookies;
}

suite('OIDC cookie session flow against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-auth-test' });

    const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls) {
      throw new Error('Auth integration tests must connect as a non-superuser role');
    }

    await pool.query(
      `INSERT INTO app_users (id, email, full_name, oidc_realm, oidc_subject)
       VALUES ($1,$2,'OIDC Preparer',$3,$4)`,
      [USER, `oidc-${run}@example.test`, REALM, SUBJECT],
    );
    await withTenant(pool, FIRM, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm OIDC','Firm OIDC')`,
        [FIRM],
      );
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'TAX_PREPARER')`,
        [FIRM, USER],
      );
    });

    app = await createApp({
      pool,
      oidcClient: fakeOidc,
      oidcRealm: REALM,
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

  async function beginLogin(returnTo?: string) {
    const path = returnTo
      ? `/api/v1/auth/login?returnTo=${encodeURIComponent(returnTo)}`
      : '/api/v1/auth/login';
    const response = await request(server).get(path);
    expect(response.status).toBe(302);
    const authorize = new URL(response.headers.location as string);
    const state = authorize.searchParams.get('state');
    expect(state).toBeTruthy();
    return { response, state: state as string };
  }

  it('runs login, authenticated access, CSRF enforcement and logout', async () => {
    const { response: login, state } = await beginLogin('/clients');
    const loginCookies = cookiesOf(login.headers);
    expect(loginCookies['taxsuite_login']).toBe(state);

    const callback = await request(server)
      .get(`/api/v1/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)
      .set('Cookie', `taxsuite_login=${state}`);
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe('/clients');

    const sessionCookies = cookiesOf(callback.headers);
    const sessionToken = sessionCookies['taxsuite_session'];
    const csrfToken = sessionCookies['taxsuite_csrf'];
    expect(sessionToken).toBeTruthy();
    expect(csrfToken).toBeTruthy();

    const stored = await withTenant(pool, FIRM, (client) =>
      client.query<{ token_hash: string; csrf_hash: string; mfa_satisfied: boolean }>(
        `SELECT token_hash, csrf_hash, mfa_satisfied FROM user_sessions WHERE token_hash = $1`,
        [hashToken(sessionToken ?? '')],
      ),
    );
    expect(stored.rows[0]?.token_hash).toBe(hashToken(sessionToken ?? ''));
    expect(stored.rows[0]?.csrf_hash).toBe(hashToken(csrfToken ?? ''));
    expect(stored.rows[0]?.mfa_satisfied).toBe(true);
    const rawTokenRows = await withTenant(pool, FIRM, (client) =>
      client.query(`SELECT 1 FROM user_sessions WHERE token_hash = $1`, [sessionToken]),
    );
    expect(rawTokenRows.rowCount).toBe(0);

    const cookie = `taxsuite_session=${sessionToken}`;

    const me = await request(server).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      userId: USER,
      firmId: FIRM,
      roles: ['TAX_PREPARER'],
      mfaSatisfied: true,
      mfaRequired: false,
    });

    const withoutCsrf = await request(server)
      .post('/api/v1/clients')
      .set('Cookie', cookie)
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Blocked By CSRF' });
    expect(withoutCsrf.status).toBe(403);
    expect(withoutCsrf.body.detail).toMatch(/csrf/i);

    const created = await request(server)
      .post('/api/v1/clients')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken ?? '')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'OIDC Client' });
    expect(created.status).toBe(201);
    expect(created.body.displayName).toBe('OIDC Client');

    const logout = await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrfToken ?? '')
      .send({});
    expect(logout.status).toBe(200);
    expect(logout.body.revoked).toBe(true);

    const afterLogout = await request(server).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(afterLogout.status).toBe(401);
  });

  it('describes an MFA-pending session while still refusing other endpoints', async () => {
    const reviewer = randomUUID();
    const token = randomBytes(32).toString('hex');
    await pool.query(
      `INSERT INTO app_users (id, email, full_name, oidc_realm, oidc_subject)
       VALUES ($1,$2,'OIDC Pending Reviewer',$3,$4)`,
      [reviewer, `pending-reviewer-${run}@example.test`, REALM, `pending-${SUBJECT}`],
    );
    await withTenant(pool, FIRM, async (client) => {
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'REVIEWER')`,
        [FIRM, reviewer],
      );
      await client.query(
        `INSERT INTO user_sessions
           (user_id, firm_id, token_hash, csrf_hash, idp_subject, idp_realm, mfa_satisfied, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,false, now() + interval '1 hour')`,
        [reviewer, FIRM, hashToken(token), hashToken(`${token}-csrf`), `pending-${SUBJECT}`, REALM],
      );
    });

    const cookie = `taxsuite_session=${token}`;
    const me = await request(server).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      userId: reviewer,
      roles: ['REVIEWER'],
      mfaSatisfied: false,
      mfaRequired: true,
    });

    const clients = await request(server).get('/api/v1/clients').set('Cookie', cookie);
    expect(clients.status).toBe(403);
    expect(clients.body.detail).toMatch(/multi-factor/i);
  });

  it('rejects a callback whose state cookie does not match', async () => {
    const { state } = await beginLogin();
    const response = await request(server)
      .get(`/api/v1/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)
      .set('Cookie', 'taxsuite_login=other-state');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('consumes the login state only once', async () => {
    const { state } = await beginLogin();
    const callbackUrl = `/api/v1/auth/callback?code=code-1&state=${encodeURIComponent(state)}`;
    const first = await request(server).get(callbackUrl).set('Cookie', `taxsuite_login=${state}`);
    expect(first.status).toBe(302);

    const replay = await request(server).get(callbackUrl).set('Cookie', `taxsuite_login=${state}`);
    expect(replay.status).toBe(401);
  });

  it('redirects a provider-denied login to the configured sign-in page', async () => {
    process.env.LOGIN_PAGE_URL = 'http://127.0.0.1:3000/sign-in';
    const configured = await createApp({ pool, oidcClient: fakeOidc, oidcRealm: REALM });
    await configured.init();
    try {
      const response = await request(configured.getHttpServer()).get(
        '/api/v1/auth/callback?error=access_denied',
      );
      expect(response.status).toBe(302);
      const location = new URL(response.headers.location as string);
      expect(`${location.origin}${location.pathname}`).toBe('http://127.0.0.1:3000/sign-in');
      expect(location.searchParams.get('error')).toBe('access_denied');
    } finally {
      delete process.env.LOGIN_PAGE_URL;
      await configured.close();
    }
  });

  it('does not provision an unknown subject', async () => {
    const outsider = {
      ...fakeOidc,
      verifyIdToken: async () => ({
        issuer: REALM,
        subject: 'unknown-subject',
        mfaSatisfied: true,
        claims: {},
      }),
    } as unknown as OidcClient;
    const isolated = await createApp({ pool, oidcClient: outsider, oidcRealm: REALM });
    await isolated.init();
    try {
      const response = await request(isolated.getHttpServer()).get('/api/v1/auth/login');
      const state = new URL(response.headers.location as string).searchParams.get('state') ?? '';
      const callback = await request(isolated.getHttpServer())
        .get(`/api/v1/auth/callback?code=code-1&state=${encodeURIComponent(state)}`)
        .set('Cookie', `taxsuite_login=${state}`);
      expect(callback.status).toBe(403);
      expect(callback.body.code).toBe('FORBIDDEN');
    } finally {
      await isolated.close();
    }
  });
});

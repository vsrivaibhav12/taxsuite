import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api firm members');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const AUDITOR = randomUUID();
const PARTNER_B = randomUUID();

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

function session(key: string, userId: string, firmId: string, roles: ServerSession['roles']) {
  return {
    sessionId: `sess-members-${key}-${run}`,
    userId,
    firmId,
    roles,
    mfaSatisfied: false,
    expiresAt: farFuture(),
  } satisfies ServerSession;
}

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': session('preparer-a', PREPARER, FIRM_A, ['TAX_PREPARER']),
  'reviewer-a': { ...session('reviewer-a', REVIEWER, FIRM_A, ['REVIEWER']), mfaSatisfied: true },
  'readonly-a': session('readonly-a', READ_ONLY, FIRM_A, ['READ_ONLY']),
  'auditor-a': session('auditor-a', AUDITOR, FIRM_A, ['AUDITOR']),
  'partner-b': { ...session('partner-b', PARTNER_B, FIRM_B, ['PARTNER']), mfaSatisfied: true },
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('firm member directory API against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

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
       VALUES ($1,$2,'Members Preparer A'), ($3,$4,'Members Reviewer A'),
              ($5,$6,'Members Read Only A'), ($7,$8,'Members Auditor A'),
              ($9,$10,'Members Partner B')`,
      [
        PREPARER,
        `members-preparer-${run}@example.test`,
        REVIEWER,
        `members-reviewer-${run}@example.test`,
        READ_ONLY,
        `members-readonly-${run}@example.test`,
        AUDITOR,
        `members-auditor-${run}@example.test`,
        PARTNER_B,
        `members-partner-${run}@example.test`,
      ],
    );

    await seedFirm(FIRM_A, 'Members Firm A', [
      [PREPARER, 'TAX_PREPARER'],
      [REVIEWER, 'REVIEWER'],
      [READ_ONLY, 'READ_ONLY'],
      [AUDITOR, 'AUDITOR'],
    ]);
    await seedFirm(FIRM_B, 'Members Firm B', [[PARTNER_B, 'PARTNER']]);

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

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
    };
  }

  it('requires a server session', async () => {
    const response = await request(server).get('/api/v1/firm-members');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('lists only the caller firm with names and roles, no contact details', async () => {
    const response = await as('preparer-a').get('/api/v1/firm-members');
    expect(response.status).toBe(200);
    const items = response.body.items as Array<Record<string, unknown>>;
    expect(items.map((item) => item.displayName)).toEqual([
      'Members Auditor A',
      'Members Preparer A',
      'Members Read Only A',
      'Members Reviewer A',
    ]);
    expect(items.map((item) => item.role)).toEqual([
      'AUDITOR',
      'TAX_PREPARER',
      'READ_ONLY',
      'REVIEWER',
    ]);
    for (const item of items) {
      expect(item).not.toHaveProperty('email');
      expect(item).not.toHaveProperty('firmId');
      expect(item).not.toHaveProperty('passwordHash');
    }
  });

  it('never exposes another firm to a partner of a different firm', async () => {
    const response = await as('partner-b').get('/api/v1/firm-members');
    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([
      expect.objectContaining({ displayName: 'Members Partner B', role: 'PARTNER' }),
    ]);
  });

  it('hides deactivated memberships and users', async () => {
    await withTenant(pool, FIRM_A, (client) =>
      client.query(`UPDATE firm_memberships SET is_active = FALSE WHERE user_id = $1`, [READ_ONLY]),
    );
    await pool.query(`UPDATE app_users SET is_active = FALSE WHERE id = $1`, [AUDITOR]);

    const response = await as('preparer-a').get('/api/v1/firm-members');
    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { displayName: string }) => item.displayName)).toEqual([
      'Members Preparer A',
      'Members Reviewer A',
    ]);
  });

  it('allows read-only and reviewer roles to read the directory', async () => {
    const reviewer = await as('reviewer-a').get('/api/v1/firm-members');
    expect(reviewer.status).toBe(200);
    const readonly = await as('readonly-a').get('/api/v1/firm-members');
    expect(readonly.status).toBe(200);
  });
});

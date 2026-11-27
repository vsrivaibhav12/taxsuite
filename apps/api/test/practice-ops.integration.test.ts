import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api practice ops');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const ADMIN_A = randomUUID();
const PREPARER_A = randomUUID();
const PARTNER_A = randomUUID();
const READONLY_A = randomUUID();
const OUTSIDER_B = randomUUID();
const PERIOD_CODE = `FY2025-26-OPS-${run}`;

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  'admin-a': {
    sessionId: `sess-admin-${run}`,
    userId: ADMIN_A,
    firmId: FIRM_A,
    roles: ['ADMIN'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  'preparer-a': {
    sessionId: `sess-preparer-${run}`,
    userId: PREPARER_A,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'readonly-a': {
    sessionId: `sess-readonly-${run}`,
    userId: READONLY_A,
    firmId: FIRM_A,
    roles: ['READ_ONLY'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  'partner-b': {
    sessionId: `sess-outsider-${run}`,
    userId: OUTSIDER_B,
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

suite('practice ops against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientId = '';
  let caseId = '';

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
       VALUES ($1,$2,'Admin A'), ($3,$4,'Preparer A'), ($5,$6,'Partner A'),
              ($7,$8,'Read Only A'), ($9,$10,'Outsider B')`,
      [
        ADMIN_A,
        `admin-ops-${run}@example.test`,
        PREPARER_A,
        `preparer-ops-${run}@example.test`,
        PARTNER_A,
        `partner-ops-${run}@example.test`,
        READONLY_A,
        `readonly-ops-${run}@example.test`,
        OUTSIDER_B,
        `outsider-ops-${run}@example.test`,
      ],
    );

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A OPS','Firm A OPS')`,
        [FIRM_A],
      );
      for (const [userId, roleCode] of [
        [ADMIN_A, 'ADMIN'],
        [PREPARER_A, 'TAX_PREPARER'],
        [PARTNER_A, 'PARTNER'],
        [READONLY_A, 'READ_ONLY'],
      ] as Array<[string, string]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM_A, userId, roleCode],
        );
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B OPS','Firm B OPS')`,
        [FIRM_B],
      );
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`,
        [FIRM_B, OUTSIDER_B],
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
      fieldProtector: createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      }),
    });
    await app.init();
    server = app.getHttpServer();

    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Ops Synthetic Client', pan: 'ABCDE1234F' });
    expect(client.status).toBe(201);
    clientId = client.body.id;

    const taxCase = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER_A,
      assignedReviewerId: PARTNER_A,
    });
    expect(taxCase.status).toBe(201);
    caseId = taxCase.body.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      patch: (url: string) => request(server).patch(url).set('x-test-session', roleKey),
      delete: (url: string) => request(server).delete(url).set('x-test-session', roleKey),
    };
  }

  describe('authentication and RBAC', () => {
    it('rejects unauthenticated reads and non-admin writes', async () => {
      const unauth = await request(server).get('/api/v1/practice-ops/billing-engagements');
      expect(unauth.status).toBe(401);

      const readOnlyRead = await as('readonly-a').get('/api/v1/practice-ops/billing-engagements');
      expect(readOnlyRead.status).toBe(200);

      const readOnlyWrite = await as('readonly-a')
        .post('/api/v1/practice-ops/billing-engagements')
        .send({ clientId, engagementScope: 'ITR filing' });
      expect(readOnlyWrite.status).toBe(403);

      const preparerWrite = await as('preparer-a')
        .post('/api/v1/practice-ops/billing-engagements')
        .send({ clientId, engagementScope: 'ITR filing' });
      expect(preparerWrite.status).toBe(403);
    });
  });

  describe('billing engagements', () => {
    let engagementId = '';
    let etag = '';

    it('creates an engagement with an exact derived outstanding and an ETag', async () => {
      const created = await as('admin-a').post('/api/v1/practice-ops/billing-engagements').send({
        clientId,
        caseId,
        engagementScope: 'ITR-2 filing + 3CD',
        invoiceReference: `INV-${run}`,
        quotedAmount: '999999999999.99',
        billedAmount: '999999999999.99',
        collectedAmount: '0.01',
        status: 'BILLED',
      });
      expect(created.status).toBe(201);
      expect(created.headers.etag).toBe('"1"');
      expect(created.body.outstandingAmount).toBe('999999999999.98');
      expect(created.body.panMasked).toBe('******234F');
      expect(created.body).not.toHaveProperty('pan');
      engagementId = created.body.id;
      etag = created.headers.etag;
    });

    it('rejects collected greater than billed', async () => {
      const refused = await as('admin-a').post('/api/v1/practice-ops/billing-engagements').send({
        clientId,
        engagementScope: 'ITR filing',
        billedAmount: '100.00',
        collectedAmount: '100.01',
      });
      expect(refused.status).toBe(422);
    });

    it('updates with If-Match and answers 412 on a stale version', async () => {
      const stale = await as('admin-a')
        .patch(`/api/v1/practice-ops/billing-engagements/${engagementId}`)
        .set('if-match', '"99"')
        .send({ status: 'PARTIALLY_COLLECTED' });
      expect(stale.status).toBe(412);

      const updated = await as('admin-a')
        .patch(`/api/v1/practice-ops/billing-engagements/${engagementId}`)
        .set('if-match', etag)
        .send({ status: 'PARTIALLY_COLLECTED', collectedAmount: '500000000000.00' });
      expect(updated.status).toBe(200);
      expect(updated.headers.etag).toBe('"2"');
      expect(updated.body.outstandingAmount).toBe('499999999999.99');

      const missing = await as('admin-a')
        .patch(`/api/v1/practice-ops/billing-engagements/${engagementId}`)
        .send({ status: 'COLLECTED' });
      expect(missing.status).toBe(422);
    });

    it('appends audit rows for create and update', async () => {
      const { rows } = await withTenant(pool, FIRM_A, (client) =>
        client.query<{ action_code: string }>(
          `SELECT action_code FROM audit_events
            WHERE firm_id = $1 AND entity_type = 'billing_engagement' AND entity_id = $2
            ORDER BY occurred_at`,
          [FIRM_A, engagementId],
        ),
      );
      expect(rows.map((row) => row.action_code)).toEqual(
        expect.arrayContaining(['CREATE', 'UPDATE']),
      );
    });

    it('isolates firms: another firm sees neither the list entry nor the record', async () => {
      const list = await as('partner-b').get('/api/v1/practice-ops/billing-engagements');
      expect(list.status).toBe(200);
      expect(
        (list.body.items as Array<{ id: string }>).some((item) => item.id === engagementId),
      ).toBe(false);

      const direct = await as('partner-b').get(
        `/api/v1/practice-ops/billing-engagements/${engagementId}`,
      );
      expect(direct.status).toBe(404);
    });

    it('masks PANs in the firm-wide list', async () => {
      const list = await as('readonly-a').get('/api/v1/practice-ops/billing-engagements');
      expect(list.status).toBe(200);
      const body = JSON.stringify(list.body);
      expect(body).not.toMatch(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/);
      expect(body).toContain('******234F');
    });
  });

  describe('filing register read model', () => {
    beforeAll(async () => {
      // Minimal chain: snapshot -> run -> package -> manual filing record.
      const hash = 'd'.repeat(64);
      await withTenant(pool, FIRM_A, async (client) => {
        const snapshot = await client.query<{ id: string }>(
          `INSERT INTO input_snapshots (firm_id, tax_case_id, snapshot_version, payload_json, sha256_hex, created_by)
           VALUES ($1,$2,1,'{}'::jsonb,$3,$4) RETURNING id`,
          [FIRM_A, caseId, hash, PREPARER_A],
        );
        const runRow = await client.query<{ id: string }>(
          `INSERT INTO calculation_runs (
             tax_case_id, rule_release_id, release_code, release_sha256, release_kind,
             result_status, engine_version, computation_mode, snapshot_id, snapshot_sha256,
             framework, period_code, run_sequence, request_key, computed_at,
             input_snapshot, input_sha256, output_snapshot, output_sha256,
             computation_status, created_by
           ) VALUES (
             $1, NULL, $2, $3, 'ENGINEERING_TEST',
             'NOT_A_TAX_RESULT', '0.1.0', 'FINAL', $4, $3,
             'ACT_1961', $5, 1, $3, now(),
             '{}'::jsonb, $3, '{}'::jsonb, $3,
             'SUCCEEDED', $6
           ) RETURNING id`,
          [caseId, `OPS-TEST-${run}`, hash, snapshot.rows[0]!.id, PERIOD_CODE, PREPARER_A],
        );
        const pkg = await client.query<{ id: string }>(
          `INSERT INTO return_packages (
             tax_case_id, calculation_run_id, package_version, package_kind, form_code,
             adapter_version, schema_pin_id, schema_version, schema_sha256,
             schema_approval_status, calculation_output_sha256, result_status,
             payload_sha256, payload_ciphertext, key_id, mapping,
             validation_issue_count, identity_included, validation_status, created_by
           ) VALUES (
             $1, $2, 1, 'REVIEW_DRAFT', 'ITR-1',
             '0.1.0-candidate', 'CANDIDATE-ITR1', 'V1.1', $3,
             'CANDIDATE', $4, 'NOT_A_TAX_RESULT',
             $4, 'x', 'test-key', '[]'::jsonb,
             0, TRUE, 'NOT_RUN', $5
           ) RETURNING id`,
          [caseId, runRow.rows[0]!.id, 'e'.repeat(64), hash, PREPARER_A],
        );
        await client.query(
          `INSERT INTO filing_records (
             return_package_id, filing_mode, filing_status, portal_acknowledgement_number,
             submitted_at, verified_at, recorded_by
           ) VALUES ($1, 'MANUAL_PORTAL', 'VERIFIED', $2, now(), now(), $3)`,
          [pkg.rows[0]!.id, `ACK-${run}`, PREPARER_A],
        );
      });
    });

    it('joins filing records with package, case and client, PAN masked', async () => {
      const register = await as('readonly-a').get('/api/v1/practice-ops/filing-register');
      expect(register.status).toBe(200);
      const row = (register.body.items as Array<Record<string, unknown>>).find(
        (item) => item.acknowledgementNumber === `ACK-${run}`,
      );
      expect(row).toBeDefined();
      expect(row).toMatchObject({
        clientName: 'Ops Synthetic Client',
        panMasked: '******234F',
        formCode: 'ITR-1',
        filingStatus: 'VERIFIED',
      });
      expect(JSON.stringify(register.body)).not.toMatch(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/);
    });

    it('shows nothing to another firm', async () => {
      const register = await as('partner-b').get('/api/v1/practice-ops/filing-register');
      expect(register.status).toBe(200);
      expect(
        (register.body.items as Array<{ acknowledgementNumber: string | null }>).some(
          (item) => item.acknowledgementNumber === `ACK-${run}`,
        ),
      ).toBe(false);
    });
  });

  describe('UDIN register', () => {
    it('records a UDIN for a partner member and lists it', async () => {
      const created = await as('admin-a').post('/api/v1/practice-ops/udin-entries').send({
        clientId,
        caseId,
        udin: `UDIN${run.toUpperCase()}12345`,
        auditForm: 'FORM_3CB',
        signedOn: '2026-09-30',
        partnerUserId: PARTNER_A,
      });
      expect(created.status).toBe(201);
      expect(created.headers.etag).toBe('"1"');
      expect(created.body.partnerName).toBe('Partner A');

      const list = await as('readonly-a').get('/api/v1/practice-ops/udin-entries');
      expect(list.status).toBe(200);
      expect(
        (list.body.items as Array<{ id: string }>).some((item) => item.id === created.body.id),
      ).toBe(true);
    });

    it('rejects a signing user who is not a partner member', async () => {
      const refused = await as('admin-a').post('/api/v1/practice-ops/udin-entries').send({
        clientId,
        udin: `UDIN${run.toUpperCase()}99999`,
        auditForm: 'FORM_3CD',
        signedOn: '2026-09-30',
        partnerUserId: PREPARER_A,
      });
      expect(refused.status).toBe(422);
    });

    it('answers 412 on a stale UDIN correction', async () => {
      const created = await as('admin-a').post('/api/v1/practice-ops/udin-entries').send({
        clientId,
        udin: `UDIN${run.toUpperCase()}55555`,
        auditForm: 'FORM_3CA',
        signedOn: '2026-10-15',
        partnerUserId: PARTNER_A,
      });
      expect(created.status).toBe(201);
      const stale = await as('admin-a')
        .patch(`/api/v1/practice-ops/udin-entries/${created.body.id}`)
        .set('if-match', '"7"')
        .send({ signedOn: '2026-10-16' });
      expect(stale.status).toBe(412);
    });
  });
});

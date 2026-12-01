import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sha256Canonical } from '@taxsuite/application';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector, type SensitiveFieldProtector } from '@taxsuite/security';
import { CANDIDATE_ITR1_SCHEMA_V1_1 } from '@taxsuite/validation';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';
import { buildSchemaValidItr1Payload } from './itr1-valid-payload.js';

const connectionString = requireAppDatabaseUrl('api express mode');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const ADMIN = randomUUID();
const PARTNER_A = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-X-${run}`;
const DRAFT_PAN = `ABCDE${String(Math.floor(1000 + Math.random() * 9000))}F`;
const DRAFT_IDENTITY = {
  firstName: 'Asha',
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
      ifscCode: 'HDFC0001234',
      bankName: 'Example Bank',
      accountNo: '123456789012',
      accountType: 'SB',
      useForRefund: true,
    },
  ],
};

const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const session = (id: string, userId: string, roles: ServerSession['roles'], mfa: boolean, firmId = FIRM_A) =>
  ({ sessionId: `sess-${id}-${run}`, userId, firmId, roles, mfaSatisfied: mfa, expiresAt: farFuture() }) as ServerSession;
const SESSIONS: Record<string, ServerSession> = {
  preparer: session('preparer', PREPARER, ['TAX_PREPARER'], false),
  reviewer: session('reviewer', REVIEWER, ['REVIEWER'], true),
  admin: session('admin', ADMIN, ['ADMIN'], true),
  partner: session('partner', PARTNER_A, ['PARTNER'], true),
  outsider: session('outsider', OUTSIDER, ['PARTNER'], true, FIRM_B),
};
const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('Express Mode policy and sign-off against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let protector: SensitiveFieldProtector;
  let caseId = '';
  let packageId = '';
  let payloadHash = '';
  let ruleReleaseId = '';
  let formSchemaReleaseId = '';
  let adapterReleaseId = '';
  let statutoryRunId = '';
  let encryptedPayload = '';

  const as = (key: string) => ({
    get: (url: string) => request(server).get(url).set('x-test-session', key),
    post: (url: string) => request(server).post(url).set('x-test-session', key),
    patch: (url: string) => request(server).patch(url).set('x-test-session', key),
    put: (url: string) => request(server).put(url).set('x-test-session', key),
  });
  const POLICY = '/api/v1/firm-settings/express-mode';
  const pkgUrl = (suffix: string) => `/api/v1/return-packages/${packageId}/${suffix}`;

  async function setPolicy(version: number, body: Record<string, unknown>) {
    return as('admin').patch(POLICY).set('if-match', `"${version}"`).send(body);
  }
  async function reasonCodes(role: string): Promise<string[]> {
    const res = await as(role).get(pkgUrl('express-eligibility'));
    expect(res.status).toBe(200);
    return res.body.reasons.map((reason: { code: string }) => reason.code);
  }
  async function auditCount(action: string): Promise<number> {
    const rows = await withTenant(pool, FIRM_A, (client) =>
      client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM audit_events WHERE firm_id = $1 AND action_code = $2`,
        [FIRM_A, action],
      ),
    );
    return Number(rows.rows[0]?.n);
  }

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-express-test' });
    protector = createFieldProtector({ encryptionKey: randomBytes(32), fingerprintKey: randomBytes(32) });

    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer'), ($3,$4,'Reviewer'), ($5,$6,'Admin'), ($7,$8,'Partner A'), ($9,$10,'Outsider')`,
      [
        PREPARER, `x-prep-${run}@example.test`,
        REVIEWER, `x-rev-${run}@example.test`,
        ADMIN, `x-admin-${run}@example.test`,
        PARTNER_A, `x-partner-${run}@example.test`,
        OUTSIDER, `x-out-${run}@example.test`,
      ],
    );
    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Express A','Express A')`, [FIRM_A]);
      for (const [userId, role] of [
        [PREPARER, 'TAX_PREPARER'],
        [REVIEWER, 'REVIEWER'],
        [ADMIN, 'ADMIN'],
        [PARTNER_A, 'PARTNER'],
      ]) {
        await client.query(`INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`, [FIRM_A, userId, role]);
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Express B','Express B')`, [FIRM_B]);
      await client.query(`INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`, [FIRM_B, OUTSIDER]);
    });
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );

    app = await createApp({ pool, sessionResolver: resolver, fieldProtector: protector });
    await app.init();
    server = app.getHttpServer();

    const clientRes = await as('preparer').post('/api/v1/clients').send({
      clientKind: 'INDIVIDUAL',
      displayName: 'Express Client',
      legalName: 'Sharma',
      pan: DRAFT_PAN,
      email: 'asha@example.test',
      mobile: '+91 98765 43210',
    });
    expect(clientRes.status).toBe(201);
    expect(
      (await as('preparer').put(`/api/v1/clients/${clientRes.body.id}/taxpayer-identity`).set('If-Match', '*').send(DRAFT_IDENTITY)).status,
    ).toBe(200);
    const caseRes = await as('preparer').post('/api/v1/tax-cases').send({
      clientId: clientRes.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(caseRes.status).toBe(201);
    caseId = caseRes.body.id;

    await withTenant(pool, FIRM_A, async (client) => {
      for (const [code, value, type] of [
        ['SALARY_TAXABLE', '1500000.00', 'MONEY'],
        ['TDS_DEDUCTED', '100000.00', 'MONEY'],
        ['ITR_DUE_DATE', '2026-07-31', 'DATE'],
        ['ITR_FILING_DATE', '2026-07-31', 'DATE'],
      ]) {
        await client.query(
          `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status, confirmed_by, confirmed_at, created_by)
           VALUES ($1,$2,to_jsonb($3::text),$4,'CONFIRMED',$5,now(),$5)`,
          [caseId, code, value, type, PREPARER],
        );
      }
    });
    await as('preparer').post(`/api/v1/tax-cases/${caseId}/income-items`).send({
      headCode: 'SALARY',
      sourceName: 'Example Analytics Pvt Ltd',
      grossAmount: '1500000.00',
      exemptAmount: '0.00',
      details: { employerName: 'Example Analytics Pvt Ltd', professionalTax: '2400.00' },
    });
    await as('preparer').post(`/api/v1/tax-cases/${caseId}/tax-credits`).send({
      creditType: 'TDS',
      deductorOrBank: 'Example Analytics Pvt Ltd',
      amountClaimed: '100000.00',
    });
    await as('preparer')
      .post(`/api/v1/tax-cases/${caseId}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' });
    const snapshotRes = await as('preparer').post(`/api/v1/tax-cases/${caseId}/input-snapshots`);
    expect(snapshotRes.status).toBe(201);
    const snapshotId = snapshotRes.body.id as string;

    let etag = '"1"';
    for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
      const res = await as('preparer').patch(`/api/v1/tax-cases/${caseId}`).set('if-match', etag).send({ status });
      expect(res.status).toBe(200);
      etag = res.headers.etag as string;
    }

    const payload = buildSchemaValidItr1Payload(DRAFT_PAN);
    payloadHash = sha256Canonical(payload);
    encryptedPayload = protector.protect(JSON.stringify(payload)).ciphertext;

    ruleReleaseId = (
      await pool.query<{ id: string }>(
        `INSERT INTO rule_releases (release_code, framework, release_status, income_period_start, effective_from,
                                    engine_compatibility, approved_by, approved_at)
         VALUES ($1,'ACT_1961','APPROVED', DATE '2025-04-01', DATE '2025-04-01','*',$2, now()) RETURNING id`,
        [`STATUTORY-X-${run}`, PARTNER_A],
      )
    ).rows[0]?.id as string;
    formSchemaReleaseId = (
      await pool.query<{ id: string }>(
        `INSERT INTO form_schema_releases (framework, tax_period_code, form_code, utility_version, schema_version,
                                           schema_dialect, schema_object_key, schema_sha256, official_source_url,
                                           downloaded_at, is_approved, approved_by, approved_at)
         VALUES ('ACT_1961',$1,'ITR-1','1.2.5','V1.1','draft-04','schemas/ITR-1_2026_Main_V1.1.json',$2,
                 'https://www.incometax.gov.in/test', now(), TRUE, $3, now()) RETURNING id`,
        [PERIOD_CODE, CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256, PARTNER_A],
      )
    ).rows[0]?.id as string;
    adapterReleaseId = (
      await pool.query<{ id: string }>(
        `INSERT INTO adapter_releases (form_schema_release_id, adapter_version, package_version,
                                       supported_engine_version, status, approved_by, approved_at)
         VALUES ($1,'1.0.0','1.0.0','0.1.0','APPROVED',$2, now()) RETURNING id`,
        [formSchemaReleaseId, PARTNER_A],
      )
    ).rows[0]?.id as string;

    await withTenant(pool, FIRM_A, async (client) => {
      const runRow = await client.query<{ id: string }>(
        `INSERT INTO calculation_runs (
           tax_case_id, rule_release_id, release_code, release_sha256, release_kind,
           result_status, engine_version, computation_mode, snapshot_id, snapshot_sha256,
           framework, period_code, run_sequence, request_key, computed_at,
           input_snapshot, input_sha256, output_snapshot, output_sha256, computation_status, created_by
         ) VALUES ($1,$2,$3,$4,'STATUTORY','STATUTORY','0.1.0','FINAL',$5,$4,'ACT_1961',$6,2,$4, now(),
                   '{}'::jsonb,$4,$7::jsonb,$4,'SUCCEEDED',$8) RETURNING id`,
        [
          caseId, ruleReleaseId, `STATUTORY-X-${run}`, 'c'.repeat(64), snapshotId, PERIOD_CODE,
          JSON.stringify({ output: { totalIncome: '1425000.00', incomeByHead: { SALARY: '1425000.00' } } }),
          PREPARER,
        ],
      );
      statutoryRunId = runRow.rows[0]?.id as string;
    });
    packageId = await insertPackage('ITR-1', 2);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function insertPackage(formCode: string, version: number): Promise<string> {
    return withTenant(pool, FIRM_A, async (client) => {
      const row = await client.query<{ id: string }>(
        `INSERT INTO return_packages (
           tax_case_id, calculation_run_id, form_schema_release_id, adapter_release_id,
           package_version, package_kind, form_code, adapter_version, schema_pin_id,
           schema_version, schema_sha256, schema_approval_status, calculation_output_sha256,
           result_status, payload_sha256, payload_ciphertext, key_id, mapping,
           validation_issue_count, identity_included, validation_status, created_by
         ) VALUES ($1,$2,$3,$4,$5,'FILING_PACKAGE',$6,'1.0.0',$7,'V1.1',$8,'APPROVED',$9,
                   'STATUTORY',$10,$11,$12,'[]'::jsonb,0,TRUE,'NOT_RUN',$13) RETURNING id`,
        [
          caseId, statutoryRunId, formSchemaReleaseId, adapterReleaseId, version, formCode,
          CANDIDATE_ITR1_SCHEMA_V1_1.schemaReleaseId, CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256,
          'c'.repeat(64), payloadHash, encryptedPayload, protector.keyId, PARTNER_A,
        ],
      );
      return row.rows[0]?.id as string;
    });
  }

  describe('firm policy', () => {
    it('is off by default and readable by any signed-in member of the firm only', async () => {
      const res = await as('preparer').get(POLICY);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ expressModeEnabled: false, expressIncomeLimit: null, version: 0, persisted: false });
      expect((await request(server).get(POLICY)).status).toBe(401);
    });

    it('refuses edits from a preparer and a reviewer, allows ADMIN and PARTNER, and audits', async () => {
      for (const role of ['preparer', 'reviewer']) {
        expect((await as(role).patch(POLICY).set('if-match', '"0"').send({ expressModeEnabled: false })).status).toBe(403);
      }
      expect((await setPolicy(0, { expressModeEnabled: true })).status).toBe(422);
      expect((await as('admin').patch(POLICY).send({ expressIncomeLimit: '100' })).status).toBe(422);
      expect((await setPolicy(0, { expressIncomeLimit: '-1' })).status).toBe(422);

      const saved = await setPolicy(0, { expressModeEnabled: true, expressIncomeLimit: '1000000' });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ expressModeEnabled: true, expressIncomeLimit: '1000000.00', version: 1, persisted: true });
      expect(saved.headers.etag).toBe('"1"');
      expect((await setPolicy(0, { expressIncomeLimit: '5' })).status).toBe(412);
      expect(await auditCount('EXPRESS_POLICY_UPDATED')).toBe(1);

      const partner = await as('partner').patch(POLICY).set('if-match', '"1"').send({ expressIncomeLimit: '1000000' });
      expect(partner.status).toBe(200);
    });

    it('does not leak across firms', async () => {
      const res = await as('outsider').get(POLICY);
      expect(res.body).toMatchObject({ expressModeEnabled: false, persisted: false });
    });
  });

  describe('refusals keep the strict flow', () => {
    it('refuses income at or over the firm limit and records the refusal', async () => {
      expect(await reasonCodes('reviewer')).toContain('INCOME_OVER_LIMIT');
      const before = await auditCount('PACKAGE_EXPRESS_REFUSED');
      const res = await as('reviewer').post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash });
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain('INCOME_OVER_LIMIT');
      expect(await auditCount('PACKAGE_EXPRESS_REFUSED')).toBe(before + 1);
      // Nothing was signed off.
      expect((await as('reviewer').get(`/api/v1/return-packages/${packageId}`)).body.approvalStatus).toBe('PENDING');
    });

    it('refuses ADMIN and preparer roles outright', async () => {
      await setPolicy(2, { expressIncomeLimit: '2000000' });
      for (const role of ['admin', 'preparer']) {
        expect((await as(role).post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash })).status).toBe(403);
      }
    });

    it('refuses the package preparer even when they hold an approver role', async () => {
      const res = await as('partner').post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash });
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain('ACTOR_IS_PREPARER');
    });

    it('requires the payload hash and refuses a mismatch', async () => {
      expect((await as('reviewer').post(pkgUrl('express-approve')).send({})).status).toBe(422);
      const mismatch = await as('reviewer').post(pkgUrl('express-approve')).send({ payloadSha256: 'd'.repeat(64) });
      expect(mismatch.status).toBe(409);
      expect(mismatch.body.detail).toMatch(/hash/i);
      expect((await as('reviewer').get(`/api/v1/return-packages/${packageId}`)).body.approvalStatus).toBe('PENDING');
    });

    it('refuses while a reconciliation difference is escalated', async () => {
      await withTenant(pool, FIRM_A, async (client) => {
        const runRow = await client.query<{ id: string }>(
          `INSERT INTO reconciliation_runs (tax_case_id, reconciliation_type, source_a, source_b, status, created_by)
           VALUES ($1,'AIS_VS_BOOKS','AIS','BOOKS','COMPLETED',$2) RETURNING id`,
          [caseId, PREPARER],
        );
        await client.query(
          `INSERT INTO reconciliation_items (reconciliation_run_id, match_status, resolution_code)
           VALUES ($1,'MISMATCHED','ESCALATED')`,
          [runRow.rows[0]?.id],
        );
      });
      expect(await reasonCodes('reviewer')).toContain('RECONCILIATION_OPEN');
      expect((await as('reviewer').post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash })).status).toBe(409);
      await withTenant(pool, FIRM_A, (client) =>
        client.query(`UPDATE reconciliation_items SET resolution_code = 'ACCEPTED' WHERE match_status = 'MISMATCHED'`),
      );
      expect(await reasonCodes('reviewer')).not.toContain('RECONCILIATION_OPEN');
    });

    it('refuses when the policy is switched off', async () => {
      await setPolicy(3, { expressModeEnabled: false });
      expect(await reasonCodes('reviewer')).toContain('POLICY_DISABLED');
      expect((await as('reviewer').post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash })).status).toBe(409);
      await setPolicy(4, { expressModeEnabled: true });
    });
  });

  describe('eligible path', () => {
    it('shows the package as available, signs off in one call and still gates the download', async () => {
      const elig = await as('reviewer').get(pkgUrl('express-eligibility'));
      // The earlier hash-mismatch call already had Express run validation on this immutable payload.
      expect(elig.body).toMatchObject({ eligible: true, available: true, formCode: 'ITR-1', reasons: [], validationStatus: 'PASSED' });

      const early = await as('reviewer').get(pkgUrl('download'));
      expect(early.status).toBe(409);

      const signed = await as('reviewer').post(pkgUrl('express-approve')).send({ payloadSha256: payloadHash });
      expect(signed.status).toBe(200);
      expect(signed.body).toMatchObject({ validationStatus: 'PASSED', approvalStatus: 'APPROVED', exportable: true });

      const approval = await withTenant(pool, FIRM_A, (client) =>
        client.query<{ payload_sha256: string; reviewer_id: string }>(
          `SELECT payload_sha256, reviewer_id FROM return_approvals WHERE return_package_id = $1 AND approval_kind = 'FILING_APPROVAL'`,
          [packageId],
        ),
      );
      expect(approval.rows[0]).toMatchObject({ payload_sha256: payloadHash, reviewer_id: REVIEWER });
      expect(await auditCount('PACKAGE_EXPRESS_APPROVED')).toBe(1);

      const download = await as('reviewer').get(pkgUrl('download'));
      expect(download.status).toBe(200);
      expect(download.headers['x-payload-sha256']).toBe(payloadHash);
    });

    it('keeps ITR-2 on the strict flow', async () => {
      const itr2 = await insertPackage('ITR-2', 3);
      const res = await as('reviewer').get(`/api/v1/return-packages/${itr2}/express-eligibility`);
      expect(res.body.reasons.map((reason: { code: string }) => reason.code)).toContain('FORM_NOT_ELIGIBLE');
      const refused = await as('reviewer').post(`/api/v1/return-packages/${itr2}/express-approve`).send({ payloadSha256: payloadHash });
      expect(refused.status).toBe(409);
      expect(JSON.stringify(refused.body)).toContain('FORM_NOT_ELIGIBLE');
    });
  });
});

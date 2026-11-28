import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api computations');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const PARTNER = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-${run}`;
const TY_PERIOD_CODE = `TY2026-27-${run}`;
const RELEASE_CODE = 'ENGINE-TEST-NON-STATUTORY';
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
  'partner-a': {
    sessionId: `sess-partner-${run}`,
    userId: PARTNER,
    firmId: FIRM_A,
    roles: ['PARTNER'],
    mfaSatisfied: true,
    expiresAt: farFuture(),
  },
  'partner-b': {
    sessionId: `sess-outsider-${run}`,
    userId: OUTSIDER,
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

suite('computation runs and maker-checker decisions against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let snapshotId = '';
  let firstRunId = '';
  let firstOutputSha = '';
  let emptyCaseId = '';
  let incompleteSnapshotId = '';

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
              ($7,$8,'Partner A'), ($9,$10,'Partner B')`,
      [
        PREPARER,
        `preparer-${run}@example.test`,
        REVIEWER,
        `reviewer-${run}@example.test`,
        READ_ONLY,
        `readonly-${run}@example.test`,
        PARTNER,
        `partner-${run}@example.test`,
        OUTSIDER,
        `outsider-${run}@example.test`,
      ],
    );

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A','Firm A')`,
        [FIRM_A],
      );
      for (const [userId, roleCode] of [
        [PREPARER, 'TAX_PREPARER'],
        [REVIEWER, 'REVIEWER'],
        [READ_ONLY, 'READ_ONLY'],
        [PARTNER, 'PARTNER'],
      ] as Array<[string, string]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM_A, userId, roleCode],
        );
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B','Firm B')`,
        [FIRM_B],
      );
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`,
        [FIRM_B, OUTSIDER],
      );
    });

    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)`,
      [PERIOD_CODE],
    );
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                tax_year_label, is_open_for_new_cases)
       VALUES ('ACT_2025','TAX_YEAR',$1, DATE '2026-04-01', DATE '2027-03-31', 'TY 2026-27', TRUE)`,
      [TY_PERIOD_CODE],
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

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      patch: (url: string) => request(server).patch(url).set('x-test-session', roleKey),
      put: (url: string) => request(server).put(url).set('x-test-session', roleKey),
    };
  }

  async function openCase(
    label: string,
    periodCode = PERIOD_CODE,
    clientExtra: Record<string, unknown> = {},
  ): Promise<string> {
    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: label, ...clientExtra });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(taxCase.status).toBe(201);
    return taxCase.body.id;
  }

  async function seedConfirmedFacts(targetCaseId: string): Promise<void> {
    await withTenant(pool, FIRM_A, async (client) => {
      for (const [code, value, type] of [
        ['SALARY_TAXABLE', '1500000.00', 'MONEY'],
        ['TDS_DEDUCTED', '100000.00', 'MONEY'],
        ['ITR_DUE_DATE', '2026-07-31', 'DATE'],
        ['ITR_FILING_DATE', '2026-07-31', 'DATE'],
      ] as Array<[string, string, string]>) {
        await client.query(
          `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status,
                                  confirmed_by, confirmed_at, created_by)
           VALUES ($1,$2,to_jsonb($3::text),$4,'CONFIRMED',$5,now(),$5)`,
          [targetCaseId, code, value, type, PREPARER],
        );
      }
    });
  }

  it('rejects an unauthenticated request', async () => {
    const response = await request(server).get(`/api/v1/tax-cases/${randomUUID()}/calculations`);
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('builds a confirmed snapshot for the computation case', async () => {
    caseId = await openCase('Computation Client', PERIOD_CODE, {
      legalName: 'Sharma',
      pan: DRAFT_PAN,
      email: 'asha@example.test',
      mobile: '+91 98765 43210',
    });
    await seedConfirmedFacts(caseId);

    const income = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Example Analytics Pvt Ltd',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Example Analytics Pvt Ltd', professionalTax: '2400.00' },
      });
    expect(income.status).toBe(201);

    const credit = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/tax-credits`).send({
      creditType: 'TDS',
      deductorOrBank: 'Example Analytics Pvt Ltd',
      amountClaimed: '100000.00',
    });
    expect(credit.status).toBe(201);

    const election = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' });
    expect(election.status).toBe(201);

    const requirements = await as('preparer-a').get(
      `/api/v1/tax-cases/${caseId}/input-snapshot-requirements`,
    );
    expect(requirements.body.status).toBe('COMPLETE');

    const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/input-snapshots`);
    expect(snapshot.status).toBe(201);
    snapshotId = snapshot.body.id;

    const stored = await as('preparer-a').get(
      `/api/v1/tax-cases/${caseId}/input-snapshots/${snapshotId}`,
    );
    expect(stored.status).toBe(200);
    expect(stored.body.payload.completeness.status).toBe('COMPLETE');
  });

  it('advances the case to a confirmed review state before a final run', async () => {
    let etag = '"1"';
    for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
      const transition = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}`)
        .set('if-match', etag)
        .send({ status });
      expect(transition.status).toBe(200);
      etag = transition.headers.etag;
    }
    expect(etag).toBe('"4"');
  });

  it('runs a FINAL computation that is pinned, reproducible and never a tax result', async () => {
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId, mode: 'FINAL' });

    expect(response.status).toBe(201);
    expect(response.headers.etag).toBe(`"${response.body.outputSha256}"`);
    expect(response.body).toMatchObject({
      caseId,
      runSequence: 1,
      ruleReleaseCode: RELEASE_CODE,
      releaseKind: 'ENGINEERING_TEST',
      resultStatus: 'NOT_A_TAX_RESULT',
      status: 'SUCCEEDED',
      computationMode: 'FINAL',
      snapshotId,
      supersededByRunId: null,
      activeApproval: null,
    });
    expect(response.body.disclaimer).toMatch(/NOT A TAX RESULT/);
    expect(response.body.output.computationMode).toBe('FINAL');
    expect(response.body.output.trace.length).toBeGreaterThan(0);
    expect(response.body.output.snapshotSha256).toBe(response.body.snapshotSha256);
    expect(response.body.outputSha256).toMatch(/^[0-9a-f]{64}$/);

    firstRunId = response.body.id;
    firstOutputSha = response.body.outputSha256;

    const stored = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ computation_status: string; result_status: string; release_code: string }>(
        `SELECT computation_status, result_status, release_code FROM calculation_runs WHERE id = $1`,
        [firstRunId],
      ),
    );
    expect(stored.rows[0]).toMatchObject({
      computation_status: 'SUCCEEDED',
      result_status: 'NOT_A_TAX_RESULT',
      release_code: RELEASE_CODE,
    });
  });

  it('returns the same run for an identical request', async () => {
    const again = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId, mode: 'FINAL' });
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(firstRunId);
    expect(again.body.outputSha256).toBe(firstOutputSha);
  });

  it('builds a read-only ITR-1 review draft that can never be exported', async () => {
    const url = `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/return-draft`;
    const response = await as('preparer-a').get(url);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      caseId,
      runId: firstRunId,
      formCode: 'ITR-1',
      assessmentYear: '2026-27',
      exportable: false,
      schemaRelease: { approvalStatus: 'CANDIDATE', schemaVersion: 'V1.1' },
    });
    expect(response.body.disclaimer).toMatch(/NOT FOR FILING/);
    expect(response.body.payloadSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(response.body.payload.ITR.ITR1.Form_ITR1.FormName).toBe('ITR-1');
    // Identity data is not supplied, so the pinned schema must reject the draft.
    expect(response.body.validation.passed).toBe(false);
    expect(response.body.validation.issueCount).toBeGreaterThan(0);
    // R10: the pin is exact and carries its provenance.
    expect(response.body.schemaRelease).toMatchObject({
      schemaFileName: 'ITR-1_2026_Main_V1.1.json',
      schemaSha256: '6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763',
      sourceUrl: expect.stringMatching(/^https:\/\/www\.incometax\.gov\.in\/.*ITR-1_2026_Main_V1\.1\.json$/),
      retrievedOn: '2026-11-15',
    });
    // Every issue carries a JSON pointer and a category; absent data is incomplete mapping.
    const issues = response.body.validation.issues as Array<{
      pointer: string;
      category: string;
    }>;
    expect(issues.every((issue) => issue.pointer.startsWith('/'))).toBe(true);
    expect(issues.some((issue) => issue.category === 'INCOMPLETE_MAPPING')).toBe(true);
    expect(response.body.validation.incompleteMappingCount).toBeGreaterThan(0);
    expect(
      response.body.validation.incompleteMappingCount + response.body.validation.schemaDefectCount,
    ).toBe(response.body.validation.issueCount);
    expect(
      response.body.gates.filter((gate: { status: string }) => gate.status === 'PASSED'),
    ).toEqual([]);
    expect(
      response.body.mapping.some((entry: { status: string }) => entry.status === 'NO_SOURCE'),
    ).toBe(true);

    // Deterministic and read-only: a second read returns the identical payload.
    const again = await as('preparer-a').get(url);
    expect(again.body.payloadSha256).toBe(response.body.payloadSha256);

    // Readable by a read-only user, hidden from another firm and anonymous callers.
    expect((await as('readonly-a').get(url)).status).toBe(200);
    expect((await as('partner-b').get(url)).status).toBe(404);
    expect((await request(server).get(url)).status).toBe(401);
    expect(
      (
        await as('preparer-a').get(
          `/api/v1/tax-cases/${caseId}/calculations/${randomUUID()}/return-draft`,
        )
      ).status,
    ).toBe(404);
  });

  it('builds a read-only filing pack with the regime comparison and no identity data', async () => {
    const url = `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/filing-pack`;
    const response = await as('preparer-a').get(url);
    expect(response.status).toBe(200);
    expect(response.body.formCode).toBe('ITR-1');
    expect(response.body.readiness).toBe('BLOCKED');
    expect(response.body.blockers.length).toBeGreaterThan(0);
    expect(response.body.regimeComparison.rows.length).toBeGreaterThan(1);
    expect(response.body.regimeComparison.note).toContain('not a reason to change the regime');
    expect(response.body.markdown).toContain('## Regime comparison');
    expect(response.body.markdown).not.toMatch(/[A-Z]{5}[0-9]{4}[A-Z]/);

    // Same hash as the draft the reviewer will approve against.
    const draft = await as('preparer-a').get(
      `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/return-draft`,
    );
    expect(response.body.payloadSha256).toBe(draft.body.payloadSha256);

    expect((await as('readonly-a').get(url)).status).toBe(200);
    expect((await as('partner-b').get(url)).status).toBe(404);
    expect((await request(server).get(url)).status).toBe(401);
  });

  it('projects the advance-tax schedule from the run', async () => {
    const url = `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/advance-tax-projection`;
    const response = await as('preparer-a').get(url);
    expect(response.status).toBe(200);
    expect(['SCHEDULE', 'NOT_REQUIRED']).toContain(response.body.status);
    expect(response.body.netTaxPayable).toMatch(/^\d+\.\d{2}$/);
    if (response.body.status === 'SCHEDULE') {
      expect(response.body.instalments).toHaveLength(4);
    }
    expect(response.body.caveats.length).toBeGreaterThan(0);
    expect((await as('partner-b').get(url)).status).toBe(404);
    expect((await request(server).get(url)).status).toBe(401);
  });

  it('adds identity to the draft for permitted roles, masked in the response', async () => {
    const taxCase = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}`);
    expect(taxCase.status).toBe(200);
    const identityUrl = `/api/v1/clients/${taxCase.body.clientId}/taxpayer-identity`;
    const saved = await as('preparer-a').put(identityUrl).set('If-Match', '*').send(DRAFT_IDENTITY);
    expect(saved.status).toBe(200);

    const url = `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/return-draft`;
    const withIdentity = await as('preparer-a').get(url);
    expect(withIdentity.status).toBe(200);
    expect(withIdentity.body.identityIncluded).toBe(true);
    expect(withIdentity.body.payloadMasked).toBe(true);

    const personal = withIdentity.body.payload.ITR.ITR1.PersonalInfo;
    expect(personal.DOB).toBe('1985-04-12');
    expect(personal.PAN).toBe(`XXXXXX${DRAFT_PAN.slice(-4)}`);
    expect(personal.Address.MobileNo).toBe('XXXXXX3210');
    const serialised = JSON.stringify(withIdentity.body);
    expect(serialised).not.toContain(DRAFT_PAN);
    expect(serialised).not.toContain('123456789012');
    expect(serialised).not.toContain('asha@example.test');

    // The identity sections now satisfy the pinned schema; the remaining errors are real gaps.
    const identityIssues = withIdentity.body.validation.issues.filter(
      (issue: { path: string }) =>
        issue.path.startsWith('/ITR/ITR1/PersonalInfo') ||
        issue.path.startsWith('/ITR/ITR1/Refund/BankAccountDtls'),
    );
    expect(identityIssues).toEqual([]);
    expect(withIdentity.body.validation.passed).toBe(false);

    // A reviewer sees the same draft; the hash covers the unmasked payload.
    const reviewer = await as('reviewer-a').get(url);
    expect(reviewer.body.identityIncluded).toBe(true);
    expect(reviewer.body.payloadSha256).toBe(withIdentity.body.payloadSha256);

    // A read-only user gets the draft with identity left as a gap, never a placeholder.
    const readOnly = await as('readonly-a').get(url);
    expect(readOnly.status).toBe(200);
    expect(readOnly.body.identityIncluded).toBe(false);
    expect(readOnly.body.payload.ITR.ITR1.PersonalInfo).toBeUndefined();
    expect(readOnly.body.payloadSha256).not.toBe(withIdentity.body.payloadSha256);
  });

  describe('frozen review packages', () => {
    let packageId = '';
    let packageHash = '';
    let identityEtag = '';

    const freezeUrl = () =>
      `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/return-packages`;
    const packageUrl = (id = packageId) => `/api/v1/tax-cases/${caseId}/return-packages/${id}`;

    it('freezes the draft as an immutable review package with the draft hash', async () => {
      const draft = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/return-draft`,
      );
      const response = await as('preparer-a').post(freezeUrl()).send({});
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        caseId,
        runId: firstRunId,
        version: 1,
        kind: 'REVIEW_DRAFT',
        current: true,
        superseded: false,
        exportable: false,
        payloadMasked: true,
        identityIncluded: true,
        reviews: [],
        activeReview: null,
      });
      expect(response.body.payloadSha256).toBe(draft.body.payloadSha256);
      expect(response.body.gates.filter((g: { status: string }) => g.status === 'PASSED')).toEqual(
        [],
      );
      expect(JSON.stringify(response.body)).not.toContain(DRAFT_PAN);
      packageId = response.body.id;
      packageHash = response.body.payloadSha256;
    });

    it('returns the same package when the same payload is frozen again', async () => {
      const again = await as('preparer-a').post(freezeUrl()).send({});
      expect(again.status).toBe(200);
      expect(again.body.id).toBe(packageId);
    });

    it('stores the payload only as ciphertext and refuses any later change', async () => {
      const stored = await withTenant(pool, FIRM_A, async (client) =>
        client.query<{ payload_json: unknown; payload_ciphertext: string }>(
          `SELECT payload_json, payload_ciphertext FROM return_packages WHERE id = $1`,
          [packageId],
        ),
      );
      const row = stored.rows[0];
      expect(row?.payload_json).toBeNull();
      for (const secret of [DRAFT_PAN, '1985-04-12', '123456789012', 'HDFC0001234']) {
        expect(row?.payload_ciphertext).not.toContain(secret);
      }
      await expect(
        withTenant(pool, FIRM_A, async (client) =>
          client.query(
            `UPDATE return_packages SET payload_sha256 = repeat('0', 64) WHERE id = $1`,
            [packageId],
          ),
        ),
      ).rejects.toThrow(/immutable/);
      await expect(
        withTenant(pool, FIRM_A, async (client) =>
          client.query(`DELETE FROM return_packages WHERE id = $1`, [packageId]),
        ),
      ).rejects.toThrow(/permission denied/);
    });

    it('shows a masked payload to identity roles and withholds it from read-only users', async () => {
      const reviewer = await as('reviewer-a').get(packageUrl());
      expect(reviewer.status).toBe(200);
      expect(reviewer.body.payload.ITR.ITR1.PersonalInfo.PAN).toBe(`XXXXXX${DRAFT_PAN.slice(-4)}`);
      expect(JSON.stringify(reviewer.body)).not.toContain(DRAFT_PAN);

      const readOnly = await as('readonly-a').get(packageUrl());
      expect(readOnly.status).toBe(200);
      expect(readOnly.body.payload).toBeNull();

      const list = await as('readonly-a').get(`/api/v1/tax-cases/${caseId}/return-packages`);
      expect(list.status).toBe(200);
      expect(list.body.items[0].id).toBe(packageId);
      expect(list.body.items[0].payload).toBeNull();
    });

    it('lets a read-only user freeze nothing and hides packages from another firm', async () => {
      expect((await as('readonly-a').post(freezeUrl()).send({})).status).toBe(403);
      expect((await as('reviewer-a').post(freezeUrl()).send({})).status).toBe(403);
      expect((await as('partner-b').get(packageUrl())).status).toBe(404);
      expect((await request(server).get(packageUrl())).status).toBe(401);
    });

    it('needs approval authority, the exact hash and a note to record a review', async () => {
      const body = { decision: 'APPROVED', note: 'Read the payload', payloadSha256: packageHash };
      expect((await as('preparer-a').post(`${packageUrl()}/reviews`).send(body)).status).toBe(403);
      expect(
        (
          await as('reviewer-a')
            .post(`${packageUrl()}/reviews`)
            .send({ ...body, payloadSha256: 'a'.repeat(64) })
        ).status,
      ).toBe(409);
      expect(
        (
          await as('reviewer-a')
            .post(`${packageUrl()}/reviews`)
            .send({ ...body, note: 'ok' })
        ).status,
      ).toBe(422);
    });

    it('records a hash-bound review acknowledgement that is not a filing approval', async () => {
      const response = await as('reviewer-a')
        .post(`${packageUrl()}/reviews`)
        .send({ decision: 'APPROVED', note: 'Read the exact payload', payloadSha256: packageHash });
      expect(response.status).toBe(201);
      expect(response.body.activeReview).toMatchObject({
        kind: 'REVIEW_ACKNOWLEDGEMENT',
        decision: 'APPROVED',
        payloadSha256: packageHash,
      });
      expect(response.body.activeReview.label).toMatch(/not a filing approval/);
      expect(response.body.exportable).toBe(false);

      const second = await as('reviewer-a')
        .post(`${packageUrl()}/reviews`)
        .send({ decision: 'APPROVED', note: 'Again, to be sure', payloadSha256: packageHash });
      expect(second.status).toBe(409);
    });

    it('refuses a filing approval and names the open gates, recording nothing', async () => {
      const before = await as('reviewer-a').get(packageUrl());
      const refused = await as('reviewer-a').post(`${packageUrl()}/approvals`).send({});
      expect(refused.status).toBe(409);
      expect(JSON.stringify(refused.body)).toMatch(/Computation basis/);
      const after = await as('reviewer-a').get(packageUrl());
      expect(after.body.reviews).toHaveLength(before.body.reviews.length);
    });

    it('rejects a database-level filing approval of a draft and any review edit', async () => {
      await expect(
        withTenant(pool, FIRM_A, async (client) =>
          client.query(
            `INSERT INTO return_approvals (return_package_id, reviewer_id, approval_status,
                                           approval_kind, decision_note, payload_sha256)
             VALUES ($1, $2, 'REJECTED', 'FILING_APPROVAL', 'forced filing approval', $3)`,
            [packageId, REVIEWER, packageHash],
          ),
        ),
      ).rejects.toThrow(/accepts only a review acknowledgement/);
      await expect(
        withTenant(pool, FIRM_A, async (client) =>
          client.query(
            `UPDATE return_approvals SET decision_note = 'edited' WHERE return_package_id = $1`,
            [packageId],
          ),
        ),
      ).rejects.toThrow(/append-only/);
    });

    it('supersedes the package when the payload changes, dropping the earlier review', async () => {
      const taxCase = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}`);
      const identityUrl = `/api/v1/clients/${taxCase.body.clientId}/taxpayer-identity`;
      const current = await as('preparer-a').get(identityUrl);
      identityEtag = current.headers.etag;
      const changed = await as('preparer-a')
        .put(identityUrl)
        .set('If-Match', identityEtag)
        .send({
          ...DRAFT_IDENTITY,
          address: { ...DRAFT_IDENTITY.address, localityOrArea: 'Brigade Road' },
        });
      expect(changed.status).toBe(200);

      const next = await as('preparer-a').post(freezeUrl()).send({});
      expect(next.status).toBe(201);
      expect(next.body.version).toBe(2);
      expect(next.body.payloadSha256).not.toBe(packageHash);
      expect(next.body.reviews).toEqual([]);

      const earlier = await as('reviewer-a').get(packageUrl());
      expect(earlier.body).toMatchObject({ current: false, superseded: true, activeReview: null });
      expect(earlier.body.reviews).toHaveLength(1);

      const stale = await as('reviewer-a')
        .post(`${packageUrl()}/reviews`)
        .send({ decision: 'REJECTED', note: 'Too late for v1', payloadSha256: packageHash });
      expect(stale.status).toBe(409);

      const list = await as('reviewer-a').get(`/api/v1/tax-cases/${caseId}/return-packages`);
      expect(list.body.items.map((item: { version: number }) => item.version)).toEqual([2, 1]);
    });

    it('freezes a new reviewable version when an edit is reverted to an earlier payload', async () => {
      const taxCase = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}`);
      const identityUrl = `/api/v1/clients/${taxCase.body.clientId}/taxpayer-identity`;
      const current = await as('preparer-a').get(identityUrl);
      const reverted = await as('preparer-a')
        .put(identityUrl)
        .set('If-Match', current.headers.etag)
        .send(DRAFT_IDENTITY);
      expect(reverted.status).toBe(200);

      const again = await as('preparer-a').post(freezeUrl()).send({});
      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({ version: 3, current: true, superseded: false, reviews: [] });
      // Same payload as version 1, but a new, unreviewed version.
      expect(again.body.payloadSha256).toBe(packageHash);
      expect(again.body.id).not.toBe(packageId);

      // The identical draft is not frozen twice while it is the newest version.
      const repeat = await as('preparer-a').post(freezeUrl()).send({});
      expect(repeat.status).toBe(200);
      expect(repeat.body.id).toBe(again.body.id);

      const review = await as('reviewer-a')
        .post(`${packageUrl(again.body.id)}/reviews`)
        .send({ decision: 'APPROVED', note: 'Read the reverted payload', payloadSha256: packageHash });
      expect(review.status).toBe(201);
      expect(review.body.activeReview).toMatchObject({ decision: 'APPROVED' });
    });

    it('audits identity reveals, freezes, reviews and refused approvals without any secret', async () => {
      const rows = await withTenant(pool, FIRM_A, async (client) =>
        client.query<{
          action_code: string;
          reason: string | null;
          before_json: unknown;
          after_json: unknown;
          actor_user_id: string | null;
        }>(
          `SELECT action_code, reason, before_json, after_json, actor_user_id
             FROM audit_events
            WHERE tax_case_id = $1
              AND action_code IN ('IDENTITY_REVEALED','PACKAGE_FROZEN','PACKAGE_PAYLOAD_REVEALED',
                                  'PACKAGE_REVIEWED','PACKAGE_FILING_APPROVAL_REFUSED')`,
          [caseId],
        ),
      );
      const codes = rows.rows.map((row) => row.action_code);
      expect(codes).toEqual(
        expect.arrayContaining([
          'IDENTITY_REVEALED',
          'PACKAGE_FROZEN',
          'PACKAGE_PAYLOAD_REVEALED',
          'PACKAGE_REVIEWED',
          'PACKAGE_FILING_APPROVAL_REFUSED',
        ]),
      );
      const reveals = rows.rows.filter((row) => row.action_code === 'IDENTITY_REVEALED');
      expect(new Set(reveals.map((row) => row.reason))).toEqual(
        new Set(['RETURN_DRAFT', 'RETURN_FREEZE']),
      );
      expect(rows.rows.every((row) => row.actor_user_id !== null)).toBe(true);

      const serialised = JSON.stringify(rows.rows);
      for (const secret of [DRAFT_PAN, '1985-04-12', '123456789012', 'HDFC0001234', 'asha@example.test']) {
        expect(serialised).not.toContain(secret);
      }
    });
  });

  it('lists runs newest first and hides them from another firm', async () => {
    const listed = await as('reviewer-a').get(`/api/v1/tax-cases/${caseId}/calculations?limit=10`);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].id).toBe(firstRunId);

    const crossFirm = await as('partner-b').get(`/api/v1/tax-cases/${caseId}/calculations`);
    expect(crossFirm.status).toBe(404);

    const crossFirmRun = await as('partner-b').get(
      `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}`,
    );
    expect(crossFirmRun.status).toBe(404);
  });

  it('refuses FINAL from an overridden incomplete snapshot but allows PREVIEW', async () => {
    emptyCaseId = await openCase('Incomplete Computation Client');

    const requirements = await as('preparer-a').get(
      `/api/v1/tax-cases/${emptyCaseId}/input-snapshot-requirements`,
    );
    expect(requirements.body.status).toBe('INCOMPLETE');

    const overridden = await as('preparer-a')
      .post(`/api/v1/tax-cases/${emptyCaseId}/input-snapshots`)
      .send({
        override: {
          reason: 'Synthetic empty snapshot is required to exercise preview behaviour',
          token: requirements.body.overrideToken,
        },
      });
    expect(overridden.status).toBe(201);
    incompleteSnapshotId = overridden.body.id;

    const stored = await as('preparer-a').get(
      `/api/v1/tax-cases/${emptyCaseId}/input-snapshots/${incompleteSnapshotId}`,
    );
    expect(stored.status).toBe(200);
    expect(stored.body.payload.completeness.override.used).toBe(true);

    const final = await as('preparer-a')
      .post(`/api/v1/tax-cases/${emptyCaseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: incompleteSnapshotId, mode: 'FINAL' });
    expect(final.status).toBe(422);
    expect(final.body.code).toBe('VALIDATION_FAILED');

    const preview = await as('preparer-a')
      .post(`/api/v1/tax-cases/${emptyCaseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: incompleteSnapshotId, mode: 'PREVIEW' });
    expect(preview.status).toBe(201);
    expect(preview.body.computationMode).toBe('PREVIEW');
    expect(preview.body.resultStatus).toBe('NOT_A_TAX_RESULT');
    expect(preview.body.disclaimer).toMatch(/NOT A TAX RESULT/);
    expect(preview.body.output.disclaimer).toBe('NOT A TAX RESULT');
  });

  it('refuses an unknown statutory release instead of approximating one', async () => {
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: 'STATUTORY-2026-27-ITR1', snapshotId, mode: 'FINAL' });
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });

  it('requires reviewer authority and records an engineering acknowledgement', async () => {
    const preparer = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/approvals`)
      .send({ decision: 'APPROVED', note: 'Preparer cannot approve this run' });
    expect(preparer.status).toBe(403);

    const readOnly = await as('readonly-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/approvals`)
      .send({ decision: 'APPROVED', note: 'Read-only access cannot approve' });
    expect(readOnly.status).toBe(403);

    const approved = await as('reviewer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/approvals`)
      .send({ decision: 'APPROVED', note: 'Reviewed engineering trace; acknowledgement only' });
    expect(approved.status).toBe(201);
    expect(approved.body).toMatchObject({
      calculationRunId: firstRunId,
      approvalKind: 'ENGINEERING_ACKNOWLEDGEMENT',
      decision: 'APPROVED',
      approverId: REVIEWER,
      snapshotSha256: expect.any(String),
      releaseSha256: expect.any(String),
      outputSha256: firstOutputSha,
      invalidatedAt: null,
      invalidationReason: null,
    });
    expect(approved.body.label).toMatch(/not a statutory CA approval/);

    const duplicate = await as('reviewer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/approvals`)
      .send({ decision: 'APPROVED', note: 'Second acknowledgement of the same run' });
    expect(duplicate.status).toBe(409);

    const view = await as('reviewer-a').get(
      `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}`,
    );
    expect(view.status).toBe(200);
    expect(view.body.approvals).toHaveLength(1);
    expect(view.body.activeApproval.id).toBe(approved.body.id);
  });

  it('rejects self-approval by a partner who made the run', async () => {
    const partnerRun = await as('partner-a')
      .post(`/api/v1/tax-cases/${emptyCaseId}/calculations`)
      .send({
        ruleReleaseCode: RELEASE_CODE,
        snapshotId: incompleteSnapshotId,
        mode: 'PREVIEW',
        forceNewRun: true,
      });
    expect(partnerRun.status).toBe(201);

    const self = await as('partner-a')
      .post(`/api/v1/tax-cases/${emptyCaseId}/calculations/${partnerRun.body.id}/approvals`)
      .send({ decision: 'APPROVED', note: 'Attempting to approve my own engineering run' });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('FORBIDDEN');
  });

  it('supersedes the previous run and invalidates its approval on a forced rerun', async () => {
    const rerun = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId, mode: 'FINAL', forceNewRun: true });
    expect(rerun.status).toBe(201);
    expect(rerun.body.id).not.toBe(firstRunId);
    expect(rerun.body.runSequence).toBe(2);
    expect(rerun.body.disclaimer).toMatch(/NOT A TAX RESULT/);

    const previous = await as('reviewer-a').get(
      `/api/v1/tax-cases/${caseId}/calculations/${firstRunId}`,
    );
    expect(previous.status).toBe(200);
    expect(previous.body.supersededByRunId).toBe(rerun.body.id);
    expect(previous.body.activeApproval).toBeNull();
    expect(previous.body.approvals[0].invalidatedAt).toBeTruthy();
    expect(previous.body.approvals[0].invalidationReason).toBe('SUPERSEDED_BY_NEW_CALCULATION_RUN');

    const approval = await as('reviewer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${firstRunId}/approvals`)
      .send({ decision: 'APPROVED', note: 'Superseded runs cannot be approved' });
    expect(approval.status).toBe(409);
  });

  it('lists only the resolvable release and its election definitions for a framework', async () => {
    const response = await as('readonly-a').get('/api/v1/rule-releases?framework=ACT_1961');
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items[0]).toMatchObject({
      code: 'ACT1961.AY2026-27.R1',
      kind: 'STATUTORY',
      statutory: true,
    });
    const release = response.body.items.find(
      (item: { code: string }) => item.code === RELEASE_CODE,
    );
    expect(release).toMatchObject({
      code: RELEASE_CODE,
      kind: 'ENGINEERING_TEST',
      framework: 'ACT_1961',
      statutory: false,
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    });
    expect(release.elections).toEqual([
      {
        electionCode: 'REGIME_PREFERENCE',
        values: [
          { selectedValue: 'OLD_REGIME', regimeCode: 'OLD' },
          { selectedValue: 'NEW_REGIME', regimeCode: 'NEW' },
        ],
      },
    ]);
    expect(release).not.toHaveProperty('parameters');
    expect(release).not.toHaveProperty('parameterSources');
  });

  it('returns no release for a framework the engineering release does not cover', async () => {
    const response = await as('preparer-a').get('/api/v1/rule-releases?framework=ACT_2025');
    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([]);
  });

  it('requires an authenticated session to discover releases', async () => {
    const response = await request(server).get('/api/v1/rule-releases?framework=ACT_1961');
    expect(response.status).toBe(401);
  });

  it('rejects an election code the covering release does not define', async () => {
    const target = await openCase('Election unknown code');
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'HRA_EXEMPTION', selectedValue: 'CLAIMED' });
    expect(response.status).toBe(422);
    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/electionCode', code: 'UNKNOWN_ELECTION_CODE' }),
    ]);
  });

  it('rejects election values the release does not declare, including non-text values', async () => {
    const target = await openCase('Election undeclared value');
    const undeclared = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'LOW_REGIME' });
    expect(undeclared.status).toBe(422);
    expect(undeclared.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/selectedValue', code: 'VALUE_NOT_PERMITTED' }),
    ]);

    const notText = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 42 });
    expect(notText.status).toBe(422);
    expect(notText.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/selectedValue', code: 'INVALID_VALUE_TYPE' }),
    ]);

    const list = await as('preparer-a').get(`/api/v1/tax-cases/${target}/elections`);
    expect(list.body.items).toEqual([]);
  });

  it('rejects a second active election for the same election code', async () => {
    const target = await openCase('Election duplicate');
    const first = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' });
    expect(first.status).toBe(201);

    const duplicate = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' });
    expect(duplicate.status).toBe(422);
    expect(duplicate.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/electionCode', code: 'DUPLICATE_ELECTION' }),
    ]);

    const list = await as('preparer-a').get(`/api/v1/tax-cases/${target}/elections`);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].selectedValue).toBe('OLD_REGIME');
  });

  it('rejects effective dates outside the case period or out of order', async () => {
    const target = await openCase('Election bad dates');
    const outside = await as('preparer-a').post(`/api/v1/tax-cases/${target}/elections`).send({
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'OLD_REGIME',
      effectiveFrom: '2024-04-01',
    });
    expect(outside.status).toBe(422);
    expect(outside.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/effectiveFrom', code: 'OUTSIDE_EFFECTIVE_PERIOD' }),
    ]);

    const reversed = await as('preparer-a').post(`/api/v1/tax-cases/${target}/elections`).send({
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'OLD_REGIME',
      effectiveFrom: '2026-03-01',
      effectiveTo: '2025-04-01',
    });
    expect(reversed.status).toBe(422);
    expect(reversed.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/effectiveTo', code: 'INVALID_DATE_RANGE' }),
    ]);
  });

  it('fails closed when no release covers the case framework and period', async () => {
    const target = await openCase('Election without release', TY_PERIOD_CODE);
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' });
    expect(response.status).toBe(422);
    expect(response.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/electionCode', code: 'NO_RELEASE' }),
    ]);
  });

  it('keeps If-Match and revision history when a validated election changes', async () => {
    const target = await openCase('Election revision');
    const created = await as('preparer-a').post(`/api/v1/tax-cases/${target}/elections`).send({
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'OLD_REGIME',
      effectiveFrom: '2025-04-01',
      sourceReference: 'Synthetic regime declaration',
    });
    expect(created.status).toBe(201);
    expect(created.headers.etag).toBe('"1"');

    const updated = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/elections/${created.body.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', '"1"')
      .send({ selectedValue: 'NEW_REGIME' });
    expect(updated.status).toBe(200);
    expect(updated.headers.etag).toBe('"2"');
    expect(updated.body).toMatchObject({
      selectedValue: 'NEW_REGIME',
      effectiveFrom: '2025-04-01',
      sourceReference: 'Synthetic regime declaration',
      version: 2,
    });

    const stale = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/elections/${created.body.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', '"1"')
      .send({ selectedValue: 'OLD_REGIME' });
    expect(stale.status).toBe(412);

    const invalid = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/elections/${created.body.id}`)
      .set('if-match', '"2"')
      .send({ selectedValue: 'FOREIGN_REGIME' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/selectedValue', code: 'VALUE_NOT_PERMITTED' }),
    ]);

    const actions = await withTenant(pool, FIRM_A, async (client) => {
      const { rows } = await client.query<{ action_code: string }>(
        `SELECT action_code FROM tax_input_revisions
          WHERE tax_case_id = $1 AND entity_type = 'TAX_ELECTION' AND entity_id = $2
          ORDER BY occurred_at, action_code`,
        [target, created.body.id],
      );
      return rows.map((row) => row.action_code);
    });
    expect(actions).toEqual(['CREATE', 'UPDATE']);
  });

  it('accepts only catalogue provisions and maps them to the released engine code', async () => {
    const target = await openCase('Deduction Catalogue Client');
    await seedConfirmedFacts(target);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Synthetic Employer',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Synthetic Employer' },
      })
      .expect(201);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/tax-credits`)
      .send({ creditType: 'TDS', deductorOrBank: 'Synthetic Employer', amountClaimed: '100000.00' })
      .expect(201);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' })
      .expect(201);

    const freeText = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/deductions`)
      .send({
        provisionCode: 'MADE_UP_CODE',
        claimedAmount: '1000.00',
        evidenceStatus: 'SUPPORTED',
      });
    expect(freeText.status).toBe(422);
    expect(freeText.body.fieldErrors).toEqual([
      expect.objectContaining({ path: '/provisionCode', code: 'UNKNOWN_PROVISION_CODE' }),
    ]);

    const created = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/deductions`)
      .send({ provisionCode: 'SEC_80C', claimedAmount: '100000.00', evidenceStatus: 'SUPPORTED' });
    expect(created.status).toBe(201);
    expect(created.body.provisionCode).toBe('SEC_80C');
    expect(created.body.approvedAmount ?? null).toBeNull();
    expect(created.body.eligibleAmount ?? null).toBeNull();

    const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${target}/input-snapshots`);
    expect(snapshot.status).toBe(201);
    const run = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: snapshot.body.id, mode: 'PREVIEW' });
    expect(run.status).toBe(201);
    expect(run.body.status).toBe('SUCCEEDED');
    const trace = run.body.output.trace as Array<{ lineCode: string; amount?: string }>;
    // The synthetic release declares the engine code 80C; the catalogue maps SEC_80C onto it.
    expect(trace.find((line) => line.lineCode === 'DEDUCTIONS.80C')?.amount).toBe('100000.00');
    // Both regimes are computed; 80C is rejected only for the regime the release does not allow it in.
    const notAllowed = (run.body.warnings as Array<{ code: string; message: string }>).filter(
      (warning) => warning.code === 'DEDUCTION_NOT_ALLOWED',
    );
    expect(notAllowed.every((warning) => warning.message.includes('NEW regime'))).toBe(true);
  });

  it('records all four credit kinds with payer, date and reference and guards edits with If-Match', async () => {
    const target = await openCase('Credit Schedule Client');
    const kinds: Array<[string, string, string]> = [
      ['TDS', '40000.00', '2025-11-30'],
      ['TCS', '1500.00', '2025-10-01'],
      ['ADVANCE_TAX', '20000.00', '2025-12-15'],
      ['SELF_ASSESSMENT_TAX', '8000.00', '2026-07-20'],
    ];
    const created: Record<string, { id: string; etag: string }> = {};
    for (const [creditType, amountClaimed, paymentDate] of kinds) {
      const response = await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/tax-credits`)
        .send({
          creditType,
          amountClaimed,
          paymentDate,
          deductorOrBank: 'Synthetic Payer',
          challanOrReference: `REF-${creditType}`,
          sourceReference: 'Manual entry',
        });
      expect(response.status).toBe(201);
      expect(response.body.amountMatched ?? null).toBeNull();
      created[creditType] = { id: response.body.id, etag: response.headers.etag as string };
    }

    const bad = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/tax-credits`)
      .send({ creditType: 'TDS', amountClaimed: '1,000' });
    expect(bad.status).toBe(422);

    const patched = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/tax-credits/${created.ADVANCE_TAX!.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', created.ADVANCE_TAX!.etag)
      .send({ amountClaimed: '22000.00', paymentDate: null });
    expect(patched.status).toBe(200);
    expect(patched.body.amountClaimed).toBe('22000.00');
    expect(patched.body.paymentDate ?? null).toBeNull();

    const stale = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/tax-credits/${created.ADVANCE_TAX!.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', created.ADVANCE_TAX!.etag)
      .send({ amountClaimed: '1.00' });
    expect(stale.status).toBe(412);

    const revisions = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM tax_input_revisions WHERE entity_id = $1`,
        [created.ADVANCE_TAX!.id],
      ),
    );
    expect(Number(revisions.rows[0]?.n)).toBe(2);
  });

  it('preserves the earlier run and creates a new one after an input edit', async () => {
    const target = await openCase('Run Preservation Client');
    await seedConfirmedFacts(target);
    const salary = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Synthetic Employer',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Synthetic Employer' },
      });
    expect(salary.status).toBe(201);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/tax-credits`)
      .send({ creditType: 'TDS', deductorOrBank: 'Synthetic Employer', amountClaimed: '100000.00' })
      .expect(201);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' })
      .expect(201);

    const snapshotOne = await as('preparer-a').post(`/api/v1/tax-cases/${target}/input-snapshots`);
    expect(snapshotOne.status).toBe(201);
    const runOne = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: snapshotOne.body.id, mode: 'PREVIEW' });
    expect(runOne.status).toBe(201);
    expect(runOne.body.supersededByRunId).toBeNull();
    const firstOutputSha256 = runOne.body.outputSha256 as string;
    const firstTotalIncome = runOne.body.output.totalIncome as string;

    // Edit the salary through the versioned API, exactly as the schedule autosave does.
    const edited = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${target}/income-items/${salary.body.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', salary.headers.etag as string)
      .send({ grossAmount: '1600000.00' });
    expect(edited.status).toBe(200);

    // The unchanged snapshot still yields the same stored run.
    const replay = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: snapshotOne.body.id, mode: 'PREVIEW' });
    expect(replay.body.id).toBe(runOne.body.id);

    const snapshotTwo = await as('preparer-a').post(`/api/v1/tax-cases/${target}/input-snapshots`);
    expect(snapshotTwo.status).toBe(201);
    expect(snapshotTwo.body.sha256).not.toBe(snapshotOne.body.sha256);
    const runTwo = await as('preparer-a')
      .post(`/api/v1/tax-cases/${target}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: snapshotTwo.body.id, mode: 'PREVIEW' });
    expect(runTwo.status).toBe(201);
    expect(runTwo.body.id).not.toBe(runOne.body.id);
    expect(runTwo.body.runSequence).toBe(runOne.body.runSequence + 1);
    expect(runTwo.body.snapshotSha256).toBe(snapshotTwo.body.sha256);
    expect(runTwo.body.output.totalIncome).not.toBe(firstTotalIncome);
    expect(runTwo.body.disclaimer).toMatch(/NOT A TAX RESULT/);

    const preserved = await as('preparer-a').get(
      `/api/v1/tax-cases/${target}/calculations/${runOne.body.id}`,
    );
    expect(preserved.status).toBe(200);
    expect(preserved.body.outputSha256).toBe(firstOutputSha256);
    expect(preserved.body.output.totalIncome).toBe(firstTotalIncome);
    expect(preserved.body.snapshotSha256).toBe(snapshotOne.body.sha256);
    expect(preserved.body.supersededByRunId).toBe(runTwo.body.id);

    const listed = await as('preparer-a').get(`/api/v1/tax-cases/${target}/calculations?limit=10`);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toEqual([
      runTwo.body.id,
      runOne.body.id,
    ]);
  });

  describe('unsupported inputs block a preview instead of being ignored', () => {
    async function prepare(
      label: string,
      salaries: Array<Record<string, unknown>>,
    ): Promise<string> {
      const target = await openCase(label);
      await seedConfirmedFacts(target);
      for (const salary of salaries) {
        await as('preparer-a')
          .post(`/api/v1/tax-cases/${target}/income-items`)
          .send({ headCode: 'SALARY', exemptAmount: '0.00', ...salary })
          .expect(201);
      }
      await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/tax-credits`)
        .send({
          creditType: 'TDS',
          deductorOrBank: 'Synthetic Employer',
          amountClaimed: '100000.00',
        })
        .expect(201);
      await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/elections`)
        .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' })
        .expect(201);
      return target;
    }

    async function preview(target: string) {
      const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${target}/input-snapshots`);
      expect(snapshot.status).toBe(201);
      const run = await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/calculations`)
        .send({ ruleReleaseCode: RELEASE_CODE, snapshotId: snapshot.body.id, mode: 'PREVIEW' });
      expect(run.status).toBe(201);
      return { snapshot: snapshot.body, run: run.body };
    }

    const codes = (run: { blockers: Array<{ code: string }> }) =>
      run.blockers.map((blocker) => blocker.code);

    it('aggregates more than one employer instead of blocking', async () => {
      const target = await prepare('Two Employers Client', [
        {
          sourceName: 'Employer A',
          grossAmount: '800000.00',
          details: { employerName: 'Employer A' },
        },
        {
          sourceName: 'Employer B',
          grossAmount: '700000.00',
          details: { employerName: 'Employer B' },
        },
      ]);
      const { run } = await preview(target);
      expect(run.status).toBe('SUCCEEDED');
      expect(codes(run)).not.toContain('MULTIPLE_EMPLOYERS_UNSUPPORTED');
      expect(run.output.selectedRegimeDetail.salaryGross).toBe('1500000.00');
    });

    it('stores a record-only exemption claim without applying it and blocks the preview', async () => {
      const target = await prepare('Exemption Client', [
        {
          sourceName: 'Employer A',
          grossAmount: '1500000.00',
          details: {
            employerName: 'Employer A',
            exemptionClaims: [
              {
                label: 'As stated by the preparer',
                claimedAmount: '120000.00',
                sourceReference: 'Manual entry',
                treatment: 'RECORD_ONLY',
                computation: 'NOT_COMPUTED',
              },
            ],
          },
        },
      ]);
      const items = await as('preparer-a').get(`/api/v1/tax-cases/${target}/income-items`);
      expect(items.body.items[0].exemptAmount).toBe('0.00');
      expect(items.body.items[0].details.exemptionClaims[0]).toMatchObject({
        claimedAmount: '120000.00',
        treatment: 'RECORD_ONLY',
        computation: 'NOT_COMPUTED',
      });
      const { run } = await preview(target);
      expect(run.status).toBe('FAILED');
      expect(run.output).toBeNull();
      expect(codes(run)).toContain('SALARY_EXEMPTION_CLAIM_RECORD_ONLY');
    });

    it('carries recorded loss balances into the snapshot, warns, and blocks the preview', async () => {
      const target = await prepare('Loss Balance Client', [
        {
          sourceName: 'Employer A',
          grossAmount: '1500000.00',
          details: { employerName: 'Employer A' },
        },
      ]);
      await withTenant(pool, FIRM_A, async (client) => {
        const { rows } = await client.query<{ client_id: string; tax_period_id: string }>(
          `SELECT client_id, tax_period_id FROM tax_cases WHERE id = $1`,
          [target],
        );
        await client.query(
          `INSERT INTO loss_balances (client_id, tax_period_id, loss_head_code, loss_type_code,
                                       opening_amount, closing_amount, details_json)
           VALUES ($1,$2,'BUSINESS_PROFESSION','BROUGHT_FORWARD',50000,50000,'{"originPeriodCode":"FY2023-24"}')`,
          [rows[0]?.client_id, rows[0]?.tax_period_id],
        );
      });

      const requirements = await as('preparer-a').get(
        `/api/v1/tax-cases/${target}/input-snapshot-requirements`,
      );
      expect(requirements.body.warnings.map((warning: { code: string }) => warning.code)).toContain(
        'LOSS_BALANCES_UNSUPPORTED',
      );

      const { snapshot, run } = await preview(target);
      const stored = await as('preparer-a').get(
        `/api/v1/tax-cases/${target}/input-snapshots/${snapshot.id}`,
      );
      expect(stored.body.payload.lossBalances).toEqual([
        expect.objectContaining({
          lossHeadCode: 'BUSINESS_PROFESSION',
          closingAmount: '50000.00',
          originPeriodCode: 'FY2023-24',
        }),
      ]);
      expect(run.status).toBe('FAILED');
      expect(run.output).toBeNull();
      expect(codes(run)).toContain('LOSSES_UNSUPPORTED');
    });
  });

  describe('read-only revision history', () => {
    let target = '';
    let incomeId = '';
    let deductionId = '';
    let creditId = '';

    const history = (roleKey: string, entityType: string, entityId: string, caseRef = target) =>
      as(roleKey).get(
        `/api/v1/tax-cases/${caseRef}/input-revisions?entityType=${entityType}&entityId=${entityId}`,
      );

    it('records create and update revisions for each schedule record', async () => {
      target = await openCase('Revision History Client');
      const created = await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/income-items`)
        .send({
          headCode: 'SALARY',
          sourceName: 'Synthetic Employer',
          grossAmount: '900000.00',
          exemptAmount: '0.00',
          sourceReference: 'Manual entry',
          details: { employerName: 'Synthetic Employer' },
        });
      expect(created.status).toBe(201);
      incomeId = created.body.id;
      let etag = created.headers.etag as string;
      for (const patch of [
        { grossAmount: '950000.00' },
        { grossAmount: '960000.00', sourceReference: 'Form 16 Part B' },
      ]) {
        const updated = await as('preparer-a')
          .patch(`/api/v1/tax-cases/${target}/income-items/${incomeId}`)
          .set('content-type', 'application/merge-patch+json')
          .set('if-match', etag)
          .send(patch);
        expect(updated.status).toBe(200);
        etag = updated.headers.etag as string;
      }

      const deduction = await as('preparer-a')
        .post(`/api/v1/tax-cases/${target}/deductions`)
        .send({
          provisionCode: 'SEC_80C',
          claimedAmount: '100000.00',
          evidenceStatus: 'NOT_REVIEWED',
        });
      deductionId = deduction.body.id;
      await as('preparer-a')
        .patch(`/api/v1/tax-cases/${target}/deductions/${deductionId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', deduction.headers.etag as string)
        .send({ evidenceStatus: 'SUPPORTED' })
        .expect(200);

      const credit = await as('preparer-a').post(`/api/v1/tax-cases/${target}/tax-credits`).send({
        creditType: 'TDS',
        amountClaimed: '40000.00',
        deductorOrBank: 'Synthetic Payer',
        identifierFingerprint: 'secret-fingerprint-value',
      });
      creditId = credit.body.id;
      await as('preparer-a')
        .patch(`/api/v1/tax-cases/${target}/tax-credits/${creditId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', credit.headers.etag as string)
        .send({ amountClaimed: '41000.00' })
        .expect(200);
    });

    it('returns newest first with actor, time, version, provenance and changed fields', async () => {
      const response = await history('preparer-a', 'INCOME_ITEM', incomeId);
      expect(response.status).toBe(200);
      const items = response.body.items as Array<{
        action: string;
        version: number;
        occurredAt: string;
        actor: { id: string; name: string };
        sourceReference: string | null;
        changes: Array<{ field: string; before: unknown; after: unknown }>;
      }>;
      expect(items.map((item) => item.action)).toEqual(['UPDATE', 'UPDATE', 'CREATE']);
      expect(items.map((item) => item.version)).toEqual([3, 2, 1]);
      expect(items[0]?.actor).toEqual({ id: PREPARER, name: 'Preparer A' });
      expect(Number.isNaN(Date.parse(items[0]?.occurredAt ?? ''))).toBe(false);
      expect(items[0]?.sourceReference).toBe('Form 16 Part B');
      expect(items[0]?.changes).toEqual(
        expect.arrayContaining([
          { field: 'grossAmount', before: '950000.00', after: '960000.00' },
          { field: 'sourceReference', before: 'Manual entry', after: 'Form 16 Part B' },
        ]),
      );
      expect(items[0]?.changes.map((change) => change.field)).not.toContain('version');
      expect(items[1]?.changes).toEqual([
        { field: 'grossAmount', before: '900000.00', after: '950000.00' },
      ]);
      // A creation shows every recorded field arriving from nothing.
      expect(items[2]?.changes.find((change) => change.field === 'grossAmount')).toEqual({
        field: 'grossAmount',
        before: null,
        after: '900000.00',
      });
    });

    it('covers deduction claims and tax credits and never exposes fingerprints', async () => {
      const deduction = await history('reviewer-a', 'DEDUCTION_CLAIM', deductionId);
      expect(deduction.status).toBe(200);
      expect(deduction.body.items).toHaveLength(2);
      expect(deduction.body.items[0].changes).toEqual([
        { field: 'evidenceStatus', before: 'NOT_REVIEWED', after: 'SUPPORTED' },
      ]);
      const credit = await history('reviewer-a', 'TAX_CREDIT', creditId);
      expect(credit.status).toBe(200);
      expect(credit.body.items[0].changes).toEqual([
        { field: 'amountClaimed', before: '40000.00', after: '41000.00' },
      ]);
      expect(JSON.stringify(credit.body)).not.toContain('secret-fingerprint-value');
    });

    it('is readable by a read-only user and hidden from another firm and anonymous callers', async () => {
      expect((await history('readonly-a', 'INCOME_ITEM', incomeId)).status).toBe(200);
      expect((await history('partner-b', 'INCOME_ITEM', incomeId)).status).toBe(404);
      const anonymous = await request(server).get(
        `/api/v1/tax-cases/${target}/input-revisions?entityType=INCOME_ITEM&entityId=${incomeId}`,
      );
      expect(anonymous.status).toBe(401);
    });

    it('rejects unsupported or missing filters and offers no way to write', async () => {
      expect((await history('preparer-a', 'TAX_ELECTION', incomeId)).status).toBe(422);
      expect((await history('preparer-a', 'INCOME_ITEM', 'not-a-uuid')).status).toBe(422);
      const noEntity = await as('preparer-a').get(
        `/api/v1/tax-cases/${target}/input-revisions?entityType=INCOME_ITEM`,
      );
      expect(noEntity.status).toBe(422);
      const unknown = await history('preparer-a', 'INCOME_ITEM', randomUUID());
      expect(unknown.status).toBe(200);
      expect(unknown.body.items).toEqual([]);
      for (const method of ['post', 'patch', 'delete'] as const) {
        const url = `/api/v1/tax-cases/${target}/input-revisions`;
        const call = request(server)[method](url);
        const response = await call.set('x-test-session', 'preparer-a').send({});
        expect([404, 405]).toContain(response.status);
      }
    });

    it('cannot be altered by the application role', async () => {
      await expect(
        withTenant(pool, FIRM_A, (client) =>
          client.query(
            `UPDATE tax_input_revisions SET action_code = 'CREATE' WHERE entity_id = $1`,
            [incomeId],
          ),
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withTenant(pool, FIRM_A, (client) =>
          client.query(`DELETE FROM tax_input_revisions WHERE entity_id = $1`, [incomeId]),
        ),
      ).rejects.toThrow(/permission denied/i);
    });
  });
});

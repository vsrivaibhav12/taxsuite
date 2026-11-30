import { createHash, randomBytes, randomUUID } from 'node:crypto';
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

const connectionString = requireAppDatabaseUrl('api filing records lifecycle');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const REVIEWER_NO_MFA = randomUUID();
const READ_ONLY = randomUUID();
const PARTNER_A = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-F-${run}`;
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

function buildSchemaValidItr1Payload(pan: string): Record<string, unknown> {
  const zeroChapVia = {
    Section80C: 0,
    Section80CCC: 0,
    Section80CCDEmployeeOrSE: 0,
    Section80CCD1B: 0,
    Section80CCDEmployer: 0,
    Section80D: 0,
    Section80DD: 0,
    Section80DDB: 0,
    Section80E: 0,
    Section80EE: 0,
    Section80G: 0,
    Section80GG: 0,
    Section80GGA: 0,
    Section80GGC: 0,
    Section80U: 0,
    Section80TTA: 0,
    Section80TTB: 0,
    AnyOthSec80CCH: 0,
    TotalChapVIADeductions: 0,
  };
  return {
    ITR: {
      ITR1: {
        CreationInfo: {
          SWVersionNo: '1.0',
          SWCreatedBy: 'SW12345678',
          JSONCreatedBy: 'SW12345678',
          JSONCreationDate: '2026-07-15',
          IntermediaryCity: 'Bengaluru',
          Digest: '-',
        },
        Form_ITR1: {
          FormName: 'ITR-1',
          Description: 'For Individuals having Income from Salaries',
          AssessmentYear: '2026',
          SchemaVer: 'Ver1.0',
          FormVer: 'Ver1.0',
        },
        PersonalInfo: {
          AssesseeName: {
            FirstName: 'Asha',
            SurNameOrOrgName: 'Sharma',
          },
          PAN: pan,
          Address: {
            ResidenceNo: '12',
            LocalityOrArea: 'MG Road',
            CityOrTownOrDistrict: 'Bengaluru',
            StateCode: '15',
            CountryCode: '91',
            PinCode: 560001,
            CountryCodeMobile: 91,
            MobileNo: 9876543210,
            EmailAddress: 'asha@example.test',
          },
          SecondaryAdd: 'N',
          DOB: '1985-04-12',
          EmployerCategory: 'OTH',
        },
        FilingStatus: {
          ReturnFileSec: 11,
          OptOutNewTaxRegime: 'N',
          AsseseeRepFlg: 'N',
          ItrFilingDueDate: '2026-07-31',
        },
        ITR1_IncomeDeductions: {
          GrossSalary: 1500000,
          Salary: 1500000,
          NetSalary: 1500000,
          DeductionUs16: 75000,
          DeductionUs16ia: 75000,
          IncomeFromSal: 1425000,
          IncomeOthSrc: 0,
          GrossTotIncome: 1425000,
          GrossTotIncomeIncLTCG112A: 1425000,
          UsrDeductUndChapVIA: zeroChapVia,
          DeductUndChapVIA: {
            ...zeroChapVia,
            Section80EEA: 0,
            Section80EEB: 0,
          },
          TotalIncome: 1425000,
        },
        ITR1_TaxComputation: {
          TotalTaxPayable: 100000,
          Rebate87A: 0,
          TaxPayableOnRebate: 100000,
          EducationCess: 4000,
          GrossTaxLiability: 104000,
          Section89: 0,
          NetTaxLiability: 104000,
          TotalIntrstPay: 0,
          IntrstPay: {
            IntrstPayUs234A: 0,
            IntrstPayUs234B: 0,
            IntrstPayUs234C: 0,
            LateFilingFee234F: 0,
          },
          TotTaxPlusIntrstPay: 104000,
        },
        TaxPaid: {
          TaxesPaid: {
            AdvanceTax: 0,
            TDS: 100000,
            TCS: 0,
            SelfAssessmentTax: 4000,
            TotalTaxesPaid: 104000,
          },
          BalTaxPayable: 0,
        },
        Refund: {
          RefundDue: 0,
          BankAccountDtls: {
            AddtnlBankDetails: [
              {
                IFSCCode: 'HDFC0001234',
                BankName: 'Example Bank',
                BankAccountNo: '123456789012',
                AccountType: 'SB',
                UseForRefund: 'true',
              },
            ],
          },
        },
        Verification: {
          Declaration: {
            AssesseeVerName: 'Asha Sharma',
            FatherName: 'Ravi Sharma',
            AssesseeVerPAN: pan,
          },
          Capacity: 'S',
          Place: 'Bengaluru',
        },
      },
    },
  };
}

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
  'reviewer-no-mfa': {
    sessionId: `sess-reviewer-nomfa-${run}`,
    userId: REVIEWER_NO_MFA,
    firmId: FIRM_A,
    roles: ['REVIEWER'],
    mfaSatisfied: false,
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
    userId: PARTNER_A,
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

suite(
  'return package validation, gate-enforced download, approval and manual filing records',
  () => {
    let pool: Pool;
    let app: NestExpressApplication;
    let server: ReturnType<NestExpressApplication['getHttpServer']>;
    let protector: SensitiveFieldProtector;

    let caseId = '';
    let snapshotId = '';
    let runId = '';
    let reviewDraftPackageId = '';
    let filingPackageId = '';
    let filingPackageHash = '';
    let evidenceDocId = '';

    beforeAll(async () => {
      if (!connectionString) throw new Error('connection string missing');
      pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-filing-test' });
      protector = createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      });

      await pool.query(
        `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Reviewer A'), ($5,$6,'Reviewer No MFA'),
              ($7,$8,'Read Only A'), ($9,$10,'Partner A'), ($11,$12,'Partner B')`,
        [
          PREPARER,
          `preparer-filing-${run}@example.test`,
          REVIEWER,
          `reviewer-filing-${run}@example.test`,
          REVIEWER_NO_MFA,
          `reviewer-nomfa-${run}@example.test`,
          READ_ONLY,
          `readonly-filing-${run}@example.test`,
          PARTNER_A,
          `partner-filing-${run}@example.test`,
          OUTSIDER,
          `outsider-filing-${run}@example.test`,
        ],
      );

      await withTenant(pool, FIRM_A, async (client) => {
        await client.query(
          `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A Filing','Firm A Filing')`,
          [FIRM_A],
        );
        for (const [userId, roleCode] of [
          [PREPARER, 'TAX_PREPARER'],
          [REVIEWER, 'REVIEWER'],
          [REVIEWER_NO_MFA, 'REVIEWER'],
          [READ_ONLY, 'READ_ONLY'],
          [PARTNER_A, 'PARTNER'],
        ] as Array<[string, string]>) {
          await client.query(
            `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
            [FIRM_A, userId, roleCode],
          );
        }
      });

      await withTenant(pool, FIRM_B, async (client) => {
        await client.query(
          `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B Filing','Firm B Filing')`,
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

      app = await createApp({
        pool,
        sessionResolver: resolver,
        fieldProtector: protector,
      });
      await app.init();
      server = app.getHttpServer();

      // Create client, identity, case, snapshot, FINAL engineering run, and freeze REVIEW_DRAFT.
      const clientRes = await as('preparer-a').post('/api/v1/clients').send({
        clientKind: 'INDIVIDUAL',
        displayName: 'Filing Lifecycle Client',
        legalName: 'Sharma',
        pan: DRAFT_PAN,
        email: 'asha@example.test',
        mobile: '+91 98765 43210',
      });
      expect(clientRes.status).toBe(201);

      const identityRes = await as('preparer-a')
        .put(`/api/v1/clients/${clientRes.body.id}/taxpayer-identity`)
        .set('If-Match', '*')
        .send(DRAFT_IDENTITY);
      expect(identityRes.status).toBe(200);

      const caseRes = await as('preparer-a').post('/api/v1/tax-cases').send({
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
        ] as Array<[string, string, string]>) {
          await client.query(
            `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status,
                                  confirmed_by, confirmed_at, created_by)
           VALUES ($1,$2,to_jsonb($3::text),$4,'CONFIRMED',$5,now(),$5)`,
            [caseId, code, value, type, PREPARER],
          );
        }

        const docRow = await client.query<{ id: string }>(
          `INSERT INTO source_documents (firm_id, tax_case_id, document_type, original_filename,
                                       mime_type, file_size_bytes, object_storage_key, sha256_hex, status, uploaded_by)
         VALUES ($1, $2, 'ITR_V_ACKNOWLEDGEMENT', 'ack.pdf', 'application/pdf', 1024,
                 'firms/test/ack.pdf', $3, 'ACCEPTED', $4)
         RETURNING id`,
          [FIRM_A, caseId, 'b'.repeat(64), PREPARER],
        );
        evidenceDocId = docRow.rows[0]?.id as string;
      });

      await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/income-items`)
        .send({
          headCode: 'SALARY',
          sourceName: 'Example Analytics Pvt Ltd',
          grossAmount: '1500000.00',
          exemptAmount: '0.00',
          details: { employerName: 'Example Analytics Pvt Ltd', professionalTax: '2400.00' },
        });
      await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/tax-credits`).send({
        creditType: 'TDS',
        deductorOrBank: 'Example Analytics Pvt Ltd',
        amountClaimed: '100000.00',
      });
      await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/elections`)
        .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' });

      const snapshotRes = await as('preparer-a').post(
        `/api/v1/tax-cases/${caseId}/input-snapshots`,
      );
      expect(snapshotRes.status).toBe(201);
      snapshotId = snapshotRes.body.id;

      let etag = '"1"';
      for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
        const res = await as('preparer-a')
          .patch(`/api/v1/tax-cases/${caseId}`)
          .set('if-match', etag)
          .send({ status });
        expect(res.status).toBe(200);
        etag = res.headers.etag;
      }

      const calcRes = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/calculations`)
        .send({ ruleReleaseCode: RELEASE_CODE, snapshotId, mode: 'FINAL' });
      expect(calcRes.status).toBe(201);
      runId = calcRes.body.id;

      const freezeRes = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/calculations/${runId}/return-packages`)
        .send({});
      expect(freezeRes.status).toBe(201);
      reviewDraftPackageId = freezeRes.body.id;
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

    describe('REVIEW_DRAFT validation and gate refusals', () => {
      it('enforces authentication, RBAC and MFA on lifecycle routes', async () => {
        const base = `/api/v1/return-packages/${reviewDraftPackageId}`;
        expect((await request(server).get(base)).status).toBe(401);
        expect((await as('readonly-a').post(`${base}/validate`).send({})).status).toBe(403);
        expect((await as('readonly-a').get(`${base}/download`)).status).toBe(403);
        expect(
          (await as('preparer-a').post(`${base}/approve`).send({ decision: 'APPROVE' })).status,
        ).toBe(403);
        expect(
          (
            await as('reviewer-no-mfa')
              .post(`${base}/approve`)
              .send({ decision: 'APPROVE', note: 'Trying without MFA' })
          ).status,
        ).toBe(403);
        expect(
          (
            await as('preparer-a')
              .post(`${base}/filing-records`)
              .send({ filingMode: 'MANUAL_PORTAL', filingStatus: 'SUBMITTED' })
          ).status,
        ).toBe(403);
      });

      it('isolates return package lifecycle endpoints across firms with 404', async () => {
        const base = `/api/v1/return-packages/${reviewDraftPackageId}`;
        expect((await as('partner-b').get(base)).status).toBe(404);
        expect((await as('partner-b').post(`${base}/validate`).send({})).status).toBe(404);
        expect(
          (await as('partner-b').post(`${base}/approve`).send({ decision: 'APPROVE' })).status,
        ).toBe(404);
        expect((await as('partner-b').get(`${base}/download`)).status).toBe(404);
        expect(
          (
            await as('partner-b')
              .post(`${base}/filing-records`)
              .send({ filingMode: 'MANUAL_PORTAL', filingStatus: 'SUBMITTED' })
          ).status,
        ).toBe(404);
        expect((await as('partner-b').get(`${base}/filing-records`)).status).toBe(404);
      });

      it('decrypts in server scope, runs Draft-04 + business validation, and persists return_validation_runs', async () => {
        const res = await as('preparer-a')
          .post(`/api/v1/return-packages/${reviewDraftPackageId}/validate`)
          .send({});
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('FAILED');
        expect(Array.isArray(res.body.errors)).toBe(true);
        expect(res.body.errors.length).toBeGreaterThan(0);
        expect(res.body.errors[0]).toMatchObject({
          code: expect.stringMatching(/^SCHEMA_/),
          path: expect.stringMatching(/^\//),
          severity: 'ERROR',
          source: 'JSON_SCHEMA_DRAFT_04',
        });
        expect(JSON.stringify(res.body)).not.toContain(DRAFT_PAN);

        const persisted = await withTenant(pool, FIRM_A, async (client) =>
          client.query<{
            validator_name: string;
            validation_status: string;
            schema_errors: unknown[];
          }>(
            `SELECT validator_name, validation_status::text AS validation_status, schema_errors
             FROM return_validation_runs
            WHERE return_package_id = $1`,
            [reviewDraftPackageId],
          ),
        );
        expect(persisted.rows).toHaveLength(1);
        expect(persisted.rows[0]?.validation_status).toBe('FAILED');
        expect(persisted.rows[0]?.schema_errors.length).toBe(res.body.errors.length);

        const pkgRes = await as('readonly-a').get(
          `/api/v1/return-packages/${reviewDraftPackageId}`,
        );
        expect(pkgRes.status).toBe(200);
        expect(pkgRes.body).toMatchObject({
          id: reviewDraftPackageId,
          caseId,
          formCode: 'ITR-1',
          packageVersion: 1,
          validationStatus: 'FAILED',
          approvalStatus: 'PENDING',
          isLocked: false,
          downloadUrl: null,
          exportable: false,
        });
      });

      it('refuses download, filing approval, and filing record creation with 409 while gates are open', async () => {
        const dlRes = await as('reviewer-a').get(
          `/api/v1/return-packages/${reviewDraftPackageId}/download`,
        );
        expect(dlRes.status).toBe(409);
        expect(dlRes.body.detail).toMatch(/NOT_A_TAX_RESULT|REVIEW_DRAFT/);
        expect(dlRes.body.detail).toMatch(/FILING_APPROVAL/);

        const appRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${reviewDraftPackageId}/approve`)
          .send({ decision: 'APPROVE', note: 'Attempt on review draft' });
        expect(appRes.status).toBe(409);
        expect(appRes.body.detail).toMatch(/Open gates:/);

        const fileRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${reviewDraftPackageId}/filing-records`)
          .send({ filingMode: 'MANUAL_PORTAL', filingStatus: 'SUBMITTED' });
        expect(fileRes.status).toBe(409);

        const auditRows = await withTenant(pool, FIRM_A, async (client) =>
          client.query<{ action_code: string; reason: string | null }>(
            `SELECT action_code, reason FROM audit_events
            WHERE entity_id = $1
              AND action_code IN ('PACKAGE_PAYLOAD_REVEALED','PACKAGE_VALIDATED',
                                  'PACKAGE_DOWNLOAD_REFUSED','PACKAGE_FILING_APPROVAL_REFUSED')`,
            [reviewDraftPackageId],
          ),
        );
        const codes = auditRows.rows.map((r) => r.action_code);
        expect(codes).toEqual(
          expect.arrayContaining([
            'PACKAGE_PAYLOAD_REVEALED',
            'PACKAGE_VALIDATED',
            'PACKAGE_DOWNLOAD_REFUSED',
            'PACKAGE_FILING_APPROVAL_REFUSED',
          ]),
        );
      });
    });

    describe('gate-closed statutory FILING_PACKAGE lifecycle', () => {
      let statutoryRunId = '';
      let validPayload: Record<string, unknown>;

      beforeAll(async () => {
        validPayload = buildSchemaValidItr1Payload(DRAFT_PAN);
        filingPackageHash = sha256Canonical(validPayload);
        const encrypted = protector.protect(JSON.stringify(validPayload));

        // Seed approved statutory rule_release, form_schema_release, adapter_release, statutory run, and FILING_PACKAGE.
        const ruleReleaseRes = await pool.query<{ id: string }>(
          `INSERT INTO rule_releases (
           release_code, framework, release_status, income_period_start, effective_from,
           engine_compatibility, approved_by, approved_at
         ) VALUES ($1, 'ACT_1961', 'APPROVED', DATE '2025-04-01', DATE '2025-04-01', '*', $2, now())
         RETURNING id`,
          [`STATUTORY-TEST-${run}`, PARTNER_A],
        );
        const ruleReleaseId = ruleReleaseRes.rows[0]?.id as string;

        const schemaReleaseRes = await pool.query<{ id: string }>(
          `INSERT INTO form_schema_releases (
           framework, tax_period_code, form_code, utility_version, schema_version,
           schema_dialect, schema_object_key, schema_sha256, official_source_url,
           downloaded_at, is_approved, approved_by, approved_at
         ) VALUES (
           'ACT_1961', $1, 'ITR-1', '1.2.5', 'V1.1',
           'draft-04', 'schemas/ITR-1_2026_Main_V1.1.json', $2,
           'https://www.incometax.gov.in/test', now(), TRUE, $3, now()
         ) RETURNING id`,
          [PERIOD_CODE, CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256, PARTNER_A],
        );
        const formSchemaReleaseId = schemaReleaseRes.rows[0]?.id as string;

        const adapterReleaseRes = await pool.query<{ id: string }>(
          `INSERT INTO adapter_releases (
           form_schema_release_id, adapter_version, package_version,
           supported_engine_version, status, approved_by, approved_at
         ) VALUES ($1, '1.0.0', '1.0.0', '0.1.0', 'APPROVED', $2, now())
         RETURNING id`,
          [formSchemaReleaseId, PARTNER_A],
        );
        const adapterReleaseId = adapterReleaseRes.rows[0]?.id as string;

        await withTenant(pool, FIRM_A, async (client) => {
          const statRun = await client.query<{ id: string }>(
            `INSERT INTO calculation_runs (
             tax_case_id, rule_release_id, release_code, release_sha256, release_kind,
             result_status, engine_version, computation_mode, snapshot_id, snapshot_sha256,
             framework, period_code, run_sequence, request_key, computed_at,
             input_snapshot, input_sha256, output_snapshot, output_sha256,
             computation_status, created_by
           ) VALUES (
             $1, $2, $3, $4, 'STATUTORY',
             'STATUTORY', '0.1.0', 'FINAL', $5, $4,
             'ACT_1961', $6, 2, $4, now(),
             '{}'::jsonb, $4, '{}'::jsonb, $4,
             'SUCCEEDED', $7
           ) RETURNING id`,
            [
              caseId,
              ruleReleaseId,
              `STATUTORY-TEST-${run}`,
              'c'.repeat(64),
              snapshotId,
              PERIOD_CODE,
              PREPARER,
            ],
          );
          statutoryRunId = statRun.rows[0]?.id as string;

          const pkgRow = await client.query<{ id: string }>(
            `INSERT INTO return_packages (
             tax_case_id, calculation_run_id, form_schema_release_id, adapter_release_id,
             package_version, package_kind, form_code, adapter_version, schema_pin_id,
             schema_version, schema_sha256, schema_approval_status, calculation_output_sha256,
             result_status, payload_sha256, payload_ciphertext, key_id, mapping,
             validation_issue_count, identity_included, validation_status, created_by
           ) VALUES (
             $1, $2, $3, $4,
             2, 'FILING_PACKAGE', 'ITR-1', '1.0.0', $5,
             'V1.1', $6, 'APPROVED', $7,
             'STATUTORY', $8, $9, $10, '[]'::jsonb,
             0, TRUE, 'NOT_RUN', $11
           ) RETURNING id`,
            [
              caseId,
              statutoryRunId,
              formSchemaReleaseId,
              adapterReleaseId,
              CANDIDATE_ITR1_SCHEMA_V1_1.schemaReleaseId,
              CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256,
              'c'.repeat(64),
              filingPackageHash,
              encrypted.ciphertext,
              protector.keyId,
              PARTNER_A,
            ],
          );
          filingPackageId = pkgRow.rows[0]?.id as string;
        });
      });

      it('blocks approval and download before validation passes, then passes validation', async () => {
        const preApprove = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/approve`)
          .send({ decision: 'APPROVE', note: 'Before validation' });
        expect(preApprove.status).toBe(409);
        expect(preApprove.body.detail).toMatch(/validation/i);

        const valRes = await as('preparer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/validate`)
          .send({});
        expect(valRes.status).toBe(200);
        expect(valRes.body).toEqual({
          status: 'PASSED',
          errors: [],
          warnings: [],
        });

        // Download still refused before FILING_APPROVAL.
        const preDl = await as('preparer-a').get(
          `/api/v1/return-packages/${filingPackageId}/download`,
        );
        expect(preDl.status).toBe(409);
        expect(preDl.body.detail).toMatch(/FILING_APPROVAL/);
      });

      it('enforces no self-approval and payloadSha256 match, then approves and transitions case to APPROVED', async () => {
        const selfApprove = await as('partner-a')
          .post(`/api/v1/return-packages/${filingPackageId}/approve`)
          .send({
            decision: 'APPROVE',
            note: 'Self approval attempt',
            payloadSha256: filingPackageHash,
          });
        expect(selfApprove.status).toBe(409);
        expect(selfApprove.body.detail).toMatch(/preparer.*cannot approve/i);

        const hashMismatch = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/approve`)
          .send({
            decision: 'APPROVE',
            note: 'Wrong hash check',
            payloadSha256: 'd'.repeat(64),
          });
        expect(hashMismatch.status).toBe(409);
        expect(hashMismatch.body.detail).toMatch(/hash/i);

        const approveRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/approve`)
          .send({
            decision: 'APPROVE',
            note: 'Verified statutory ITR-1 payload against computation',
            payloadSha256: filingPackageHash,
          });
        expect(approveRes.status).toBe(200);
        expect(approveRes.body).toMatchObject({
          id: filingPackageId,
          validationStatus: 'PASSED',
          approvalStatus: 'APPROVED',
          isLocked: true,
          exportable: true,
          downloadUrl: `/api/v1/return-packages/${filingPackageId}/download`,
        });

        const caseRes = await as('reviewer-a').get(`/api/v1/tax-cases/${caseId}`);
        expect(caseRes.status).toBe(200);
        expect(caseRes.body.status).toBe('APPROVED');
      });

      it('downloads the approved ITR JSON payload and audits reveal + download', async () => {
        const dlRes = await as('preparer-a').get(
          `/api/v1/return-packages/${filingPackageId}/download`,
        );
        expect(dlRes.status).toBe(200);
        expect(dlRes.headers['x-payload-sha256']).toBe(filingPackageHash);
        expect(dlRes.headers['content-disposition']).toMatch(/return-package-ITR-1-v2\.json/);
        expect(dlRes.body).toEqual(validPayload);
        // The body is the canonical text that was hashed at approval, so it can be re-verified.
        expect(createHash('sha256').update(dlRes.text, 'utf8').digest('hex')).toBe(
          filingPackageHash,
        );
      });

      it('rejects ERI/credential payloads, persists manual filing records, transitions case to FILED, and audits', async () => {
        const eriRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/filing-records`)
          .send({ filingMode: 'ERI_API', filingStatus: 'SUBMITTED' });
        expect(eriRes.status).toBe(422);

        const credRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/filing-records`)
          .send({
            filingMode: 'MANUAL_PORTAL',
            filingStatus: 'SUBMITTED',
            portalPassword: 'never-allowed',
          });
        expect(credRes.status).toBe(422);

        const filedRes = await as('reviewer-a')
          .post(`/api/v1/return-packages/${filingPackageId}/filing-records`)
          .send({
            filingMode: 'MANUAL_PORTAL',
            filingStatus: 'SUBMITTED',
            acknowledgementNumber: '123456789012345',
            submittedAt: '2026-07-20T10:30:00.000Z',
            verificationMethod: 'AADHAAR_OTP',
            evidenceDocumentId: evidenceDocId,
            note: 'Uploaded exported ITR-1 JSON on e-Filing portal',
          });
        expect(filedRes.status).toBe(201);
        expect(filedRes.body).toMatchObject({
          returnPackageId: filingPackageId,
          filingMode: 'MANUAL_PORTAL',
          filingStatus: 'SUBMITTED',
          acknowledgementNumber: '123456789012345',
          submittedAt: '2026-07-20T10:30:00.000Z',
          verificationMethod: 'AADHAAR_OTP',
          evidenceDocumentId: evidenceDocId,
        });

        const caseRes = await as('reviewer-a').get(`/api/v1/tax-cases/${caseId}`);
        expect(caseRes.status).toBe(200);
        expect(caseRes.body.status).toBe('FILED');

        const verifiedRes = await as('partner-a')
          .post(`/api/v1/return-packages/${filingPackageId}/filing-records`)
          .send({
            filingMode: 'MANUAL_JSON',
            ackNumber: '123456789012345',
            filedAt: '2026-07-20T10:30:00.000Z',
            verificationMethod: 'AADHAAR_OTP',
            verificationDate: '2026-07-20T10:45:00.000Z',
            filingStatus: 'VERIFIED',
          });
        expect(verifiedRes.status).toBe(201);
        expect(verifiedRes.body.filingMode).toBe('MANUAL_PORTAL');
        expect(verifiedRes.body.filingStatus).toBe('VERIFIED');

        const listRes = await as('readonly-a').get(
          `/api/v1/return-packages/${filingPackageId}/filing-records`,
        );
        expect(listRes.status).toBe(200);
        expect(listRes.body.items).toHaveLength(2);

        const auditRows = await withTenant(pool, FIRM_A, async (client) =>
          client.query<{ action_code: string; after_json: unknown }>(
            `SELECT action_code, after_json FROM audit_events
            WHERE tax_case_id = $1
              AND action_code IN ('PACKAGE_DOWNLOADED','FILING_RECORD_CREATED')`,
            [caseId],
          ),
        );
        expect(auditRows.rows.map((r) => r.action_code)).toEqual(
          expect.arrayContaining(['PACKAGE_DOWNLOADED', 'FILING_RECORD_CREATED']),
        );
        expect(JSON.stringify(auditRows.rows)).not.toContain(DRAFT_PAN);
      });
    });
  },
);

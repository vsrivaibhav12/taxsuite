import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api other sources');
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

suite('other sources schedule through the API and the engine preview', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let snapshotId = '';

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
    };
  }

  async function openCase(label: string, periodCode = PERIOD_CODE): Promise<string> {
    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: label });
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

  const items: Record<string, { id: string; etag: string }> = {};

  async function addItem(key: string, body: Record<string, unknown>): Promise<void> {
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({ headCode: 'OTHER_SOURCES', exemptAmount: '0.00', ...body });
    expect(response.status).toBe(201);
    items[key] = { id: response.body.id, etag: response.headers.etag as string };
  }

  it('records the three categories with provenance and decimal strings', async () => {
    caseId = await openCase('Other Sources Client');
    await seedConfirmedFacts(caseId);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Synthetic Employer',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Synthetic Employer' },
      })
      .expect(201);
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/tax-credits`)
      .send({ creditType: 'TDS', deductorOrBank: 'Synthetic Employer', amountClaimed: '100000.00' })
      .expect(201);

    await addItem('savings', {
      subheadCode: 'BANK_INTEREST',
      sourceName: 'Synthetic Bank',
      grossAmount: '20000.00',
      sourceReference: 'Manual entry',
      details: { sourceCategory: 'SAVINGS_ACCOUNT_INTEREST', accountReference: 'XXXX1234' },
    });
    await addItem('fd', {
      subheadCode: 'FIXED_DEPOSIT_INTEREST',
      sourceName: 'Synthetic Bank',
      grossAmount: '30000.00',
      sourceReference: 'Manual entry',
      details: { sourceCategory: 'FIXED_DEPOSIT_INTEREST' },
    });
    await addItem('dividend', {
      subheadCode: 'DIVIDEND',
      sourceName: 'Synthetic Fund',
      grossAmount: '5000.00',
      sourceReference: 'Manual entry',
      details: { sourceCategory: 'DIVIDEND' },
    });

    const listed = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/income-items`);
    const others = listed.body.items.filter(
      (item: { headCode: string }) => item.headCode === 'OTHER_SOURCES',
    );
    expect(others).toHaveLength(3);
    for (const item of others) {
      expect(item.grossAmount).toMatch(/^\d+\.\d{2}$/);
      expect(item.sourceReference).toBe('Manual entry');
      expect(item.details.sourceCategory).toBeTruthy();
    }
  });

  it('rejects a non-decimal amount and a stale write, and audits the edit', async () => {
    const bad = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/income-items`).send({
      headCode: 'OTHER_SOURCES',
      subheadCode: 'DIVIDEND',
      sourceName: 'X',
      grossAmount: '1,000',
      exemptAmount: '0.00',
    });
    expect(bad.status).toBe(422);

    const patched = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseId}/income-items/${items.dividend!.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', items.dividend!.etag)
      .send({ grossAmount: '5500.00' });
    expect(patched.status).toBe(200);
    expect(patched.body.grossAmount).toBe('5500.00');

    const stale = await as('preparer-a')
      .patch(`/api/v1/tax-cases/${caseId}/income-items/${items.dividend!.id}`)
      .set('content-type', 'application/merge-patch+json')
      .set('if-match', items.dividend!.etag)
      .send({ grossAmount: '9999.00' });
    expect(stale.status).toBe(412);
    items.dividend = { id: items.dividend!.id, etag: patched.headers.etag as string };

    const revisions = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM tax_input_revisions WHERE entity_id = $1`,
        [items.dividend!.id],
      ),
    );
    expect(Number(revisions.rows[0]?.n)).toBeGreaterThanOrEqual(2);
  });

  it('previews other sources with the categories kept distinct', async () => {
    await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' })
      .expect(201);
    const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/input-snapshots`);
    expect(snapshot.status).toBe(201);
    snapshotId = snapshot.body.id;

    const run = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: RELEASE_CODE, snapshotId, mode: 'PREVIEW' });
    expect(run.status).toBe(201);
    expect(run.body.status).toBe('SUCCEEDED');
    expect(run.body.disclaimer).toMatch(/NOT A TAX RESULT/);

    const trace = run.body.output.trace as Array<{
      lineCode: string;
      amount?: string;
      explanation: string;
    }>;
    const other = trace.find((line) => line.lineCode === 'OTHER_SOURCES.TAXABLE');
    // 20000.00 savings + 30000.00 fixed deposit + 5500.00 dividends, all recorded as entered.
    expect(other?.amount).toBe('55500.00');
    // Only the savings category feeds the engine's bank-interest component.
    expect(other?.explanation).toContain('bank interest 20000.00');
    expect(run.body.output.incomeByHead.OTHER_SOURCES).toBe('55500.00');
    expect(run.body.output.computationMode).toBe('PREVIEW');
  });
});

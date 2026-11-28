import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api capital-loss carry-forward');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
// Income year 2025-26 is a financial year under the 1961 Act; 2026-27 is a tax year under the 2025 Act.
// The statutory release matches the period code exactly, so these are the real codes, not suffixed ones.
const PERIOD_CODE = 'FY2025-26';
const NEXT_PERIOD_CODE = 'TY2026-27';
const STATUTORY_RELEASE = 'ACT1961.AY2026-27.R1';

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

suite('capital-loss carry-forward against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let clientId = '';
  let caseId = '';
  let nextCaseId = '';
  let otherClientCaseId = '';
  let finalRunId = '';
  let previewRunId = '';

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
       VALUES ($1,$2,'Preparer A'), ($3,$4,'Reviewer A'), ($5,$6,'Read Only A'), ($7,$8,'Partner B')`,
      [
        PREPARER,
        `preparer-cf-${run}@example.test`,
        REVIEWER,
        `reviewer-cf-${run}@example.test`,
        READ_ONLY,
        `readonly-cf-${run}@example.test`,
        OUTSIDER,
        `outsider-cf-${run}@example.test`,
      ],
    );
    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A CF','Firm A CF')`,
        [FIRM_A],
      );
      for (const [userId, roleCode] of [
        [PREPARER, 'TAX_PREPARER'],
        [REVIEWER, 'REVIEWER'],
        [READ_ONLY, 'READ_ONLY'],
      ] as Array<[string, string]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM_A, userId, roleCode],
        );
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B CF','Firm B CF')`,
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
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1, DATE '2025-04-01', DATE '2026-03-31', 'AY 2026-27', TRUE)
       ON CONFLICT (period_code) DO NOTHING`,
      [PERIOD_CODE],
    );
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                tax_year_label, is_open_for_new_cases)
       VALUES ('ACT_2025','TAX_YEAR',$1, DATE '2026-04-01', DATE '2027-03-31', 'TY 2026-27', TRUE)
       ON CONFLICT (period_code) DO NOTHING`,
      [NEXT_PERIOD_CODE],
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

  async function openClient(label: string): Promise<string> {
    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: label });
    expect(client.status).toBe(201);
    return client.body.id;
  }

  async function openCase(forClient: string, periodCode: string): Promise<string> {
    const taxCase = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId: forClient,
      periodCode,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(taxCase.status).toBe(201);
    return taxCase.body.id;
  }

  async function sell(input: Record<string, unknown>) {
    const response = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
      .send({
        transactionType: 'TRANSFER',
        transferExpenses: '0.00',
        improvementCost: '0.00',
        sttAmount: '0.00',
        ...input,
      });
    expect(response.status).toBe(201);
  }

  it('prepares a FY2025-26 case that ends the year with short- and long-term capital losses', async () => {
    clientId = await openClient('Carry Forward Client');
    caseId = await openCase(clientId, PERIOD_CODE);
    nextCaseId = await openCase(clientId, NEXT_PERIOD_CODE);
    otherClientCaseId = await openCase(await openClient('Someone Else'), NEXT_PERIOD_CODE);

    // Listed shares sold within a year at a loss of 50,000, and held longer at a loss of 100,000.
    await sell({
      assetClass: 'LISTED_EQUITY',
      acquisitionDate: '2025-06-01',
      transferDate: '2025-09-01',
      grossConsideration: '100000.00',
      acquisitionCost: '150000.00',
    });
    await sell({
      assetClass: 'LISTED_EQUITY',
      acquisitionDate: '2023-01-10',
      transferDate: '2025-10-01',
      grossConsideration: '200000.00',
      acquisitionCost: '300000.00',
    });
    // A loss from an earlier year, still inside the eight-year window.
    const earlier = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/losses`)
      .send({
        lossHeadCode: 'CAPITAL_GAINS_LTCL',
        lossTypeCode: 'BROUGHT_FORWARD',
        originPeriodCode: 'FY2022-23',
        openingAmount: '60000.00',
        utilisedAmount: '0.00',
        closingAmount: '60000.00',
        verifiedStatus: 'VERIFIED',
      });
    expect(earlier.status).toBe(201);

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
    });
    // The supported slices need a salary item; capital losses cannot be set off against it.
    const salary = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/income-items`)
      .send({
        headCode: 'SALARY',
        sourceName: 'Example Analytics Pvt Ltd',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Example Analytics Pvt Ltd', professionalTax: '2400.00' },
      });
    expect(salary.status).toBe(201);
    const credit = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/tax-credits`).send({
      creditType: 'TDS',
      deductorOrBank: 'Example Analytics Pvt Ltd',
      amountClaimed: '100000.00',
    });
    expect(credit.status).toBe(201);
    const election = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' });
    expect(election.status).toBe(201);

    const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${caseId}/input-snapshots`);
    expect(snapshot.status, JSON.stringify(snapshot.body)).toBe(201);

    let etag = '"1"';
    for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
      const transition = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}`)
        .set('if-match', etag)
        .send({ status });
      expect(transition.status, JSON.stringify(transition.body)).toBe(200);
      etag = transition.headers.etag as string;
    }

    const preview = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({ ruleReleaseCode: STATUTORY_RELEASE, snapshotId: snapshot.body.id, mode: 'PREVIEW' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    previewRunId = preview.body.id;

    const final = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations`)
      .send({
        ruleReleaseCode: STATUTORY_RELEASE,
        snapshotId: snapshot.body.id,
        mode: 'FINAL',
        forceNewRun: true,
      });
    expect(final.status, JSON.stringify(final.body)).toBe(201);
    expect(final.body.status, JSON.stringify(final.body).slice(0, 3000)).toBe('SUCCEEDED');
    finalRunId = final.body.id;
    expect(final.body.output.selectedRegimeDetail.capitalGains.carryForward).toEqual({
      shortTerm: '50000.00',
      longTerm: '100000.00',
    });
  });

  it('proposes the current-year losses and the unabsorbed brought-forward loss', async () => {
    const response = await as('preparer-a').get(
      `/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`,
    );
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({
      caseId,
      runId: finalRunId,
      sourcePeriodCode: PERIOD_CODE,
      nextPeriodCode: NEXT_PERIOD_CODE,
      computationMode: 'FINAL',
    });
    expect(
      response.body.items.map((item: { source: string; lossTypeCode: string; amount: string }) => [
        item.source,
        item.lossTypeCode,
        item.amount,
      ]),
    ).toEqual([
      ['CURRENT_YEAR', 'SHORT_TERM', '50000.00'],
      ['CURRENT_YEAR', 'LONG_TERM', '100000.00'],
      ['BROUGHT_FORWARD', 'LONG_TERM', '60000.00'],
    ]);
  });

  it('records the losses in the next-year case once, as unverified, and leaves no duplicate on repeat', async () => {
    const first = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: nextCaseId });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.created).toBe(true);
    expect(first.body.items).toHaveLength(3);

    const stored = await as('preparer-a').get(`/api/v1/tax-cases/${nextCaseId}/losses`);
    expect(stored.status).toBe(200);
    expect(stored.body.items).toHaveLength(3);
    for (const item of stored.body.items) {
      expect(item).toMatchObject({
        lossTypeCode: 'BROUGHT_FORWARD',
        verifiedStatus: 'UNVERIFIED',
        utilisedAmount: '0.00',
      });
      expect(item.details.sourceRunId).toBe(finalRunId);
    }
    expect(
      stored.body.items
        .map((item: { lossHeadCode: string; originPeriodCode: string; closingAmount: string }) => [
          item.lossHeadCode,
          item.originPeriodCode,
          item.closingAmount,
        ])
        .sort(),
    ).toEqual(
      [
        ['CAPITAL_GAINS_STCL', PERIOD_CODE, '50000.00'],
        ['CAPITAL_GAINS_LTCL', PERIOD_CODE, '100000.00'],
        ['CAPITAL_GAINS_LTCL', 'FY2022-23', '60000.00'],
      ].sort(),
    );

    const again = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: nextCaseId });
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);
    expect(again.body.items).toHaveLength(3);
    const afterRepeat = await as('preparer-a').get(`/api/v1/tax-cases/${nextCaseId}/losses`);
    expect(afterRepeat.body.items).toHaveLength(3);
  });

  it('refuses a preview run, another client, a wrong-year case, and a bad body', async () => {
    const preview = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${previewRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: nextCaseId });
    expect(preview.status).toBe(409);

    const otherClient = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: otherClientCaseId });
    expect(otherClient.status).toBe(409);

    const sameYear = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: caseId });
    expect(sameYear.status).toBe(409);

    const badBody = await as('preparer-a')
      .post(`/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`)
      .send({ targetCaseId: 'not-a-uuid' });
    expect(badBody.status).toBe(422);
  });

  it('computes a case whose only income is a capital-asset transfer', async () => {
    const gainsClient = await openClient('Capital Gains Only Client');
    const gainsCase = await openCase(gainsClient, PERIOD_CODE);
    const sale = await as('preparer-a')
      .post(`/api/v1/tax-cases/${gainsCase}/capital-transactions`)
      .send({
        assetClass: 'LISTED_EQUITY',
        transactionType: 'TRANSFER',
        acquisitionDate: '2025-06-01',
        transferDate: '2025-09-01',
        grossConsideration: '400000.00',
        acquisitionCost: '300000.00',
        transferExpenses: '0.00',
        improvementCost: '0.00',
        sttAmount: '0.00',
      });
    expect(sale.status).toBe(201);
    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO tax_facts (tax_case_id, fact_code, fact_value, value_type, status,
                                confirmed_by, confirmed_at, created_by)
         VALUES ($1,'ITR_FILING_DATE',to_jsonb('2026-07-31'::text),'DATE','CONFIRMED',$2,now(),$2),
                ($1,'ITR_DUE_DATE',to_jsonb('2026-07-31'::text),'DATE','CONFIRMED',$2,now(),$2)`,
        [gainsCase, PREPARER],
      );
    });
    const election = await as('preparer-a')
      .post(`/api/v1/tax-cases/${gainsCase}/elections`)
      .send({ electionCode: 'REGIME_PREFERENCE', selectedValue: 'NEW_REGIME' });
    expect(election.status).toBe(201);
    const snapshot = await as('preparer-a').post(`/api/v1/tax-cases/${gainsCase}/input-snapshots`);
    expect(snapshot.status, JSON.stringify(snapshot.body)).toBe(201);
    const preview = await as('preparer-a')
      .post(`/api/v1/tax-cases/${gainsCase}/calculations`)
      .send({ ruleReleaseCode: STATUTORY_RELEASE, snapshotId: snapshot.body.id, mode: 'PREVIEW' });
    expect(preview.status, JSON.stringify(preview.body).slice(0, 1500)).toBe(201);
    expect(preview.body.status).toBe('SUCCEEDED');
    expect(preview.body.output.incomeByHead.CAPITAL_GAINS).toBe('100000.00');
  });

  it('enforces permissions and firm isolation', async () => {
    const url = `/api/v1/tax-cases/${caseId}/calculations/${finalRunId}/capital-loss-carry-forward`;
    expect((await request(server).get(url)).status).toBe(401);
    expect((await as('readonly-a').get(url)).status).toBe(200);
    expect((await as('readonly-a').post(url).send({ targetCaseId: nextCaseId })).status).toBe(403);
    expect((await as('partner-b').get(url)).status).toBe(404);
    expect((await as('partner-b').post(url).send({ targetCaseId: nextCaseId })).status).toBe(404);
  });
});

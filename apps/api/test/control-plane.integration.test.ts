import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api control plane');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const PARTNER_A = randomUUID();
const PARTNER_B = randomUUID();

const SOURCE_INPUT = {
  sourceKey: `FA-2026-${run}`,
  title: 'Finance Act 2026 research evidence',
  track: 'ACT_1961',
  instrumentNumber: 'Act No. 4 of 2026',
  gazetteId: 'CG-DL-E-31032026-271439',
  publicationDate: '2026-03-30',
  officialUrl: 'https://egazette.gov.in/WriteReadData/2026/271439.pdf',
  localPath: `.dev/stage0a-research/finance-act-2026-egazette.pdf`,
  sha256: 'f01136356e61b2534328153941a68f13afd06fe8587d347757c89101d9cc564f',
  byteSize: 1600615,
  retrievalRoute: 'official e-Gazette research retrieval',
  retrievedAt: '2026-11-23T14:49:19.000Z',
  applicabilitySummary: 'AY 2026-27 annual rates require CA approval',
};

function farFuture(): string {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}

function session(userId: string, firmId: string, role: string, mfa = false): ServerSession {
  return {
    sessionId: `sess-${role}-${userId}`,
    userId,
    firmId,
    roles: [role],
    mfaSatisfied: mfa,
    expiresAt: farFuture(),
  };
}

const SESSIONS: Record<string, ServerSession> = {
  'preparer-a': session(PREPARER, FIRM_A, 'TAX_PREPARER'),
  'reviewer-a': session(REVIEWER, FIRM_A, 'REVIEWER', true),
  'readonly-a': session(READ_ONLY, FIRM_A, 'READ_ONLY'),
  'partner-a': session(PARTNER_A, FIRM_A, 'PARTNER', true),
  'partner-b': session(PARTNER_B, FIRM_B, 'PARTNER', true),
};

const resolver: SessionResolver = {
  async resolve(request_) {
    const key = request_.header('x-test-session');
    return key ? (SESSIONS[key] ?? null) : null;
  },
};

suite('Stage 0B control plane against PostgreSQL and RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  function as(roleKey: string) {
    return {
      get: (url: string) => request(server).get(url).set('x-test-session', roleKey),
      post: (url: string) => request(server).post(url).set('x-test-session', roleKey),
      patch: (url: string) => request(server).patch(url).set('x-test-session', roleKey),
    };
  }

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
       VALUES ($1,$2,'Control Preparer'), ($3,$4,'Control Reviewer'), ($5,$6,'Control Read Only'),
              ($7,$8,'Control Partner A'), ($9,$10,'Control Partner B')`,
      [
        PREPARER,
        `control-preparer-${run}@example.test`,
        REVIEWER,
        `control-reviewer-${run}@example.test`,
        READ_ONLY,
        `control-readonly-${run}@example.test`,
        PARTNER_A,
        `control-partner-a-${run}@example.test`,
        PARTNER_B,
        `control-partner-b-${run}@example.test`,
      ],
    );
    for (const [firmId, name, members] of [
      [
        FIRM_A,
        'Control Plane Firm A',
        [
          [PREPARER, 'TAX_PREPARER'],
          [REVIEWER, 'REVIEWER'],
          [READ_ONLY, 'READ_ONLY'],
          [PARTNER_A, 'PARTNER'],
        ],
      ],
      [FIRM_B, 'Control Plane Firm B', [[PARTNER_B, 'PARTNER']]],
    ] as Array<[string, string, Array<[string, string]>]>) {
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

  it('computes blocked readiness for every read role and seeds recovery controls', async () => {
    const readiness = await as('readonly-a').get('/api/v1/control-plane/readiness');
    expect(readiness.status).toBe(200);
    expect(readiness.body.stage0bStatus).toBe('BLOCKED');
    expect(readiness.body.recovery.total).toBeGreaterThanOrEqual(7);

    const recovery = await as('readonly-a').get('/api/v1/control-plane/recovery-controls');
    expect(recovery.status).toBe(200);
    expect(recovery.body.items.map((item: { controlKey: string }) => item.controlKey)).toContain(
      'NODE22_PDF_TIMEOUT',
    );
  });

  it('enforces source-evidence permissions and walks the evidence states', async () => {
    const forbidden = await as('preparer-a').post('/api/v1/control-plane/source-artifacts').send(SOURCE_INPUT);
    expect(forbidden.status).toBe(403);

    const created = await as('partner-a')
      .post('/api/v1/control-plane/source-artifacts')
      .send(SOURCE_INPUT);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('RESEARCH_RETRIEVED');

    const archived = await as('partner-a')
      .post(`/api/v1/control-plane/source-artifacts/${created.body.id}/archive`)
      .send({ version: created.body.version });
    expect(archived.status).toBe(200);
    expect(archived.body.status).toBe('ARCHIVED');

    const identity = await as('partner-a')
      .post(`/api/v1/control-plane/source-artifacts/${created.body.id}/identity-confirmation`)
      .send({ version: archived.body.version });
    expect(identity.status).toBe(200);
    expect(identity.body.identityCheckedBy).toBe(PARTNER_A);

    const confirmed = await as('reviewer-a')
      .post(`/api/v1/control-plane/source-artifacts/${created.body.id}/ca-confirmation`)
      .send({ version: identity.body.version });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('CA_CONFIRMED');
    expect(confirmed.body.caStatus).toBe('CA_CONFIRMED');
  });

  it('requires an independent reviewer answer for a CA decision', async () => {
    const created = await as('preparer-a').post('/api/v1/control-plane/ca-decisions').send({
      decisionCode: `Q1-${run}`,
      track: 'ACT_1961',
      title: 'Retrieval route',
      question: 'Which source route may the owner use?',
      proposedAnswer: 'Manual owner retrieval from an official host',
    });
    expect(created.status).toBe(201);

    const selfDecision = await as('preparer-a')
      .post(`/api/v1/control-plane/ca-decisions/${created.body.id}`)
      .send({ version: created.body.version, status: 'ANSWERED', rationale: 'self answer' });
    expect(selfDecision.status).toBe(403);

    const reviewerCreate = await as('reviewer-a').post('/api/v1/control-plane/ca-decisions').send({
      decisionCode: `Q2-${run}`,
      track: 'BOTH',
      title: 'Evidence state',
      question: 'May research-only bytes support a release?',
      proposedAnswer: 'No',
    });
    expect(reviewerCreate.status).toBe(201);
    const selfReviewer = await as('reviewer-a')
      .post(`/api/v1/control-plane/ca-decisions/${reviewerCreate.body.id}`)
      .send({ version: reviewerCreate.body.version, status: 'DISPUTED', rationale: 'own question' });
    expect(selfReviewer.status).toBe(403);

    const answered = await as('reviewer-a')
      .post(`/api/v1/control-plane/ca-decisions/${created.body.id}`)
      .send({
        version: created.body.version,
        status: 'ANSWERED',
        rationale: 'Manual owner retrieval from an official host is approved.',
      });
    expect(answered.status).toBe(200);
    expect(answered.body.status).toBe('ANSWERED');
    expect(answered.body.decidedBy).toBe(REVIEWER);
  });

  it('walks golden-case intake through independent expected values and CA approval', async () => {
    const created = await as('preparer-a').post('/api/v1/control-plane/golden-cases').send({
      fixtureId: `GOLD-${run}-001`,
      caseLabel: 'Synthetic salary baseline',
      framework: 'ACT_1961',
      periodCode: 'AY2026-27',
      formCode: 'ITR-1',
      authorizationReference: 'AUTHORISED-SYNTHETIC-CASE',
      anonymisationAttestation: 'All direct identifiers are synthetic or removed.',
      sourceLineage: 'Engineering synthetic candidate only',
    });
    expect(created.status).toBe(201);

    const expected = await as('preparer-a')
      .post(`/api/v1/control-plane/golden-cases/${created.body.id}/expected-results`)
      .send({
        version: created.body.version,
        expectedValues: { grossTotalIncome: '1200000.00', taxPayable: '85000.00' },
      });
    expect(expected.status).toBe(200);
    expect(expected.body.status).toBe('EXPECTED_RECORDED');
    expect(expected.body.payloadHash).toMatch(/^[0-9a-f]{64}$/);

    const submitterApproval = await as('preparer-a')
      .post(`/api/v1/control-plane/golden-cases/${created.body.id}/ca-decision`)
      .send({ version: expected.body.version, status: 'CA_APPROVED', note: 'self approval' });
    expect(submitterApproval.status).toBe(403);

    const approved = await as('reviewer-a')
      .post(`/api/v1/control-plane/golden-cases/${created.body.id}/ca-decision`)
      .send({
        version: expected.body.version,
        status: 'CA_APPROVED',
        note: 'Expected values independently recomputed and approved.',
      });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('CA_APPROVED');
    expect(approved.body.caCheckedBy).toBe(REVIEWER);
  });

  it('requires evidence when a recovery control is marked passed', async () => {
    const controls = await as('partner-a').get('/api/v1/control-plane/recovery-controls');
    const node22 = controls.body.items.find(
      (item: { controlKey: string }) => item.controlKey === 'NODE22_PDF_TIMEOUT',
    );

    const noEvidence = await as('partner-a')
      .patch(`/api/v1/control-plane/recovery-controls/${node22.id}`)
      .send({ version: node22.version, requiredStatus: 'PASSED', evidenceReference: '' });
    expect(noEvidence.status).toBe(422);

    const updated = await as('partner-a')
      .patch(`/api/v1/control-plane/recovery-controls/${node22.id}`)
      .send({
        version: node22.version,
        requiredStatus: 'PASSED',
        evidenceReference: 'Node 22 headed PDF rerun evidence reference',
      });
    expect(updated.status).toBe(200);
    expect(updated.body.requiredStatus).toBe('PASSED');
    expect(updated.body.testedBy).toBe(PARTNER_A);
  });

  it('isolates control-plane records between firms', async () => {
    const created = await as('partner-a')
      .post('/api/v1/control-plane/source-artifacts')
      .send({ ...SOURCE_INPUT, sourceKey: `ISOLATED-${run}` });
    expect(created.status).toBe(201);

    const firmBList = await as('partner-b').get('/api/v1/control-plane/source-artifacts');
    expect(firmBList.status).toBe(200);
    expect(firmBList.body.items.map((item: { id: string }) => item.id)).not.toContain(
      created.body.id,
    );

    const crossFirmTransition = await as('partner-b')
      .post(`/api/v1/control-plane/source-artifacts/${created.body.id}/archive`)
      .send({ version: created.body.version });
    expect(crossFirmTransition.status).toBe(404);
  });
});

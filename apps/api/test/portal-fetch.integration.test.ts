import { createCipheriv, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requireAppDatabaseUrl, withTenant } from '@taxsuite/database';
import {
  SYNTHETIC_AIS_OFFICIAL_JSON,
  SYNTHETIC_FORM26AS_TEXT,
  SYNTHETIC_PREFILL_OFFICIAL_JSON,
} from '@taxsuite/document-ingestion';
import { SignatureContentScanner, createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  PortalAcquisition,
  PortalAcquisitionHooks,
  PortalDownload,
  PortalFetchRunRecord,
} from '@taxsuite/application';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api portal fetch');
const suite = connectionString ? describe : describe.skip;
const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-PF-${run}`;
const STORAGE_ROOT = path.resolve(process.cwd(), '.dev', `storage-portal-fetch-${run}`);
const PAN = 'ABCDE1234F';
const DOB = '1985-04-12';
const farFuture = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

const SESSIONS: Record<string, ServerSession> = {
  preparer: {
    sessionId: `sess-preparer-${run}`,
    userId: PREPARER,
    firmId: FIRM_A,
    roles: ['TAX_PREPARER'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  readonly: {
    sessionId: `sess-readonly-${run}`,
    userId: READ_ONLY,
    firmId: FIRM_A,
    roles: ['READ_ONLY'],
    mfaSatisfied: false,
    expiresAt: farFuture(),
  },
  outsider: {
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

function encryptedAis(): Buffer {
  const root = {
    ...SYNTHETIC_AIS_OFFICIAL_JSON,
    metadata: { loggedInPan: PAN },
    header: { columnLabel: ['Financial Year '], columnData: ['2025-26'] },
  };
  const iv = Buffer.alloc(16, 7);
  const salt = Buffer.alloc(16, 11);
  const key = pbkdf2Sync(`${PAN.toLowerCase()}GQ39%*g12041985`, salt, 1000, 32, 'sha256');
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(root), 'utf8'), cipher.final()]);
  return Buffer.concat([
    Buffer.from(iv.toString('hex'), 'ascii'),
    Buffer.from(salt.toString('hex'), 'ascii'),
    Buffer.from(ciphertext.toString('base64'), 'utf8'),
  ]);
}

class FakeAcquisition implements PortalAcquisition {
  async execute(run_: PortalFetchRunRecord, hooks: PortalAcquisitionHooks): Promise<void> {
    for (const artifact of run_.artifacts) {
      await hooks.onState(artifact.id, { fetchStatus: 'PORTAL_REQUESTED', attemptCount: 1 });
      let bytes: Buffer;
      if (artifact.kind === 'PREFILL_JSON') {
        bytes = Buffer.from(JSON.stringify({ ...SYNTHETIC_PREFILL_OFFICIAL_JSON, pan: PAN }));
      } else if (artifact.kind === 'AIS_JSON') {
        bytes = encryptedAis();
      } else {
        bytes = Buffer.from(
          `Permanent Account Number (PAN)^${PAN}\nAssessment Year^2026-27\n${SYNTHETIC_FORM26AS_TEXT}`,
        );
      }
      const download: PortalDownload = {
        kind: artifact.kind,
        filename: `${artifact.kind.toLowerCase()}.${artifact.kind === 'FORM_26AS_TXT' ? 'txt' : 'json'}`,
        bytes,
      };
      const patch = await hooks.onDownload(artifact, download);
      await hooks.onState(artifact.id, patch);
    }
  }

  async cancel(): Promise<void> {}
}

suite('official portal acquisition workflow against PostgreSQL', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let runId = '';

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-portal-fetch-test' });
    const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls) {
      throw new Error('API integration tests must connect as a non-superuser role');
    }
    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer'), ($3,$4,'Read Only'), ($5,$6,'Outsider')`,
      [
        PREPARER,
        `pf-preparer-${run}@example.test`,
        READ_ONLY,
        `pf-readonly-${run}@example.test`,
        OUTSIDER,
        `pf-outsider-${run}@example.test`,
      ],
    );
    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'A','A')`, [
        FIRM_A,
      ]);
      for (const [userId, roleCode] of [
        [PREPARER, 'TAX_PREPARER'],
        [READ_ONLY, 'READ_ONLY'],
      ] as Array<[string, string]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,$3)`,
          [FIRM_A, userId, roleCode],
        );
      }
    });
    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'B','B')`, [
        FIRM_B,
      ]);
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1,$2,'PARTNER')`,
        [FIRM_B, OUTSIDER],
      );
    });
    await pool.query(
      `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end,
                                assessment_year_label, is_open_for_new_cases)
       VALUES ('ACT_1961','FINANCIAL_YEAR',$1,DATE '2025-04-01',DATE '2026-03-31','AY 2026-27',TRUE)`,
      [PERIOD_CODE],
    );
    app = await createApp({
      pool,
      sessionResolver: resolver,
      fieldProtector: createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      }),
      contentScanner: new SignatureContentScanner(),
      portalAcquisition: new FakeAcquisition(),
    });
    await app.init();
    server = app.getHttpServer();

    const client = await request(server)
      .post('/api/v1/clients')
      .set('x-test-session', 'preparer')
      .send({ clientKind: 'INDIVIDUAL', displayName: 'Portal Fetch Client', pan: PAN });
    expect(client.status).toBe(201);
    const identity = await request(server)
      .put(`/api/v1/clients/${client.body.id}/taxpayer-identity`)
      .set('x-test-session', 'preparer')
      .set('If-Match', '*')
      .send({
        firstName: 'Synthetic',
        surnameOrOrgName: 'Taxpayer',
        dateOfBirth: DOB,
        fatherName: 'Synthetic Parent',
        employerCategory: 'OTH',
        address: {
          residenceNo: '1',
          localityOrArea: 'Test Area',
          cityOrTownOrDistrict: 'Test City',
          stateCode: '15',
          countryCode: '91',
          pinCode: '560001',
        },
        mobileCountryCode: '91',
        bankAccounts: [],
      });
    expect(identity.status).toBe(200);
    const taxCase = await request(server)
      .post('/api/v1/tax-cases')
      .set('x-test-session', 'preparer')
      .send({
        clientId: client.body.id,
        periodCode: PERIOD_CODE,
        purpose: 'ORIGINAL',
        assignedPreparerId: PREPARER,
      });
    expect(taxCase.status).toBe(201);
    caseId = taxCase.body.id;
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await rm(STORAGE_ROOT, { recursive: true, force: true });
  });

  it('creates, launches and ingests prefill, encrypted AIS and 26AS with lineage', async () => {
    const created = await request(server)
      .post(`/api/v1/tax-cases/${caseId}/portal-fetch-runs`)
      .set('x-test-session', 'preparer')
      .set('idempotency-key', `portal-create-${run}`)
      .send({
        authenticationMode: 'TAXPAYER',
        artifactKinds: ['PREFILL_JSON', 'AIS_JSON', 'FORM_26AS_TXT'],
        authorisationReference: 'synthetic-consent-reference',
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.artifacts).toHaveLength(3);
    runId = created.body.id;

    const idempotent = await request(server)
      .post(`/api/v1/tax-cases/${caseId}/portal-fetch-runs`)
      .set('x-test-session', 'preparer')
      .set('idempotency-key', `portal-create-${run}`)
      .send({
        authenticationMode: 'TAXPAYER',
        artifactKinds: ['PREFILL_JSON', 'AIS_JSON', 'FORM_26AS_TXT'],
        authorisationReference: 'synthetic-consent-reference',
      });
    expect(idempotent.body.id).toBe(runId);

    const launched = await request(server)
      .post(`/api/v1/portal-fetch-runs/${runId}/launch`)
      .set('x-test-session', 'preparer');
    expect(launched.status).toBe(202);

    let current = launched.body as PortalFetchRunRecord;
    for (let attempt = 0; attempt < 30 && current.state !== 'COMPLETED'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const response = await request(server)
        .get(`/api/v1/portal-fetch-runs/${runId}`)
        .set('x-test-session', 'preparer');
      current = response.body as PortalFetchRunRecord;
    }
    expect(current.state, JSON.stringify(current, null, 2)).toBe('COMPLETED');
    for (const artifact of current.artifacts) {
      expect(artifact.fetchStatus).toBe('DOWNLOADED');
      expect(artifact.ingestionStatus).toBe('REVIEW_REQUIRED');
      expect(artifact.originalDocumentId).toBeTruthy();
      expect(artifact.derivativeDocumentId).toBeTruthy();
    }

    const documents = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ document_type: string; metadata_json: Record<string, unknown> }>(
        `SELECT document_type, metadata_json FROM source_documents
          WHERE firm_id = $1 AND tax_case_id = $2 ORDER BY uploaded_at, id`,
        [FIRM_A, caseId],
      ),
    );
    expect(documents.rows.map((row) => row.document_type).sort()).toEqual([
      'AIS_DOWNLOAD',
      'AIS_RAW',
      'FORM_26AS_RAW',
      'TAXPAYER_PREFILL_RAW',
    ]);
    const derivative = documents.rows.find((row) => row.document_type === 'AIS_RAW');
    expect(derivative?.metadata_json['origin']).toBe('OFFICIAL_PORTAL_DOWNLOAD');
    expect(derivative?.metadata_json['parentDocumentId']).toBeTruthy();
    expect(derivative?.metadata_json['transformation']).toBe('AES_256_CBC_DECRYPT');

    const facts = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM extracted_facts ef
           JOIN document_extraction_runs er ON er.id = ef.extraction_run_id
           JOIN source_documents d ON d.id = er.source_document_id
          WHERE d.firm_id = $1 AND d.tax_case_id = $2`,
        [FIRM_A, caseId],
      ),
    );
    expect(Number(facts.rows[0]?.count)).toBeGreaterThan(5);
  }, 30_000);

  it('reuses identical originals on a later fetch and enforces access controls', async () => {
    const created = await request(server)
      .post(`/api/v1/tax-cases/${caseId}/portal-fetch-runs`)
      .set('x-test-session', 'preparer')
      .set('idempotency-key', `portal-repeat-${run}`)
      .send({
        authenticationMode: 'TAXPAYER',
        artifactKinds: ['PREFILL_JSON', 'AIS_JSON', 'FORM_26AS_TXT'],
        authorisationReference: 'synthetic-consent-reference',
      });
    const repeatedRunId = created.body.id as string;
    await request(server)
      .post(`/api/v1/portal-fetch-runs/${repeatedRunId}/launch`)
      .set('x-test-session', 'preparer');

    let current: PortalFetchRunRecord | null = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const response = await request(server)
        .get(`/api/v1/portal-fetch-runs/${repeatedRunId}`)
        .set('x-test-session', 'preparer');
      current = response.body as PortalFetchRunRecord;
      if (current.state === 'COMPLETED') break;
    }
    expect(current?.state).toBe('COMPLETED');
    expect(current?.artifacts.every((item) => item.fetchStatus === 'ALREADY_PRESENT')).toBe(true);
    expect(current?.artifacts.every((item) => item.ingestionStatus === 'ALREADY_PRESENT')).toBe(
      true,
    );

    const documents = await withTenant(pool, FIRM_A, async (client) =>
      client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM source_documents WHERE firm_id = $1 AND tax_case_id = $2`,
        [FIRM_A, caseId],
      ),
    );
    expect(documents.rows[0]?.count).toBe('4');

    const reconciliation = await request(server)
      .post(`/api/v1/tax-cases/${caseId}/reconciliations`)
      .set('x-test-session', 'preparer')
      .send({
        reconciliationType: 'IMPORTS_VS_ENTERED',
        sourceA: 'ENTERED',
        sourceB: 'IMPORTS',
        sourceDocumentIds: current?.artifacts.map((item) => item.derivativeDocumentId),
      });
    expect(reconciliation.status, JSON.stringify(reconciliation.body)).toBe(201);
    expect(reconciliation.body.reconciliationType).toBe('IMPORTS_VS_ENTERED');

    expect((await request(server).get(`/api/v1/portal-fetch-runs/${runId}`)).status).toBe(401);
    expect(
      (
        await request(server)
          .get(`/api/v1/portal-fetch-runs/${runId}`)
          .set('x-test-session', 'outsider')
      ).status,
    ).toBe(404);
    expect(
      (
        await request(server)
          .post(`/api/v1/tax-cases/${caseId}/portal-fetch-runs`)
          .set('x-test-session', 'readonly')
          .set('idempotency-key', `portal-readonly-${run}`)
          .send({
            authenticationMode: 'TAXPAYER',
            artifactKinds: ['AIS_JSON'],
            authorisationReference: 'synthetic-consent-reference',
          })
      ).status,
    ).toBe(403);
  }, 30_000);
  it('ingests a file captured by the browser extension through the same identity gates', async () => {
    const capture = (kind: string, bytes: Buffer, key: string, role = 'preparer') =>
      request(server)
        .post(`/api/v1/tax-cases/${caseId}/portal-captures`)
        .set('x-test-session', role)
        .set('content-type', 'application/octet-stream')
        .set('x-portal-kind', kind)
        .set('x-portal-filename', encodeURIComponent('ais.json'))
        .set('idempotency-key', key)
        .send(bytes);

    const good = await capture('AIS_JSON', encryptedAis(), `capture-good-${run}`);
    expect(good.status, JSON.stringify(good.body)).toBe(201);
    expect(good.body.state).toBe('COMPLETED');
    expect(good.body.artifacts).toHaveLength(1);
    expect(['REVIEW_REQUIRED', 'STORED_UNREAD', 'ALREADY_PRESENT']).toContain(
      good.body.artifacts[0].ingestionStatus,
    );
    expect(good.body.artifacts[0].originalDocumentId).toBeTruthy();

    const replay = await capture('AIS_JSON', encryptedAis(), `capture-good-${run}`);
    expect(replay.body.id).toBe(good.body.id);

    const otherTaxpayer = Buffer.from(
      JSON.stringify({ ...SYNTHETIC_PREFILL_OFFICIAL_JSON, pan: 'ZZZZZ9999Z' }),
    );
    const wrong = await capture('PREFILL_JSON', otherTaxpayer, `capture-wrong-${run}`);
    expect(wrong.status).toBe(422);
    expect(JSON.stringify(wrong.body)).toContain('WRONG_CLIENT');

    const notJson = await capture('PREFILL_JSON', Buffer.from('not json'), `capture-fmt-${run}`);
    expect(notJson.status).toBe(422);
    expect(JSON.stringify(notJson.body)).toContain('ARTIFACT_FORMAT_MISMATCH');

    expect((await capture('NOT_A_KIND', Buffer.from('x'), `capture-kind-${run}`)).status).toBe(422);
    expect(
      (await capture('AIS_JSON', encryptedAis(), `capture-ro-${run}`, 'readonly')).status,
    ).toBe(403);
    expect(
      (
        await request(server)
          .post(`/api/v1/tax-cases/${caseId}/portal-captures`)
          .set('x-portal-kind', 'AIS_JSON')
          .send(encryptedAis())
      ).status,
    ).toBe(401);
  }, 30_000);
});

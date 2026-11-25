import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api capital transactions and loss balances');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-CL-${run}`;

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

suite('capital transactions and loss balances against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let otherCaseId = '';
  let lockedCaseId = '';
  let packageLockedCaseId = '';
  let docId = '';
  let otherDocId = '';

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
        `preparer-cl-${run}@example.test`,
        REVIEWER,
        `reviewer-cl-${run}@example.test`,
        READ_ONLY,
        `readonly-cl-${run}@example.test`,
        OUTSIDER,
        `outsider-cl-${run}@example.test`,
      ],
    );

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A CL','Firm A CL')`,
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
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B CL','Firm B CL')`,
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
      fieldProtector: createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey: randomBytes(32),
      }),
    });
    await app.init();
    server = app.getHttpServer();

    caseId = await openCase('CG & Loss Primary Client');
    otherCaseId = await openCase('CG & Loss Secondary Client');
    lockedCaseId = await openCase('CG & Loss Locked Client');
    packageLockedCaseId = await openCase('CG & Loss Package Locked Client');

    docId = await seedDocument(caseId, 'broker-primary.pdf');
    otherDocId = await seedDocument(otherCaseId, 'broker-other.pdf');

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(`UPDATE tax_cases SET status = 'APPROVED', version = version + 1 WHERE id = $1`, [
        lockedCaseId,
      ]);
    });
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

  async function openCase(label: string): Promise<string> {
    const client = await as('preparer-a')
      .post('/api/v1/clients')
      .send({ clientKind: 'INDIVIDUAL', displayName: label });
    expect(client.status).toBe(201);
    const taxCase = await as('preparer-a').post('/api/v1/tax-cases').send({
      clientId: client.body.id,
      periodCode: PERIOD_CODE,
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(taxCase.status).toBe(201);
    return taxCase.body.id;
  }

  async function seedDocument(targetCaseId: string, filename: string): Promise<string> {
    const sha = createHash('sha256').update(`${targetCaseId}-${filename}-${run}`).digest('hex');
    return withTenant(pool, FIRM_A, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO source_documents (
           firm_id, tax_case_id, document_type, original_filename, mime_type,
           file_size_bytes, object_storage_key, sha256_hex, status, uploaded_by, scan_status
         ) VALUES ($1,$2,'OTHER',$3,'application/pdf',1024,$4,$5,'UPLOADED',$6,'CLEAN')
         RETURNING id`,
        [FIRM_A, targetCaseId, filename, `cases/${targetCaseId}/${filename}`, sha, PREPARER],
      );
      return rows[0]!.id;
    });
  }

  describe('authentication & RBAC', () => {
    it('rejects unauthenticated requests and enforces case:read / case:write', async () => {
      const unauth = await request(server).get(`/api/v1/tax-cases/${caseId}/capital-transactions`);
      expect(unauth.status).toBe(401);

      const unauthLoss = await request(server).get(`/api/v1/tax-cases/${caseId}/losses`);
      expect(unauthLoss.status).toBe(401);

      const readTx = await as('readonly-a').get(`/api/v1/tax-cases/${caseId}/capital-transactions`);
      expect(readTx.status).toBe(200);

      const readLoss = await as('readonly-a').get(`/api/v1/tax-cases/${caseId}/losses`);
      expect(readLoss.status).toBe(200);

      const writeTx = await as('readonly-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '100.00',
          improvementCost: '0.00',
          sttAmount: '50.00',
        });
      expect(writeTx.status).toBe(403);

      const writeLoss = await as('readonly-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: '10000.00',
          utilisedAmount: '0.00',
          closingAmount: '10000.00',
        });
      expect(writeLoss.status).toBe(403);
    });
  });

  describe('capital transactions CRUD, concurrency, validation & provenance', () => {
    let txId = '';
    let txEtag = '';

    it('creates, gets, lists with cursor pagination, updates with If-Match, and deletes', async () => {
      const created = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          assetIdentifier: 'INE002A01018',
          transactionType: 'TRANSFER',
          acquisitionDate: '2023-05-15',
          transferDate: '2025-10-20',
          quantity: '125.50000000',
          grossConsideration: '250000.0000',
          transferExpenses: '1250.2500',
          acquisitionCost: '150000.0000',
          improvementCost: '0.0000',
          sttAmount: '250.0000',
          sourceDocumentId: docId,
          sourceReference: 'Broker contract note #42',
          details: { broker: 'Synthetic Broking', isin: 'INE002A01018' },
        });

      expect(created.status).toBe(201);
      expect(created.headers.location).toBe(
        `/api/v1/tax-cases/${caseId}/capital-transactions/${created.body.id}`,
      );
      expect(created.headers.etag).toBe('"1"');
      expect(created.body).toMatchObject({
        caseId,
        assetClass: 'LISTED_EQUITY',
        assetIdentifier: 'INE002A01018',
        transactionType: 'TRANSFER',
        acquisitionDate: '2023-05-15',
        transferDate: '2025-10-20',
        quantity: '125.50000000',
        grossConsideration: '250000.0000',
        transferExpenses: '1250.2500',
        acquisitionCost: '150000.0000',
        improvementCost: '0.0000',
        sttAmount: '250.0000',
        sourceDocumentId: docId,
        sourceReference: 'Broker contract note #42',
        details: { broker: 'Synthetic Broking', isin: 'INE002A01018' },
        version: 1,
      });

      txId = created.body.id;
      txEtag = created.headers.etag as string;

      // Second record to test cursor pagination.
      const second = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'DEBT_MUTUAL_FUND',
          transactionType: 'TRANSFER',
          transferDate: '2025-11-01',
          grossConsideration: '80000.00',
          transferExpenses: '0.00',
          acquisitionCost: '70000.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(second.status).toBe(201);

      const page1 = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/capital-transactions?limit=1`,
      );
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(1);
      expect(page1.body.items[0].id).toBe(txId);
      expect(page1.body.nextCursor).toBeTypeOf('string');

      const page2 = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/capital-transactions?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor)}`,
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.items[0].id).toBe(second.body.id);
      expect(page2.body.nextCursor).toBeNull();

      const badCursor = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/capital-transactions?cursor=not-valid-base64`,
      );
      expect(badCursor.status).toBe(422);

      const fetched = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`,
      );
      expect(fetched.status).toBe(200);
      expect(fetched.headers.etag).toBe('"1"');
      expect(fetched.body.id).toBe(txId);

      // Missing If-Match -> 422
      const missingIfMatch = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`)
        .set('content-type', 'application/merge-patch+json')
        .send({ transferExpenses: '1500.00' });
      expect(missingIfMatch.status).toBe(422);

      // Valid PATCH -> 200, bumps version & ETag
      const updated = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', txEtag)
        .send({
          transferExpenses: '1500.5000',
          sourceReference: 'Revised broker contract note #42A',
          sourceDocumentId: null,
        });
      expect(updated.status).toBe(200);
      expect(updated.headers.etag).toBe('"2"');
      expect(updated.body.version).toBe(2);
      expect(updated.body.transferExpenses).toBe('1500.5000');
      expect(updated.body.sourceReference).toBe('Revised broker contract note #42A');
      expect(updated.body.sourceDocumentId).toBeNull();

      // Stale If-Match on PATCH -> 412
      const stalePatch = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', txEtag)
        .send({ transferExpenses: '2000.00' });
      expect(stalePatch.status).toBe(412);

      // Stale If-Match on DELETE -> 412
      const staleDelete = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`)
        .set('if-match', txEtag);
      expect(staleDelete.status).toBe(412);

      // Valid DELETE -> 204
      const deleted = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`)
        .set('if-match', updated.headers.etag as string);
      expect(deleted.status).toBe(204);

      const afterDelete = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/capital-transactions/${txId}`,
      );
      expect(afterDelete.status).toBe(404);
    });

    it('records tax_input_revisions and audit_events for CREATE, UPDATE, DELETE', async () => {
      const revisionsRes = await as('reviewer-a').get(
        `/api/v1/tax-cases/${caseId}/input-revisions?entityType=CAPITAL_TRANSACTION&entityId=${txId}`,
      );
      expect(revisionsRes.status).toBe(200);
      expect(revisionsRes.body.items.map((item: { action: string }) => item.action)).toEqual([
        'DELETE',
        'UPDATE',
        'CREATE',
      ]);
      expect(revisionsRes.body.items[1].changes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'transferExpenses',
            before: '1250.2500',
            after: '1500.5000',
          }),
        ]),
      );

      const auditRows = await withTenant(pool, FIRM_A, async (client) => {
        const { rows } = await client.query<{ action_code: string }>(
          `SELECT action_code FROM audit_events
            WHERE firm_id = $1 AND tax_case_id = $2
              AND entity_type = 'CAPITAL_TRANSACTION' AND entity_id = $3
            ORDER BY occurred_at ASC`,
          [FIRM_A, caseId, txId],
        );
        return rows.map((row) => row.action_code);
      });
      expect(auditRows).toEqual(['CREATE', 'UPDATE', 'DELETE']);
    });

    it('validates decimal strings (R6), calendar dates, and case-scoped sourceDocumentId', async () => {
      const numericAmount = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: 100,
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(numericAmount.status).toBe(422);

      const negativeAmount = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '-10.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(negativeAmount.status).toBe(422);

      const overPrecision = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '10.12345',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(overPrecision.status).toBe(422);

      const badDate = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferDate: '2025-02-30',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(badDate.status).toBe(422);

      const foreignDoc = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
          sourceDocumentId: otherDocId,
        });
      expect(foreignDoc.status).toBe(404);
    });
  });

  describe('loss balances CRUD, concurrency, snapshot integration & provenance', () => {
    let lossId = '';
    let lossEtag = '';

    it('creates, gets, lists with cursor pagination, updates preserving originPeriodCode, and deletes', async () => {
      const created = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'LTCL',
          originPeriodCode: 'FY2023-24',
          openingAmount: '45000.00',
          utilisedAmount: '5000.00',
          closingAmount: '40000.00',
          carryForwardExpiryDate: '2032-03-31',
          verifiedStatus: 'VERIFIED',
          sourceReference: 'AY 2024-25 ITR-2 Schedule CFL',
          details: { filingDate: '2024-07-29' },
        });

      expect(created.status).toBe(201);
      expect(created.headers.location).toBe(`/api/v1/tax-cases/${caseId}/losses/${created.body.id}`);
      expect(created.headers.etag).toBe('"1"');
      expect(created.body).toMatchObject({
        sourceCaseId: caseId,
        lossHeadCode: 'CAPITAL_GAINS',
        lossTypeCode: 'LTCL',
        originPeriodCode: 'FY2023-24',
        openingAmount: '45000.00',
        utilisedAmount: '5000.00',
        closingAmount: '40000.00',
        carryForwardExpiryDate: '2032-03-31',
        verifiedStatus: 'VERIFIED',
        sourceReference: 'AY 2024-25 ITR-2 Schedule CFL',
        details: { filingDate: '2024-07-29' },
        version: 1,
      });

      lossId = created.body.id;
      lossEtag = created.headers.etag as string;

      // Second loss balance for pagination + completeness check.
      const second = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'HOUSE_PROPERTY',
          lossTypeCode: 'HP_LOSS',
          originPeriodCode: 'FY2024-25',
          openingAmount: '12000.00',
          utilisedAmount: '0.00',
          closingAmount: '12000.00',
        });
      expect(second.status).toBe(201);
      expect(second.body.verifiedStatus).toBe('UNVERIFIED');

      // Snapshot completeness sees the created loss balances via PgTaxInputRepository.listLossBalances.
      const requirements = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/input-snapshot-requirements`,
      );
      expect(requirements.status).toBe(200);
      expect(requirements.body.warnings.map((w: { code: string }) => w.code)).toContain(
        'LOSS_BALANCES_UNSUPPORTED',
      );

      const page1 = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/losses?limit=1`);
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(1);
      expect(page1.body.items[0].id).toBe(lossId);
      expect(page1.body.nextCursor).toBeTypeOf('string');

      const page2 = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/losses?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor)}`,
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.items[0].id).toBe(second.body.id);
      expect(page2.body.nextCursor).toBeNull();

      // Patching details preserves originPeriodCode.
      const updated = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/losses/${lossId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', lossEtag)
        .send({
          utilisedAmount: '10000.00',
          closingAmount: '35000.00',
          verifiedStatus: 'DISPUTED',
          details: { filingDate: '2024-07-29', reviewerComment: 'Check intimation u/s 143(1)' },
        });
      expect(updated.status).toBe(200);
      expect(updated.headers.etag).toBe('"2"');
      expect(updated.body.version).toBe(2);
      expect(updated.body.originPeriodCode).toBe('FY2023-24');
      expect(updated.body.utilisedAmount).toBe('10000.00');
      expect(updated.body.closingAmount).toBe('35000.00');
      expect(updated.body.verifiedStatus).toBe('DISPUTED');

      // Stale If-Match -> 412 on PATCH and DELETE
      const stalePatch = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/losses/${lossId}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', lossEtag)
        .send({ closingAmount: '0.00' });
      expect(stalePatch.status).toBe(412);

      const staleDelete = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/losses/${lossId}`)
        .set('if-match', lossEtag);
      expect(staleDelete.status).toBe(412);

      // Valid DELETE -> 204
      const deleted = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/losses/${lossId}`)
        .set('if-match', updated.headers.etag as string);
      expect(deleted.status).toBe(204);

      const afterDelete = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/losses/${lossId}`);
      expect(afterDelete.status).toBe(404);
    });

    it('records tax_input_revisions and audit_events for loss balances', async () => {
      const revisionsRes = await as('reviewer-a').get(
        `/api/v1/tax-cases/${caseId}/input-revisions?entityType=LOSS_BALANCE&entityId=${lossId}`,
      );
      expect(revisionsRes.status).toBe(200);
      expect(revisionsRes.body.items.map((item: { action: string }) => item.action)).toEqual([
        'DELETE',
        'UPDATE',
        'CREATE',
      ]);

      const auditRows = await withTenant(pool, FIRM_A, async (client) => {
        const { rows } = await client.query<{ action_code: string }>(
          `SELECT action_code FROM audit_events
            WHERE firm_id = $1 AND tax_case_id = $2
              AND entity_type = 'LOSS_BALANCE' AND entity_id = $3
            ORDER BY occurred_at ASC`,
          [FIRM_A, caseId, lossId],
        );
        return rows.map((row) => row.action_code);
      });
      expect(auditRows).toEqual(['CREATE', 'UPDATE', 'DELETE']);
    });

    it('rejects non-decimal or over-precision loss amounts', async () => {
      const badLoss = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: '1000.123',
          utilisedAmount: '0.00',
          closingAmount: '1000.12',
        });
      expect(badLoss.status).toBe(422);

      const floatLoss = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: 1000,
          utilisedAmount: '0.00',
          closingAmount: '1000.00',
        });
      expect(floatLoss.status).toBe(422);
    });
  });

  describe('cross-firm isolation, locked case 409, and post-approval delete block', () => {
    it('returns 404 to another firm for all capital-transaction and loss endpoints', async () => {
      const createdTx = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'ACQUISITION',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(createdTx.status).toBe(201);

      const createdLoss = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: '5000.00',
          utilisedAmount: '0.00',
          closingAmount: '5000.00',
        });
      expect(createdLoss.status).toBe(201);

      expect((await as('partner-b').get(`/api/v1/tax-cases/${caseId}/capital-transactions`)).status).toBe(
        404,
      );
      expect(
        (
          await as('partner-b').get(
            `/api/v1/tax-cases/${caseId}/capital-transactions/${createdTx.body.id}`,
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .post(`/api/v1/tax-cases/${caseId}/capital-transactions`)
            .send({
              assetClass: 'LISTED_EQUITY',
              transactionType: 'ACQUISITION',
              transferExpenses: '0.00',
              improvementCost: '0.00',
              sttAmount: '0.00',
            })
        ).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .patch(`/api/v1/tax-cases/${caseId}/capital-transactions/${createdTx.body.id}`)
            .set('content-type', 'application/merge-patch+json')
            .set('if-match', '"1"')
            .send({ sttAmount: '10.00' })
        ).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .delete(`/api/v1/tax-cases/${caseId}/capital-transactions/${createdTx.body.id}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(404);

      expect((await as('partner-b').get(`/api/v1/tax-cases/${caseId}/losses`)).status).toBe(404);
      expect(
        (await as('partner-b').get(`/api/v1/tax-cases/${caseId}/losses/${createdLoss.body.id}`))
          .status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .patch(`/api/v1/tax-cases/${caseId}/losses/${createdLoss.body.id}`)
            .set('content-type', 'application/merge-patch+json')
            .set('if-match', '"1"')
            .send({ closingAmount: '4000.00' })
        ).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .delete(`/api/v1/tax-cases/${caseId}/losses/${createdLoss.body.id}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(404);
    });

    it('rejects mutations on a locked case with 409 CONFLICT', async () => {
      const txRes = await as('preparer-a')
        .post(`/api/v1/tax-cases/${lockedCaseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(txRes.status).toBe(409);

      const lossRes = await as('preparer-a')
        .post(`/api/v1/tax-cases/${lockedCaseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: '1000.00',
          utilisedAmount: '0.00',
          closingAmount: '1000.00',
        });
      expect(lossRes.status).toBe(409);
    });

    it('blocks delete and mutations with 409 once a return package is locked/approved', async () => {
      const createdTx = await as('preparer-a')
        .post(`/api/v1/tax-cases/${packageLockedCaseId}/capital-transactions`)
        .send({
          assetClass: 'LISTED_EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
        });
      expect(createdTx.status).toBe(201);

      const createdLoss = await as('preparer-a')
        .post(`/api/v1/tax-cases/${packageLockedCaseId}/losses`)
        .send({
          lossHeadCode: 'CAPITAL_GAINS',
          lossTypeCode: 'STCL',
          originPeriodCode: 'FY2024-25',
          openingAmount: '5000.00',
          utilisedAmount: '0.00',
          closingAmount: '5000.00',
        });
      expect(createdLoss.status).toBe(201);

      // Lock a return package on packageLockedCaseId while tax_cases.status remains OPEN/IN_REVIEW.
      await withTenant(pool, FIRM_A, async (client) => {
        const snapSha = createHash('sha256').update(`snap-${packageLockedCaseId}`).digest('hex');
        const relSha = createHash('sha256').update(`rel-${packageLockedCaseId}`).digest('hex');
        const outSha = createHash('sha256').update(`out-${packageLockedCaseId}`).digest('hex');
        const reqKey = createHash('sha256').update(`req-${packageLockedCaseId}`).digest('hex');
        const paySha = createHash('sha256').update(`pay-${packageLockedCaseId}`).digest('hex');
        const schSha = createHash('sha256').update(`sch-${packageLockedCaseId}`).digest('hex');

        const snap = await client.query<{ id: string }>(
          `INSERT INTO input_snapshots (firm_id, tax_case_id, snapshot_version, payload_json, sha256_hex, created_by)
           VALUES ($1,$2,1,'{}'::jsonb,$3,$4) RETURNING id`,
          [FIRM_A, packageLockedCaseId, snapSha, PREPARER],
        );
        const calc = await client.query<{ id: string }>(
          `INSERT INTO calculation_runs (
             tax_case_id, rule_release_id, engine_version, input_snapshot, input_sha256,
             output_snapshot, output_sha256, computation_status, created_by,
             release_code, release_sha256, release_kind, result_status, computation_mode,
             snapshot_id, snapshot_sha256, framework, period_code, run_sequence, request_key, computed_at
           ) VALUES (
             $1, NULL, '1.0.0', '{}'::jsonb, $2,
             '{}'::jsonb, $3, 'SUCCEEDED', $4,
             'ENGINE-TEST-NON-STATUTORY', $5, 'ENGINEERING_TEST', 'NOT_A_TAX_RESULT', 'PREVIEW',
             $6, $2, 'ACT_1961', $7, 1, $8, now()
           ) RETURNING id`,
          [
            packageLockedCaseId,
            snapSha,
            outSha,
            PREPARER,
            relSha,
            snap.rows[0]!.id,
            PERIOD_CODE,
            reqKey,
          ],
        );
        await client.query(
          `INSERT INTO return_packages (
             tax_case_id, calculation_run_id, form_schema_release_id, adapter_release_id,
             package_version, payload_json, payload_sha256, is_locked, locked_at, created_by,
             package_kind, form_code, adapter_version, schema_pin_id, schema_version,
             schema_sha256, schema_approval_status, calculation_output_sha256, result_status,
             payload_ciphertext, key_id, mapping, validation_issue_count, identity_included
           ) VALUES (
             $1, $2, NULL, NULL,
             1, NULL, $3, TRUE, now(), $4,
             'REVIEW_DRAFT', 'ITR-2', '0.1.0', 'pin-1', '1.0',
             $5, 'CANDIDATE', $6, 'NOT_A_TAX_RESULT',
             'enc:test', 'k1', '{}'::jsonb, 0, TRUE
           )`,
          [packageLockedCaseId, calc.rows[0]!.id, paySha, PREPARER, schSha, outSha],
        );
      });

      const delTx = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${packageLockedCaseId}/capital-transactions/${createdTx.body.id}`)
        .set('if-match', '"1"');
      expect(delTx.status).toBe(409);

      const delLoss = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${packageLockedCaseId}/losses/${createdLoss.body.id}`)
        .set('if-match', '"1"');
      expect(delLoss.status).toBe(409);

      const patchTx = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${packageLockedCaseId}/capital-transactions/${createdTx.body.id}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', '"1"')
        .send({ sttAmount: '5.00' });
      expect(patchTx.status).toBe(409);
    });
  });
});

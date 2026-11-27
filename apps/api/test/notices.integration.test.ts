import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { withTenant, requireAppDatabaseUrl } from '@taxsuite/database';
import { createFieldProtector } from '@taxsuite/security';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerSession, SessionResolver } from '../src/auth/session.js';
import { createApp } from '../src/bootstrap.js';

const connectionString = requireAppDatabaseUrl('api notices');
const suite = connectionString ? describe : describe.skip;

const run = randomBytes(4).toString('hex');
const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const PREPARER = randomUUID();
const ASSIGNEE = randomUUID();
const INACTIVE_MEMBER = randomUUID();
const REVIEWER = randomUUID();
const READ_ONLY = randomUUID();
const OUTSIDER = randomUUID();
const PERIOD_CODE = `FY2025-26-NT-${run}`;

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

suite('case notices register against PostgreSQL with RLS', () => {
  let pool: Pool;
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let caseId = '';
  let otherCaseId = '';
  let filedCaseId = '';
  let approvedCaseId = '';
  let cancelledCaseId = '';
  let doc1Id = '';
  let doc2Id = '';
  let otherDocId = '';

  beforeAll(async () => {
    if (!connectionString) throw new Error('connection string missing');
    pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-api-notices-test' });

    const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls) {
      throw new Error('API integration tests must connect as a non-superuser role');
    }

    await pool.query(
      `INSERT INTO app_users (id, email, full_name)
       VALUES ($1,$2,'Preparer A'),
              ($3,$4,'Assignee Notice A'),
              ($5,$6,'Inactive Member A'),
              ($7,$8,'Reviewer A'),
              ($9,$10,'Read Only A'),
              ($11,$12,'Partner B')`,
      [
        PREPARER,
        `preparer-nt-${run}@example.test`,
        ASSIGNEE,
        `assignee-nt-${run}@example.test`,
        INACTIVE_MEMBER,
        `inactive-nt-${run}@example.test`,
        REVIEWER,
        `reviewer-nt-${run}@example.test`,
        READ_ONLY,
        `readonly-nt-${run}@example.test`,
        OUTSIDER,
        `outsider-nt-${run}@example.test`,
      ],
    );

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm A Notices','Firm A Notices')`,
        [FIRM_A],
      );
      for (const [userId, roleCode, isActive] of [
        [PREPARER, 'TAX_PREPARER', true],
        [ASSIGNEE, 'TAX_PREPARER', true],
        [INACTIVE_MEMBER, 'TAX_PREPARER', false],
        [REVIEWER, 'REVIEWER', true],
        [READ_ONLY, 'READ_ONLY', true],
      ] as Array<[string, string, boolean]>) {
        await client.query(
          `INSERT INTO firm_memberships (firm_id, user_id, role_code, is_active) VALUES ($1,$2,$3,$4)`,
          [FIRM_A, userId, roleCode, isActive],
        );
      }
    });

    await withTenant(pool, FIRM_B, async (client) => {
      await client.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1,'Firm B Notices','Firm B Notices')`,
        [FIRM_B],
      );
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code, is_active) VALUES ($1,$2,'PARTNER',true)`,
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

    caseId = await openCase('Notices Primary Client');
    otherCaseId = await openCase('Notices Secondary Client');
    filedCaseId = await openCase('Notices Filed Client');
    approvedCaseId = await openCase('Notices Approved Client');
    cancelledCaseId = await openCase('Notices Cancelled Client');

    doc1Id = await seedDocument(caseId, 'notice-143-1.pdf');
    doc2Id = await seedDocument(caseId, 'annexure-a.pdf');
    otherDocId = await seedDocument(otherCaseId, 'other-case-notice.pdf');

    await withTenant(pool, FIRM_A, async (client) => {
      await client.query(
        `UPDATE tax_cases SET status = 'FILED', version = version + 1 WHERE id = $1`,
        [filedCaseId],
      );
      await client.query(
        `UPDATE tax_cases SET status = 'APPROVED', version = version + 1 WHERE id = $1`,
        [approvedCaseId],
      );
      await client.query(
        `UPDATE tax_cases SET status = 'CANCELLED', version = version + 1 WHERE id = $1`,
        [cancelledCaseId],
      );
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
    it('rejects unauthenticated requests with 401 and enforces case:read vs case:write', async () => {
      const dummyNoticeId = randomUUID();
      expect((await request(server).get(`/api/v1/tax-cases/${caseId}/notices`)).status).toBe(401);
      expect((await request(server).post(`/api/v1/tax-cases/${caseId}/notices`).send({})).status).toBe(401);
      expect(
        (await request(server).get(`/api/v1/tax-cases/${caseId}/notices/${dummyNoticeId}`)).status,
      ).toBe(401);
      expect(
        (await request(server).patch(`/api/v1/tax-cases/${caseId}/notices/${dummyNoticeId}`).send({}))
          .status,
      ).toBe(401);
      expect(
        (await request(server).delete(`/api/v1/tax-cases/${caseId}/notices/${dummyNoticeId}`))
          .status,
      ).toBe(401);

      const seeded = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/notices`)
        .send({ noticeTypeLabel: 'RBAC seed notice' });
      expect(seeded.status).toBe(201);
      const seededId = seeded.body.id as string;

      // READ_ONLY and REVIEWER can read (200), but cannot write (403)
      for (const roleKey of ['readonly-a', 'reviewer-a']) {
        expect((await as(roleKey).get(`/api/v1/tax-cases/${caseId}/notices`)).status).toBe(200);
        expect(
          (await as(roleKey).get(`/api/v1/tax-cases/${caseId}/notices/${seededId}`)).status,
        ).toBe(200);
        expect(
          (
            await as(roleKey)
              .post(`/api/v1/tax-cases/${caseId}/notices`)
              .send({ noticeTypeLabel: 'Forbidden create' })
          ).status,
        ).toBe(403);
        expect(
          (
            await as(roleKey)
              .patch(`/api/v1/tax-cases/${caseId}/notices/${seededId}`)
              .set('content-type', 'application/merge-patch+json')
              .set('if-match', '"1"')
              .send({ status: 'CLOSED' })
          ).status,
        ).toBe(403);
        expect(
          (
            await as(roleKey)
              .delete(`/api/v1/tax-cases/${caseId}/notices/${seededId}`)
              .set('if-match', '"1"')
          ).status,
        ).toBe(403);
      }

      // Clean up seeded notice
      const cleanup = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/notices/${seededId}`)
        .set('if-match', '"1"');
      expect(cleanup.status).toBe(204);
    });
  });

  describe('CRUD, ETag/If-Match, cursor pagination, status filters, clearing & audit_events', () => {
    it('supports full lifecycle with ETag/Location, cursor pagination, clearing nullable fields, and audit_events', async () => {
      // Create notice 1 (later dueDate) with non-UUID correlation header
      const created1 = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/notices`)
        .set('x-correlation-id', 'non-uuid-correlation-create-01')
        .send({
          noticeTypeLabel: '  Section 143(1) Intimation  ',
          referenceNumber: '  CPC/2627/1001  ',
          receivedDate: '2026-06-10',
          dueDate: '2026-07-15',
          status: 'OPEN',
          assigneeUserId: ASSIGNEE,
          notes: 'Verify client receipt date',
          documentIds: [doc1Id, doc2Id],
        });

      expect(created1.status).toBe(201);
      expect(created1.headers.etag).toBe('"1"');
      expect(created1.headers.location).toBe(
        `/api/v1/tax-cases/${caseId}/notices/${created1.body.id}`,
      );
      expect(created1.body).toMatchObject({
        caseId,
        noticeTypeLabel: 'Section 143(1) Intimation',
        referenceNumber: 'CPC/2627/1001',
        receivedDate: '2026-06-10',
        dueDate: '2026-07-15',
        status: 'OPEN',
        assigneeUserId: ASSIGNEE,
        assigneeDisplayName: 'Assignee Notice A',
        notes: 'Verify client receipt date',
        version: 1,
      });
      expect(created1.body.documentIds).toHaveLength(2);
      expect(created1.body.documentIds).toEqual(expect.arrayContaining([doc1Id, doc2Id]));

      const notice1Id = created1.body.id as string;

      // Create notice 2 (earlier dueDate) & notice 3 (null dueDate, different status)
      const created2 = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/notices`)
        .send({
          noticeTypeLabel: 'Section 139(9) Defective',
          dueDate: '2026-07-01',
          status: 'IN_PROGRESS',
        });
      expect(created2.status).toBe(201);

      const created3 = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/notices`)
        .send({
          noticeTypeLabel: 'General Follow-up (No Due Date)',
          status: 'WAITING_CLIENT',
        });
      expect(created3.status).toBe(201);

      // List ordered by due_date ASC NULLS LAST, created_at DESC, id DESC across pages of limit=1
      const page1 = await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/notices?limit=1`);
      expect(page1.status).toBe(200);
      expect(page1.body.items).toHaveLength(1);
      expect(page1.body.items[0].id).toBe(created2.body.id);
      expect(page1.body.nextCursor).toBeTypeOf('string');

      const page2 = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/notices?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor)}`,
      );
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.items[0].id).toBe(notice1Id);
      expect(page2.body.nextCursor).toBeTypeOf('string');

      const page3 = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/notices?limit=1&cursor=${encodeURIComponent(page2.body.nextCursor)}`,
      );
      expect(page3.status).toBe(200);
      expect(page3.body.items).toHaveLength(1);
      expect(page3.body.items[0].id).toBe(created3.body.id);
      expect(page3.body.nextCursor).toBeNull();

      // Status filter
      const filtered = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/notices?status=WAITING_CLIENT`,
      );
      expect(filtered.status).toBe(200);
      expect(filtered.body.items).toHaveLength(1);
      expect(filtered.body.items[0].id).toBe(created3.body.id);

      // Invalid cursor -> 422 (malformed base64 & invalid calendar date inside cursor JSON)
      expect(
        (await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/notices?cursor=not-valid`)).status,
      ).toBe(422);
      const badDateCursor = Buffer.from(
        JSON.stringify({ d: '2026-02-30', c: '2026-11-27T00:00:00Z', i: randomUUID() }),
        'utf8',
      ).toString('base64url');
      expect(
        (
          await as('preparer-a').get(
            `/api/v1/tax-cases/${caseId}/notices?cursor=${encodeURIComponent(badDateCursor)}`,
          )
        ).status,
      ).toBe(422);

      // Get by id with ETag
      const fetched = await as('preparer-a').get(
        `/api/v1/tax-cases/${caseId}/notices/${notice1Id}`,
      );
      expect(fetched.status).toBe(200);
      expect(fetched.headers.etag).toBe('"1"');
      expect(fetched.body.id).toBe(notice1Id);

      // If-Match validation errors -> 422 (missing, malformed, zero)
      expect(
        (
          await as('preparer-a')
            .patch(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
            .set('content-type', 'application/merge-patch+json')
            .send({ status: 'RESPONDED' })
        ).status,
      ).toBe(422);

      for (const badIfMatch of ['W/"1"', 'abc', '"0"', '0']) {
        expect(
          (
            await as('preparer-a')
              .patch(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
              .set('content-type', 'application/merge-patch+json')
              .set('if-match', badIfMatch)
              .send({ status: 'RESPONDED' })
          ).status,
        ).toBe(422);
      }

      // Empty PATCH with matching If-Match -> 200 without bumping version
      const noopPatch = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', '"1"')
        .send({});
      expect(noopPatch.status).toBe(200);
      expect(noopPatch.headers.etag).toBe('"1"');
      expect(noopPatch.body.version).toBe(1);

      // Valid PATCH clearing nullable fields + updating status & documentIds (with non-UUID correlation)
      const patched = await as('preparer-a')
        .patch(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
        .set('content-type', 'application/merge-patch+json')
        .set('if-match', '"1"')
        .set('x-correlation-id', 'non-uuid-correlation-update-02')
        .send({
          referenceNumber: null,
          receivedDate: null,
          dueDate: null,
          status: 'RESPONDED',
          assigneeUserId: null,
          notes: '',
          documentIds: [],
        });

      expect(patched.status).toBe(200);
      expect(patched.headers.etag).toBe('"2"');
      expect(patched.body).toMatchObject({
        id: notice1Id,
        referenceNumber: null,
        receivedDate: null,
        dueDate: null,
        status: 'RESPONDED',
        assigneeUserId: null,
        assigneeDisplayName: null,
        notes: '',
        documentIds: [],
        version: 2,
      });

      // Stale If-Match on PATCH & DELETE -> 412
      expect(
        (
          await as('preparer-a')
            .patch(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
            .set('content-type', 'application/merge-patch+json')
            .set('if-match', '"1"')
            .send({ status: 'CLOSED' })
        ).status,
      ).toBe(412);

      expect(
        (
          await as('preparer-a')
            .delete(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(412);

      // Valid DELETE -> 204 (with non-UUID correlation)
      const deleted = await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)
        .set('if-match', '"2"')
        .set('x-correlation-id', 'non-uuid-correlation-delete-03');
      expect(deleted.status).toBe(204);

      expect(
        (await as('preparer-a').get(`/api/v1/tax-cases/${caseId}/notices/${notice1Id}`)).status,
      ).toBe(404);

      // Verify audit_events rows written atomically for CREATE, UPDATE, DELETE
      const auditActions = await withTenant(pool, FIRM_A, async (client) => {
        const { rows } = await client.query<{ action_code: string; correlation_id: string | null }>(
          `SELECT action_code, correlation_id
             FROM audit_events
            WHERE firm_id = $1
              AND tax_case_id = $2
              AND entity_type = 'CASE_NOTICE'
              AND entity_id = $3
            ORDER BY occurred_at ASC`,
          [FIRM_A, caseId, notice1Id],
        );
        return rows;
      });
      expect(auditActions.map((r) => r.action_code)).toEqual(['CREATE', 'UPDATE', 'DELETE']);
      expect(auditActions.every((r) => r.correlation_id === null)).toBe(true);

      // Cleanup notices 2 and 3
      expect(
        (
          await as('preparer-a')
            .delete(`/api/v1/tax-cases/${caseId}/notices/${created2.body.id}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(204);
      expect(
        (
          await as('preparer-a')
            .delete(`/api/v1/tax-cases/${caseId}/notices/${created3.body.id}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(204);
    });
  });

  describe('validation, tenant/case isolation, assignee/doc bounds & case status guards', () => {
    it('rejects whitespace-only fields, invalid calendar dates, extra fields, >50 documents, and inactive/cross-firm assignees with 422', async () => {
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: '   ' })
        ).status,
      ).toBe(422);

      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', referenceNumber: '   ' })
        ).status,
      ).toBe(422);

      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', dueDate: '2026-02-30' })
        ).status,
      ).toBe(422);

      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', receivedDate: '2025-02-29' })
        ).status,
      ).toBe(422);

      // Extra non-workflow field rejected by .strict()
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', demandAmount: '1000.00' })
        ).status,
      ).toBe(422);

      // >50 documents rejected with 422
      const tooManyDocs = Array.from({ length: 51 }, () => randomUUID());
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', documentIds: tooManyDocs })
        ).status,
      ).toBe(422);

      // Inactive firm member & cross-firm member rejected with 422
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', assigneeUserId: INACTIVE_MEMBER })
        ).status,
      ).toBe(422);

      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', assigneeUserId: OUTSIDER })
        ).status,
      ).toBe(422);
    });

    it('rejects cross-case documents and cross-firm access with 404', async () => {
      // Cross-case document -> 404
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Valid', documentIds: [otherDocId] })
        ).status,
      ).toBe(404);

      const created = await as('preparer-a')
        .post(`/api/v1/tax-cases/${caseId}/notices`)
        .send({ noticeTypeLabel: 'Isolation target' });
      expect(created.status).toBe(201);
      const noticeId = created.body.id as string;

      // Cross-firm partner-b -> 404 on all 5 endpoints
      expect((await as('partner-b').get(`/api/v1/tax-cases/${caseId}/notices`)).status).toBe(404);
      expect(
        (
          await as('partner-b')
            .post(`/api/v1/tax-cases/${caseId}/notices`)
            .send({ noticeTypeLabel: 'Cross-firm' })
        ).status,
      ).toBe(404);
      expect(
        (await as('partner-b').get(`/api/v1/tax-cases/${caseId}/notices/${noticeId}`)).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .patch(`/api/v1/tax-cases/${caseId}/notices/${noticeId}`)
            .set('content-type', 'application/merge-patch+json')
            .set('if-match', '"1"')
            .send({ status: 'CLOSED' })
        ).status,
      ).toBe(404);
      expect(
        (
          await as('partner-b')
            .delete(`/api/v1/tax-cases/${caseId}/notices/${noticeId}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(404);

      await as('preparer-a')
        .delete(`/api/v1/tax-cases/${caseId}/notices/${noticeId}`)
        .set('if-match', '"1"');
    });

    it('allows notice CRUD on FILED and APPROVED cases while rejecting CANCELLED case mutations with 409', async () => {
      for (const postFilingCaseId of [filedCaseId, approvedCaseId]) {
        const created = await as('preparer-a')
          .post(`/api/v1/tax-cases/${postFilingCaseId}/notices`)
          .send({ noticeTypeLabel: 'Post-filing 143(1)' });
        expect(created.status).toBe(201);

        const patched = await as('preparer-a')
          .patch(`/api/v1/tax-cases/${postFilingCaseId}/notices/${created.body.id}`)
          .set('content-type', 'application/merge-patch+json')
          .set('if-match', '"1"')
          .send({ status: 'CLOSED' });
        expect(patched.status).toBe(200);

        const removed = await as('preparer-a')
          .delete(`/api/v1/tax-cases/${postFilingCaseId}/notices/${created.body.id}`)
          .set('if-match', '"2"');
        expect(removed.status).toBe(204);
      }

      // CANCELLED case: GET works, POST/PATCH/DELETE return 409
      expect((await as('preparer-a').get(`/api/v1/tax-cases/${cancelledCaseId}/notices`)).status).toBe(
        200,
      );
      expect(
        (
          await as('preparer-a')
            .post(`/api/v1/tax-cases/${cancelledCaseId}/notices`)
            .send({ noticeTypeLabel: 'Blocked' })
        ).status,
      ).toBe(409);
      expect(
        (
          await as('preparer-a')
            .patch(`/api/v1/tax-cases/${cancelledCaseId}/notices/${randomUUID()}`)
            .set('content-type', 'application/merge-patch+json')
            .set('if-match', '"1"')
            .send({ status: 'CLOSED' })
        ).status,
      ).toBe(409);
      expect(
        (
          await as('preparer-a')
            .delete(`/api/v1/tax-cases/${cancelledCaseId}/notices/${randomUUID()}`)
            .set('if-match', '"1"')
        ).status,
      ).toBe(409);
    });
  });
});

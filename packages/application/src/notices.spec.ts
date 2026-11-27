import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ServiceError, type ActorContext } from './errors';
import {
  MAX_NOTICE_DOCUMENT_IDS,
  MAX_NOTICE_LABEL_LENGTH,
  MAX_NOTICE_NOTES_LENGTH,
  NOTICE_STATUSES,
  NoticeService,
  type CaseNoticePage,
  type CaseNoticeRecord,
  type NoticeCaseContext,
  type NoticeDelete,
  type NoticeInsert,
  type NoticeRepository,
  type NoticeStatus,
  type NoticeUpdate,
} from './notices';

const FIRM_A = randomUUID();
const FIRM_B = randomUUID();
const CLIENT_A = randomUUID();
const CLIENT_B = randomUUID();

const USER_PREPARER_A = randomUUID();
const USER_ASSIGNEE_A = randomUUID();
const USER_INACTIVE_A = randomUUID();
const USER_PARTNER_B = randomUUID();

const CASE_DRAFT_A = randomUUID();
const CASE_OTHER_A = randomUUID();
const CASE_FILED_A = randomUUID();
const CASE_APPROVED_A = randomUUID();
const CASE_PREPARED_A = randomUUID();
const CASE_CLOSED_A = randomUUID();
const CASE_CANCELLED_A = randomUUID();
const CASE_B = randomUUID();

const DOC_A1 = randomUUID();
const DOC_A2 = randomUUID();
const DOC_OTHER_CASE_A = randomUUID();
const DOC_FIRM_B = randomUUID();

const ACTOR_A: ActorContext = {
  firmId: FIRM_A,
  userId: USER_PREPARER_A,
  correlationId: 'corr-notice-test-001',
};

const ACTOR_A_NO_CORR: ActorContext = {
  firmId: FIRM_A,
  userId: USER_PREPARER_A,
};

const ACTOR_B: ActorContext = {
  firmId: FIRM_B,
  userId: USER_PARTNER_B,
};

function makeMemoryRepository() {
  const cases = new Map<string, NoticeCaseContext>([
    [`${FIRM_A}:${CASE_DRAFT_A}`, { id: CASE_DRAFT_A, clientId: CLIENT_A, status: 'DRAFT' }],
    [`${FIRM_A}:${CASE_OTHER_A}`, { id: CASE_OTHER_A, clientId: CLIENT_A, status: 'DRAFT' }],
    [`${FIRM_A}:${CASE_FILED_A}`, { id: CASE_FILED_A, clientId: CLIENT_A, status: 'FILED' }],
    [
      `${FIRM_A}:${CASE_APPROVED_A}`,
      { id: CASE_APPROVED_A, clientId: CLIENT_A, status: 'APPROVED' },
    ],
    [
      `${FIRM_A}:${CASE_PREPARED_A}`,
      { id: CASE_PREPARED_A, clientId: CLIENT_A, status: 'RETURN_PREPARED' },
    ],
    [`${FIRM_A}:${CASE_CLOSED_A}`, { id: CASE_CLOSED_A, clientId: CLIENT_A, status: 'CLOSED' }],
    [
      `${FIRM_A}:${CASE_CANCELLED_A}`,
      { id: CASE_CANCELLED_A, clientId: CLIENT_A, status: 'CANCELLED' },
    ],
    [`${FIRM_B}:${CASE_B}`, { id: CASE_B, clientId: CLIENT_B, status: 'DRAFT' }],
  ]);

  const activeMembers = new Set<string>([
    `${FIRM_A}:${USER_PREPARER_A}`,
    `${FIRM_A}:${USER_ASSIGNEE_A}`,
    `${FIRM_B}:${USER_PARTNER_B}`,
  ]);

  const memberNames = new Map<string, string>([
    [USER_PREPARER_A, 'Preparer A'],
    [USER_ASSIGNEE_A, 'Assignee A'],
    [USER_INACTIVE_A, 'Inactive A'],
    [USER_PARTNER_B, 'Partner B'],
  ]);

  const caseDocs = new Map<string, Set<string>>([
    [`${FIRM_A}:${CASE_DRAFT_A}`, new Set([DOC_A1, DOC_A2])],
    [`${FIRM_A}:${CASE_OTHER_A}`, new Set([DOC_OTHER_CASE_A])],
    [`${FIRM_B}:${CASE_B}`, new Set([DOC_FIRM_B])],
  ]);

  const notices = new Map<string, { firmId: string; record: CaseNoticeRecord }>();

  const calls = {
    list: [] as Array<{
      firmId: string;
      caseId: string;
      query: { status?: NoticeStatus; cursor?: string; limit: number };
    }>,
    inserts: [] as NoticeInsert[],
    updates: [] as NoticeUpdate[],
    deletes: [] as NoticeDelete[],
    assigneeChecks: [] as Array<{ firmId: string; userId: string }>,
    docChecks: [] as Array<{ firmId: string; caseId: string; documentIds: readonly string[] }>,
  };

  let simulateUpdateConflict = false;
  let simulateDeleteConflict = false;
  let seq = 0;

  const repository: NoticeRepository = {
    async findCase(firmId, caseId) {
      return cases.get(`${firmId}:${caseId}`) ?? null;
    },

    async isActiveFirmMember(firmId, userId) {
      calls.assigneeChecks.push({ firmId, userId });
      return activeMembers.has(`${firmId}:${userId}`);
    },

    async countCaseDocuments(firmId, caseId, documentIds) {
      calls.docChecks.push({ firmId, caseId, documentIds });
      const allowed = caseDocs.get(`${firmId}:${caseId}`);
      if (!allowed) return 0;
      return new Set(documentIds).size === 0
        ? 0
        : [...new Set(documentIds)].filter((id) => allowed.has(id)).length;
    },

    async list(firmId, caseId, query): Promise<CaseNoticePage> {
      calls.list.push({ firmId, caseId, query });
      const matching = [...notices.values()]
        .filter(
          (entry) =>
            entry.firmId === firmId &&
            entry.record.caseId === caseId &&
            (query.status === undefined || entry.record.status === query.status),
        )
        .map((entry) => entry.record);
      return {
        items: matching.slice(0, query.limit),
        nextCursor: matching.length > query.limit ? 'next-cursor-token' : null,
      };
    },

    async findById(firmId, caseId, noticeId) {
      const entry = notices.get(noticeId);
      if (!entry || entry.firmId !== firmId || entry.record.caseId !== caseId) {
        return null;
      }
      return entry.record;
    },

    async insert(input) {
      calls.inserts.push(input);
      seq += 1;
      const stamp = new Date(Date.UTC(2026, 10, 27, 0, 0, seq)).toISOString();
      const record: CaseNoticeRecord = {
        id: randomUUID(),
        caseId: input.caseId,
        clientId: input.clientId,
        noticeTypeLabel: input.noticeTypeLabel,
        referenceNumber: input.referenceNumber,
        receivedDate: input.receivedDate,
        dueDate: input.dueDate,
        status: input.status,
        assigneeUserId: input.assigneeUserId,
        assigneeDisplayName: input.assigneeUserId
          ? (memberNames.get(input.assigneeUserId) ?? null)
          : null,
        notes: input.notes,
        documentIds: [...input.documentIds],
        version: 1,
        createdAt: stamp,
        updatedAt: stamp,
      };
      notices.set(record.id, { firmId: input.firmId, record });
      return record;
    },

    async update(input) {
      calls.updates.push(input);
      if (simulateUpdateConflict) {
        simulateUpdateConflict = false;
        return null;
      }
      const entry = notices.get(input.noticeId);
      if (
        !entry ||
        entry.firmId !== input.firmId ||
        entry.record.caseId !== input.caseId ||
        entry.record.version !== input.expectedVersion
      ) {
        return null;
      }
      const prev = entry.record;
      const nextAssignee =
        input.patch.assigneeUserId !== undefined ? input.patch.assigneeUserId : prev.assigneeUserId;
      seq += 1;
      const updated: CaseNoticeRecord = {
        ...prev,
        ...(input.patch.noticeTypeLabel !== undefined
          ? { noticeTypeLabel: input.patch.noticeTypeLabel }
          : {}),
        ...(input.patch.referenceNumber !== undefined
          ? { referenceNumber: input.patch.referenceNumber }
          : {}),
        ...(input.patch.receivedDate !== undefined
          ? { receivedDate: input.patch.receivedDate }
          : {}),
        ...(input.patch.dueDate !== undefined ? { dueDate: input.patch.dueDate } : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
        ...(input.patch.assigneeUserId !== undefined
          ? {
              assigneeUserId: nextAssignee,
              assigneeDisplayName: nextAssignee ? (memberNames.get(nextAssignee) ?? null) : null,
            }
          : {}),
        ...(input.patch.notes !== undefined ? { notes: input.patch.notes } : {}),
        ...(input.patch.documentIds !== undefined
          ? { documentIds: [...input.patch.documentIds] }
          : {}),
        version: prev.version + 1,
        updatedAt: new Date(Date.UTC(2026, 10, 27, 0, 0, seq)).toISOString(),
      };
      notices.set(input.noticeId, { firmId: input.firmId, record: updated });
      return updated;
    },

    async delete(input) {
      calls.deletes.push(input);
      if (simulateDeleteConflict) {
        simulateDeleteConflict = false;
        return false;
      }
      const entry = notices.get(input.noticeId);
      if (
        !entry ||
        entry.firmId !== input.firmId ||
        entry.record.caseId !== input.caseId ||
        entry.record.version !== input.expectedVersion
      ) {
        return false;
      }
      notices.delete(input.noticeId);
      return true;
    },
  };

  return {
    repository,
    calls,
    caseDocs,
    triggerUpdateConflict() {
      simulateUpdateConflict = true;
    },
    triggerDeleteConflict() {
      simulateDeleteConflict = true;
    },
  };
}

async function expectServiceError(
  promise: Promise<unknown>,
  code: ServiceError['code'],
  fieldPath?: string,
): Promise<ServiceError> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(ServiceError);
  const serviceErr = caught as ServiceError;
  expect(serviceErr.code).toBe(code);
  if (fieldPath !== undefined) {
    expect(serviceErr.fieldErrors.some((f) => f.path === fieldPath)).toBe(true);
  }
  return serviceErr;
}

describe('NoticeService', () => {
  describe('createNotice', () => {
    it('applies defaults and trims noticeTypeLabel on minimal input', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: '  Section 143(1) Intimation  ',
      });

      expect(created).toMatchObject({
        caseId: CASE_DRAFT_A,
        clientId: CLIENT_A,
        noticeTypeLabel: 'Section 143(1) Intimation',
        referenceNumber: null,
        receivedDate: null,
        dueDate: null,
        status: 'OPEN',
        assigneeUserId: null,
        assigneeDisplayName: null,
        notes: '',
        documentIds: [],
        version: 1,
      });
      expect(mem.calls.assigneeChecks).toHaveLength(0);
      expect(mem.calls.docChecks).toHaveLength(0);
    });

    it('creates a notice with all workflow fields, leap date, trimmed referenceNumber, and deduplicated documentIds', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: '  Section 139(9) Defective Return  ',
        referenceNumber: '  CPC/2026/001  ',
        receivedDate: '2024-02-29',
        dueDate: '2026-07-15',
        status: 'IN_PROGRESS',
        assigneeUserId: USER_ASSIGNEE_A,
        notes: '  Keep internal spacing untouched  ',
        documentIds: [DOC_A2, DOC_A1, DOC_A2],
      });

      expect(created).toMatchObject({
        noticeTypeLabel: 'Section 139(9) Defective Return',
        referenceNumber: 'CPC/2026/001',
        receivedDate: '2024-02-29',
        dueDate: '2026-07-15',
        status: 'IN_PROGRESS',
        assigneeUserId: USER_ASSIGNEE_A,
        assigneeDisplayName: 'Assignee A',
        notes: '  Keep internal spacing untouched  ',
        documentIds: [DOC_A2, DOC_A1],
      });
    });

    it('forwards actorId and correlationId when defined, and omits correlationId when undefined', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      await service.createNotice(ACTOR_A, CASE_DRAFT_A, { noticeTypeLabel: '143(1)' });
      expect(mem.calls.inserts[0]).toMatchObject({
        actorId: USER_PREPARER_A,
        correlationId: 'corr-notice-test-001',
      });

      await service.createNotice(ACTOR_A_NO_CORR, CASE_DRAFT_A, { noticeTypeLabel: '142(1)' });
      expect(mem.calls.inserts[1]?.actorId).toBe(USER_PREPARER_A);
      expect('correlationId' in mem.calls.inserts[1]!).toBe(false);
    });

    it('allows notice creation, update, and deletion on FILED, APPROVED, RETURN_PREPARED, and CLOSED cases', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      for (const caseId of [CASE_FILED_A, CASE_APPROVED_A, CASE_PREPARED_A, CASE_CLOSED_A]) {
        const created = await service.createNotice(ACTOR_A, caseId, {
          noticeTypeLabel: 'Post-filing notice',
        });
        expect(created.caseId).toBe(caseId);

        const updated = await service.updateNotice(
          ACTOR_A,
          caseId,
          created.id,
          { status: 'RESPONDED' },
          1,
        );
        expect(updated.status).toBe('RESPONDED');
        expect(updated.version).toBe(2);

        await service.deleteNotice(ACTOR_A, caseId, created.id, 2);
      }
    });

    it('rejects mutations with 409 CONFLICT on CANCELLED cases while keeping reads allowed', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const page = await service.listNotices(ACTOR_A, CASE_CANCELLED_A);
      expect(page.items).toEqual([]);

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_CANCELLED_A, { noticeTypeLabel: '143(1)' }),
        'CONFLICT',
      );
      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_CANCELLED_A, randomUUID(), { status: 'CLOSED' }, 1),
        'CONFLICT',
      );
      await expectServiceError(
        service.deleteNotice(ACTOR_A, CASE_CANCELLED_A, randomUUID(), 1),
        'CONFLICT',
      );
    });

    it('rejects whitespace-only, non-string, and over-length labels and notes with 422', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      // Padded string whose trimmed length equals MAX_NOTICE_LABEL_LENGTH succeeds
      const exactPadded = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: `  ${'A'.repeat(MAX_NOTICE_LABEL_LENGTH)}  `,
      });
      expect(exactPadded.noticeTypeLabel).toHaveLength(MAX_NOTICE_LABEL_LENGTH);

      for (const badLabel of ['', '   ', '\t\n', 'A'.repeat(MAX_NOTICE_LABEL_LENGTH + 1), 123]) {
        await expectServiceError(
          service.createNotice(ACTOR_A, CASE_DRAFT_A, {
            noticeTypeLabel: badLabel as string,
          }),
          'VALIDATION_FAILED',
          '/noticeTypeLabel',
        );
      }

      for (const badRef of ['', '   ', 'R'.repeat(MAX_NOTICE_LABEL_LENGTH + 1), 456]) {
        await expectServiceError(
          service.createNotice(ACTOR_A, CASE_DRAFT_A, {
            noticeTypeLabel: 'Valid',
            referenceNumber: badRef as string,
          }),
          'VALIDATION_FAILED',
          '/referenceNumber',
        );
      }

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          notes: 'N'.repeat(MAX_NOTICE_NOTES_LENGTH + 1),
        }),
        'VALIDATION_FAILED',
        '/notes',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          notes: 99 as unknown as string,
        }),
        'VALIDATION_FAILED',
        '/notes',
      );
    });

    it('rejects invalid calendar dates while accepting valid leap dates', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const invalidDates = [
        '2026-02-30',
        '2025-02-29',
        '2026-04-31',
        '2026-13-01',
        '2026-00-10',
        '31-07-2026',
        12345,
      ];

      for (const badDate of invalidDates) {
        await expectServiceError(
          service.createNotice(ACTOR_A, CASE_DRAFT_A, {
            noticeTypeLabel: 'Valid',
            receivedDate: badDate as string,
          }),
          'VALIDATION_FAILED',
          '/receivedDate',
        );

        await expectServiceError(
          service.createNotice(ACTOR_A, CASE_DRAFT_A, {
            noticeTypeLabel: 'Valid',
            dueDate: badDate as string,
          }),
          'VALIDATION_FAILED',
          '/dueDate',
        );
      }
    });

    it('rejects inactive firm members and cross-firm assignees with 422', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          assigneeUserId: USER_INACTIVE_A,
        }),
        'VALIDATION_FAILED',
        '/assigneeUserId',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          assigneeUserId: USER_PARTNER_B,
        }),
        'VALIDATION_FAILED',
        '/assigneeUserId',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          assigneeUserId: 'not-a-uuid',
        }),
        'VALIDATION_FAILED',
        '/assigneeUserId',
      );
    });

    it('rejects cross-case, foreign-firm, and unknown documentIds with 404, and enforces MAX_NOTICE_DOCUMENT_IDS = 50 after deduplication', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          documentIds: [DOC_OTHER_CASE_A],
        }),
        'NOT_FOUND',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          documentIds: [DOC_FIRM_B],
        }),
        'NOT_FOUND',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          documentIds: [randomUUID()],
        }),
        'NOT_FOUND',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          documentIds: ['bad-uuid'],
        }),
        'VALIDATION_FAILED',
        '/documentIds/0',
      );

      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: 'Valid',
          documentIds: 'not-an-array' as unknown as string[],
        }),
        'VALIDATION_FAILED',
        '/documentIds',
      );

      const fiftyUniqueDocs = Array.from({ length: MAX_NOTICE_DOCUMENT_IDS }, () => randomUUID());
      mem.caseDocs.set(`${FIRM_A}:${CASE_DRAFT_A}`, new Set(fiftyUniqueDocs));

      // 51 items with 1 duplicate deduplicate to 50 and succeed
      const dedupedOk = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: '50 deduped docs',
        documentIds: [...fiftyUniqueDocs, fiftyUniqueDocs[0]!],
      });
      expect(dedupedOk.documentIds).toHaveLength(MAX_NOTICE_DOCUMENT_IDS);

      // 51 distinct UUIDs fail with 422
      const fiftyOneUniqueDocs = [...fiftyUniqueDocs, randomUUID()];
      await expectServiceError(
        service.createNotice(ACTOR_A, CASE_DRAFT_A, {
          noticeTypeLabel: '51 docs',
          documentIds: fiftyOneUniqueDocs,
        }),
        'VALIDATION_FAILED',
        '/documentIds',
      );
    });
  });

  describe('listNotices & getNotice', () => {
    it('validates query parameters, defaults limit to 25, and forwards status/cursor/limit', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      await service.listNotices(ACTOR_A, CASE_DRAFT_A);
      expect(mem.calls.list[0]).toEqual({
        firmId: FIRM_A,
        caseId: CASE_DRAFT_A,
        query: { limit: 25 },
      });

      await service.listNotices(ACTOR_A, CASE_DRAFT_A, {
        status: 'WAITING_CLIENT',
        cursor: 'opaque-cursor-token',
        limit: 10,
      });
      expect(mem.calls.list[1]).toEqual({
        firmId: FIRM_A,
        caseId: CASE_DRAFT_A,
        query: { status: 'WAITING_CLIENT', cursor: 'opaque-cursor-token', limit: 10 },
      });

      for (const badLimit of [0, -5, 101, 2.5, Number.NaN]) {
        await expectServiceError(
          service.listNotices(ACTOR_A, CASE_DRAFT_A, { limit: badLimit }),
          'VALIDATION_FAILED',
          '/limit',
        );
      }

      for (const badCursor of ['', 'c'.repeat(513), 42 as unknown as string]) {
        await expectServiceError(
          service.listNotices(ACTOR_A, CASE_DRAFT_A, { cursor: badCursor }),
          'VALIDATION_FAILED',
          '/cursor',
        );
      }

      await expectServiceError(
        service.listNotices(ACTOR_A, CASE_DRAFT_A, { status: 'BOGUS' as NoticeStatus }),
        'VALIDATION_FAILED',
        '/status',
      );
    });

    it('enforces firm and case isolation with 404 NOT_FOUND across all operations', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: 'Firm A Notice',
      });

      // Cross-firm actor cannot access Firm A's case
      await expectServiceError(service.listNotices(ACTOR_B, CASE_DRAFT_A), 'NOT_FOUND');
      await expectServiceError(service.getNotice(ACTOR_B, CASE_DRAFT_A, created.id), 'NOT_FOUND');
      await expectServiceError(
        service.createNotice(ACTOR_B, CASE_DRAFT_A, { noticeTypeLabel: 'X' }),
        'NOT_FOUND',
      );
      await expectServiceError(
        service.updateNotice(ACTOR_B, CASE_DRAFT_A, created.id, { status: 'CLOSED' }, 1),
        'NOT_FOUND',
      );
      await expectServiceError(
        service.deleteNotice(ACTOR_B, CASE_DRAFT_A, created.id, 1),
        'NOT_FOUND',
      );

      // Same firm, wrong caseId -> NOT_FOUND
      await expectServiceError(service.getNotice(ACTOR_A, CASE_OTHER_A, created.id), 'NOT_FOUND');
      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_OTHER_A, created.id, { status: 'CLOSED' }, 1),
        'NOT_FOUND',
      );
      await expectServiceError(
        service.deleteNotice(ACTOR_A, CASE_OTHER_A, created.id, 1),
        'NOT_FOUND',
      );
    });
  });

  describe('updateNotice & deleteNotice', () => {
    it('supports all workflow status transitions and clearing nullable fields', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      let record = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: '143(1)',
        referenceNumber: 'REF-1',
        receivedDate: '2026-06-01',
        dueDate: '2026-07-01',
        status: 'OPEN',
        assigneeUserId: USER_ASSIGNEE_A,
        notes: 'Initial note',
        documentIds: [DOC_A1],
      });

      for (const nextStatus of NOTICE_STATUSES) {
        record = await service.updateNotice(
          ACTOR_A,
          CASE_DRAFT_A,
          record.id,
          { status: nextStatus },
          record.version,
        );
        expect(record.status).toBe(nextStatus);
      }

      mem.calls.assigneeChecks.length = 0;
      mem.calls.docChecks.length = 0;

      const cleared = await service.updateNotice(
        ACTOR_A,
        CASE_DRAFT_A,
        record.id,
        {
          referenceNumber: null,
          receivedDate: null,
          dueDate: null,
          assigneeUserId: null,
          notes: '',
          documentIds: [],
        },
        record.version,
      );

      expect(cleared).toMatchObject({
        referenceNumber: null,
        receivedDate: null,
        dueDate: null,
        assigneeUserId: null,
        assigneeDisplayName: null,
        notes: '',
        documentIds: [],
        version: record.version + 1,
      });
      // Clearing assigneeUserId to null and documentIds to [] skips unnecessary lookups
      expect(mem.calls.assigneeChecks).toHaveLength(0);
      expect(mem.calls.docChecks).toHaveLength(0);
    });

    it('treats an empty patch as a no-op without calling repository.update, but still enforces version check', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: 'No-op test',
      });

      const unchanged = await service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, {}, 1);
      expect(unchanged).toEqual(created);
      expect(mem.calls.updates).toHaveLength(0);

      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, {}, 2),
        'PRECONDITION_FAILED',
      );
      expect(mem.calls.updates).toHaveLength(0);
    });

    it('validates patch fields before checking version mismatch', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: 'Precedence test',
      });

      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, { noticeTypeLabel: '   ' }, 999),
        'VALIDATION_FAILED',
        '/noticeTypeLabel',
      );
    });

    it('rejects invalid expectedVersion, stale version, and concurrent update/delete race conditions with 412', async () => {
      const mem = makeMemoryRepository();
      const service = new NoticeService(mem.repository);

      const created = await service.createNotice(ACTOR_A, CASE_DRAFT_A, {
        noticeTypeLabel: 'Concurrency test',
      });

      for (const badVersion of [0, -1, 1.5, Number.NaN]) {
        await expectServiceError(
          service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, { notes: 'x' }, badVersion),
          'VALIDATION_FAILED',
          '/If-Match',
        );
        await expectServiceError(
          service.deleteNotice(ACTOR_A, CASE_DRAFT_A, created.id, badVersion),
          'VALIDATION_FAILED',
          '/If-Match',
        );
      }

      // Stale version
      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, { notes: 'x' }, 2),
        'PRECONDITION_FAILED',
      );
      await expectServiceError(
        service.deleteNotice(ACTOR_A, CASE_DRAFT_A, created.id, 2),
        'PRECONDITION_FAILED',
      );

      // Concurrent race where repository returns null/false despite matching findById version
      mem.triggerUpdateConflict();
      await expectServiceError(
        service.updateNotice(ACTOR_A, CASE_DRAFT_A, created.id, { notes: 'race' }, 1),
        'PRECONDITION_FAILED',
      );

      mem.triggerDeleteConflict();
      await expectServiceError(
        service.deleteNotice(ACTOR_A, CASE_DRAFT_A, created.id, 1),
        'PRECONDITION_FAILED',
      );

      // Successful update & delete forward actorId and optional correlationId
      const updated = await service.updateNotice(
        ACTOR_A,
        CASE_DRAFT_A,
        created.id,
        { notes: 'updated' },
        1,
      );
      expect(mem.calls.updates.at(-1)).toMatchObject({
        actorId: USER_PREPARER_A,
        correlationId: 'corr-notice-test-001',
      });

      await service.deleteNotice(ACTOR_A_NO_CORR, CASE_DRAFT_A, updated.id, 2);
      expect(mem.calls.deletes.at(-1)?.actorId).toBe(USER_PREPARER_A);
      expect('correlationId' in mem.calls.deletes.at(-1)!).toBe(false);

      await expectServiceError(service.getNotice(ACTOR_A, CASE_DRAFT_A, updated.id), 'NOT_FOUND');
    });
  });
});

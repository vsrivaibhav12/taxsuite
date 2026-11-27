import { describe, expect, it } from 'vitest';
import {
  NOTICE_STATUSES,
  buildNoticeCreatePayload,
  buildNoticePatchPayload,
  canEditCaseNotices,
  canEditNoticesForRoles,
  emptyNoticeFormValues,
  isCalendarDate,
  noticeFormSchema,
  noticeStatusLabel,
  noticeStatusTone,
  noticeToFormValues,
  sortNoticesForDisplay,
  toggleDocumentSelection,
  validateNoticeForm,
  type CaseNotice,
  type NoticeFormValues,
} from './notices';

const DOC_1 = '11111111-1111-4111-8111-111111111111';
const DOC_2 = '22222222-2222-4222-8222-222222222222';
const USER_1 = '33333333-3333-4333-8333-333333333333';
const USER_2 = '44444444-4444-4444-8444-444444444444';

const FORBIDDEN_NON_WORKFLOW_KEYS = [
  'demandAmount',
  'demand',
  'payableAmount',
  'refundAmount',
  'cpcVariance',
  'asFiled',
  'perCpc',
  'variance',
  'replyDraft',
  'rectificationDraft',
  'statutoryDeadline',
  'legalClassification',
  'sendToClient',
  'sendToPortal',
] as const;

function makeNotice(overrides: Partial<CaseNotice> = {}): CaseNotice {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    caseId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    clientId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    noticeTypeLabel: '143(1) Intimation',
    referenceNumber: 'CPC/2627/123456',
    receivedDate: '2026-08-15',
    dueDate: '2026-09-14',
    status: 'OPEN',
    assigneeUserId: USER_1,
    assigneeDisplayName: 'Asha Preparer',
    notes: 'Verify intimation receipt in folder.',
    documentIds: [DOC_1],
    version: 2,
    createdAt: '2026-08-15T10:00:00Z',
    updatedAt: '2026-08-15T10:00:00Z',
    ...overrides,
  };
}

describe('notice status labels and tones', () => {
  it('maps every NoticeStatus value to a human label and tone', () => {
    expect(NOTICE_STATUSES).toEqual([
      'OPEN',
      'IN_PROGRESS',
      'WAITING_CLIENT',
      'RESPONDED',
      'CLOSED',
    ]);
    expect(noticeStatusLabel('OPEN')).toBe('Open');
    expect(noticeStatusLabel('IN_PROGRESS')).toBe('In progress');
    expect(noticeStatusLabel('WAITING_CLIENT')).toBe('Waiting on client');
    expect(noticeStatusLabel('RESPONDED')).toBe('Responded');
    expect(noticeStatusLabel('CLOSED')).toBe('Closed');
    expect(noticeStatusLabel('UNKNOWN_STATUS')).toBe('UNKNOWN_STATUS');

    expect(noticeStatusTone('OPEN')).toBe('bad');
    expect(noticeStatusTone('IN_PROGRESS')).toBe('amb');
    expect(noticeStatusTone('WAITING_CLIENT')).toBe('amb');
    expect(noticeStatusTone('RESPONDED')).toBe('ok');
    expect(noticeStatusTone('CLOSED')).toBe('none');
    expect(noticeStatusTone('UNKNOWN_STATUS')).toBe('none');
  });
});

describe('notice edit gating', () => {
  it('allows notice edits on FILED, APPROVED, RETURN_PREPARED, and CLOSED cases, and blocks CANCELLED', () => {
    for (const status of [
      'DRAFT',
      'COLLECTING',
      'PROCESSING',
      'CLARIFICATION',
      'READY_FOR_REVIEW',
      'UNDER_REVIEW',
      'APPROVED',
      'RETURN_PREPARED',
      'FILED',
      'CLOSED',
      'ON_HOLD',
    ]) {
      expect(canEditCaseNotices(status)).toBe(true);
    }
    expect(canEditCaseNotices('CANCELLED')).toBe(false);
  });

  it('allows writes only for preparer, partner, and admin roles', () => {
    expect(canEditNoticesForRoles(['TAX_PREPARER'])).toBe(true);
    expect(canEditNoticesForRoles(['PARTNER'])).toBe(true);
    expect(canEditNoticesForRoles(['ADMIN'])).toBe(true);
    expect(canEditNoticesForRoles(['REVIEWER', 'TAX_PREPARER'])).toBe(true);

    expect(canEditNoticesForRoles(['REVIEWER'])).toBe(false);
    expect(canEditNoticesForRoles(['AUDITOR'])).toBe(false);
    expect(canEditNoticesForRoles(['READ_ONLY'])).toBe(false);
    expect(canEditNoticesForRoles([])).toBe(false);
    expect(canEditNoticesForRoles(null)).toBe(false);
    expect(canEditNoticesForRoles(undefined)).toBe(false);
  });
});

describe('isCalendarDate', () => {
  it('accepts real YYYY-MM-DD dates and rejects invalid calendar dates or formats', () => {
    expect(isCalendarDate('2026-08-15')).toBe(true);
    expect(isCalendarDate('2024-02-29')).toBe(true);

    expect(isCalendarDate('2025-02-29')).toBe(false);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('15-08-2026')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });
});

describe('noticeFormSchema and validateNoticeForm', () => {
  it('accepts valid full and minimal drafts and trims boundary whitespace', () => {
    const minimal: NoticeFormValues = {
      ...emptyNoticeFormValues(),
      noticeTypeLabel: '  143(1) Intimation  ',
    };
    const minimalResult = validateNoticeForm(minimal);
    expect(minimalResult.ok).toBe(true);
    if (minimalResult.ok) {
      expect(minimalResult.data.noticeTypeLabel).toBe('143(1) Intimation');
    }

    const boundary120 = 'A'.repeat(120);
    const notes4000 = 'N'.repeat(4000);
    const fullResult = noticeFormSchema.safeParse({
      noticeTypeLabel: `  ${boundary120}  `,
      referenceNumber: `  ${boundary120}  `,
      receivedDate: '2026-08-01',
      dueDate: '2026-09-01',
      status: 'WAITING_CLIENT',
      assigneeUserId: USER_1,
      notes: notes4000,
      documentIds: [DOC_1, DOC_2],
    });
    expect(fullResult.success).toBe(true);
  });

  it('rejects empty or whitespace-only noticeTypeLabel and over-length values', () => {
    for (const badLabel of ['', '   ', '\t\n ']) {
      const res = validateNoticeForm({ ...emptyNoticeFormValues(), noticeTypeLabel: badLabel });
      expect(res.ok).toBe(false);
    }

    const tooLongLabel = validateNoticeForm({
      ...emptyNoticeFormValues(),
      noticeTypeLabel: 'X'.repeat(121),
    });
    expect(tooLongLabel.ok).toBe(false);

    const tooLongRef = validateNoticeForm({
      ...emptyNoticeFormValues(),
      noticeTypeLabel: '143(1)',
      referenceNumber: 'R'.repeat(121),
    });
    expect(tooLongRef.ok).toBe(false);

    const tooLongNotes = validateNoticeForm({
      ...emptyNoticeFormValues(),
      noticeTypeLabel: '143(1)',
      notes: 'N'.repeat(4001),
    });
    expect(tooLongNotes.ok).toBe(false);
  });

  it('rejects invalid dates, invalid UUIDs, duplicate documentIds, and invalid status', () => {
    expect(
      validateNoticeForm({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        receivedDate: '2026-02-30',
      }).ok,
    ).toBe(false);

    expect(
      validateNoticeForm({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        dueDate: '31-07-2026',
      }).ok,
    ).toBe(false);

    expect(
      validateNoticeForm({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        assigneeUserId: 'not-a-uuid',
      }).ok,
    ).toBe(false);

    expect(
      validateNoticeForm({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        documentIds: ['not-a-uuid'],
      }).ok,
    ).toBe(false);

    expect(
      validateNoticeForm({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        documentIds: [DOC_1, DOC_1],
      }).ok,
    ).toBe(false);

    expect(
      noticeFormSchema.safeParse({
        ...emptyNoticeFormValues(),
        noticeTypeLabel: '143(1)',
        status: 'APPEAL_FILED',
      }).success,
    ).toBe(false);
  });
});

describe('noticeToFormValues and buildNoticeCreatePayload', () => {
  it('maps nullable CaseNotice fields to empty strings and clones documentIds', () => {
    const notice = makeNotice({
      referenceNumber: null,
      receivedDate: null,
      dueDate: null,
      assigneeUserId: null,
      assigneeDisplayName: null,
    });
    const draft = noticeToFormValues(notice);
    expect(draft).toEqual({
      noticeTypeLabel: '143(1) Intimation',
      referenceNumber: '',
      receivedDate: '',
      dueDate: '',
      status: 'OPEN',
      assigneeUserId: '',
      notes: 'Verify intimation receipt in folder.',
      documentIds: [DOC_1],
    });
    draft.documentIds.push(DOC_2);
    expect(notice.documentIds).toEqual([DOC_1]);
  });

  it('normalizes trimmed strings, empty optionals to null, deduplicates documentIds, and emits zero non-workflow keys', () => {
    const payload = buildNoticeCreatePayload({
      noticeTypeLabel: '  139(9) Defective  ',
      referenceNumber: '   ',
      receivedDate: ' 2026-08-10 ',
      dueDate: '',
      status: 'IN_PROGRESS',
      assigneeUserId: '  ',
      notes: 'Requested client confirmation.',
      documentIds: [DOC_1, DOC_2, DOC_1],
    });

    expect(payload).toEqual({
      noticeTypeLabel: '139(9) Defective',
      referenceNumber: null,
      receivedDate: '2026-08-10',
      dueDate: null,
      status: 'IN_PROGRESS',
      assigneeUserId: null,
      notes: 'Requested client confirmation.',
      documentIds: [DOC_1, DOC_2],
    });

    for (const forbidden of FORBIDDEN_NON_WORKFLOW_KEYS) {
      expect(payload).not.toHaveProperty(forbidden);
    }
  });
});

describe('buildNoticePatchPayload', () => {
  it('returns null when nothing changed (including surrounding whitespace equivalence)', () => {
    const notice = makeNotice();
    const draft = noticeToFormValues(notice);
    draft.noticeTypeLabel = `  ${draft.noticeTypeLabel}  `;
    draft.referenceNumber = ` ${draft.referenceNumber} `;
    expect(buildNoticePatchPayload(notice, draft)).toBeNull();
  });

  it('emits only changed fields and explicit null when clearing optional fields', () => {
    const notice = makeNotice();
    const draft: NoticeFormValues = {
      ...noticeToFormValues(notice),
      referenceNumber: '   ',
      receivedDate: '',
      dueDate: '',
      assigneeUserId: '',
      status: 'RESPONDED',
      notes: 'Uploaded response acknowledgement.',
      documentIds: [DOC_1, DOC_2],
    };

    const patch = buildNoticePatchPayload(notice, draft);
    expect(patch).toEqual({
      referenceNumber: null,
      receivedDate: null,
      dueDate: null,
      assigneeUserId: null,
      status: 'RESPONDED',
      notes: 'Uploaded response acknowledgement.',
      documentIds: [DOC_1, DOC_2],
    });
    expect(patch).not.toHaveProperty('noticeTypeLabel');

    for (const forbidden of FORBIDDEN_NON_WORKFLOW_KEYS) {
      expect(patch).not.toHaveProperty(forbidden);
    }
  });

  it('tracks assignee and noticeTypeLabel edits without touching unchanged fields', () => {
    const notice = makeNotice();
    const draft = noticeToFormValues(notice);
    draft.noticeTypeLabel = '143(1) Intimation — Revised';
    draft.assigneeUserId = USER_2;

    const patch = buildNoticePatchPayload(notice, draft);
    expect(patch).toEqual({
      noticeTypeLabel: '143(1) Intimation — Revised',
      assigneeUserId: USER_2,
    });
  });
});

describe('toggleDocumentSelection and sortNoticesForDisplay', () => {
  it('toggles documentIds immutably and deduplicates', () => {
    const initial = [DOC_1];
    const added = toggleDocumentSelection(initial, DOC_2);
    expect(added).toEqual([DOC_1, DOC_2]);
    expect(initial).toEqual([DOC_1]);

    const removed = toggleDocumentSelection(added, DOC_1);
    expect(removed).toEqual([DOC_2]);
    expect(added).toEqual([DOC_1, DOC_2]);
  });

  it('sorts open notices before closed, earliest dueDate first, null dueDate after dated, newest createdAt tie-breaker', () => {
    const closedSoon = makeNotice({
      id: '1',
      status: 'CLOSED',
      dueDate: '2026-08-01',
      createdAt: '2026-08-20T10:00:00Z',
    });
    const openNoDueOlder = makeNotice({
      id: '2',
      status: 'OPEN',
      dueDate: null,
      createdAt: '2026-08-10T10:00:00Z',
    });
    const openNoDueNewer = makeNotice({
      id: '3',
      status: 'WAITING_CLIENT',
      dueDate: null,
      createdAt: '2026-08-18T10:00:00Z',
    });
    const openDueLater = makeNotice({
      id: '4',
      status: 'IN_PROGRESS',
      dueDate: '2026-09-30',
      createdAt: '2026-08-12T10:00:00Z',
    });
    const openDueSooner = makeNotice({
      id: '5',
      status: 'OPEN',
      dueDate: '2026-08-25',
      createdAt: '2026-08-11T10:00:00Z',
    });

    const input = [closedSoon, openNoDueOlder, openDueLater, openNoDueNewer, openDueSooner];
    const sorted = sortNoticesForDisplay(input);

    expect(sorted.map((item) => item.id)).toEqual(['5', '4', '3', '2', '1']);
    expect(input.map((item) => item.id)).toEqual(['1', '2', '4', '3', '5']);
  });
});

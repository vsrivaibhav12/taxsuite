import { z } from 'zod';
import type { components } from '@taxsuite/api-client';
import { PREPARER_ROLES } from './case-intake';

export type NoticeStatus = components['schemas']['NoticeStatus'];
export type CaseNotice = components['schemas']['CaseNotice'];
export type CaseNoticeCreate = components['schemas']['CaseNoticeCreate'];
export type CaseNoticePatch = components['schemas']['CaseNoticePatch'];
export type CaseNoticePage = components['schemas']['CaseNoticePage'];
export type CaseStatus = components['schemas']['CaseStatus'];
export type FirmMember = components['schemas']['FirmMember'];
export type SourceDocument = components['schemas']['SourceDocument'];

export type NoticeTone = 'bad' | 'amb' | 'ok' | 'none';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const NOTICE_STATUS_TUPLE = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CLIENT',
  'RESPONDED',
  'CLOSED',
] as const satisfies readonly [NoticeStatus, ...NoticeStatus[]];

export const NOTICE_STATUSES: readonly NoticeStatus[] = Object.freeze([...NOTICE_STATUS_TUPLE]);

export const NOTICE_STATUS_LABELS: Readonly<Record<NoticeStatus, string>> = Object.freeze({
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  WAITING_CLIENT: 'Waiting on client',
  RESPONDED: 'Responded',
  CLOSED: 'Closed',
});

const NOTICE_STATUS_TONES: Readonly<Record<NoticeStatus, NoticeTone>> = Object.freeze({
  OPEN: 'bad',
  IN_PROGRESS: 'amb',
  WAITING_CLIENT: 'amb',
  RESPONDED: 'ok',
  CLOSED: 'none',
});

export function noticeStatusLabel(status: string): string {
  return (NOTICE_STATUS_LABELS as Readonly<Record<string, string>>)[status] ?? status;
}

export function noticeStatusTone(status: string): NoticeTone {
  return (NOTICE_STATUS_TONES as Readonly<Record<string, NoticeTone>>)[status] ?? 'none';
}

/**
 * Notices often arrive after a return is filed (for example 143(1)), so
 * workflow notice tracking remains editable on every non-CANCELLED case status.
 */
export function canEditCaseNotices(caseStatus: CaseStatus | string): boolean {
  return caseStatus !== 'CANCELLED';
}

/** Matches server RBAC `case:write` (`TAX_PREPARER`, `PARTNER`, `ADMIN`). */
export function canEditNoticesForRoles(roles: readonly string[] | null | undefined): boolean {
  if (!roles || roles.length === 0) return false;
  return roles.some((role) => PREPARER_ROLES.has(role));
}

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isNoticeUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export interface NoticeFormValues {
  noticeTypeLabel: string;
  referenceNumber: string;
  receivedDate: string;
  dueDate: string;
  status: NoticeStatus;
  assigneeUserId: string;
  notes: string;
  documentIds: string[];
}

export function emptyNoticeFormValues(): NoticeFormValues {
  return {
    noticeTypeLabel: '',
    referenceNumber: '',
    receivedDate: '',
    dueDate: '',
    status: 'OPEN',
    assigneeUserId: '',
    notes: '',
    documentIds: [],
  };
}

export function noticeToFormValues(notice: CaseNotice): NoticeFormValues {
  return {
    noticeTypeLabel: notice.noticeTypeLabel,
    referenceNumber: notice.referenceNumber ?? '',
    receivedDate: notice.receivedDate ?? '',
    dueDate: notice.dueDate ?? '',
    status: notice.status,
    assigneeUserId: notice.assigneeUserId ?? '',
    notes: notice.notes,
    documentIds: [...notice.documentIds],
  };
}

export const noticeFormSchema = z.object({
  noticeTypeLabel: z
    .string()
    .trim()
    .min(1, { message: 'Enter a notice type or section label.' })
    .max(120, { message: 'Keep the notice type label to 120 characters or fewer.' }),
  referenceNumber: z
    .string()
    .trim()
    .max(120, { message: 'Keep the reference number to 120 characters or fewer.' }),
  receivedDate: z
    .string()
    .trim()
    .refine((value) => value === '' || isCalendarDate(value), {
      message: 'Use a real calendar date in YYYY-MM-DD form, or leave received date empty.',
    }),
  dueDate: z
    .string()
    .trim()
    .refine((value) => value === '' || isCalendarDate(value), {
      message: 'Use a real calendar date in YYYY-MM-DD form, or leave due date empty.',
    }),
  status: z.enum(NOTICE_STATUS_TUPLE, { message: 'Choose a valid workflow status.' }),
  assigneeUserId: z
    .string()
    .trim()
    .refine((value) => value === '' || isNoticeUuid(value), {
      message: 'Choose an active firm member or leave unassigned.',
    }),
  notes: z.string().max(4000, { message: 'Keep notes to 4000 characters or fewer.' }),
  documentIds: z
    .array(
      z
        .string()
        .trim()
        .refine((value) => isNoticeUuid(value), {
          message: 'Linked case documents must be valid UUIDs.',
        }),
    )
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Linked case documents must not contain duplicates.',
    }),
});

export function validateNoticeForm(
  values: NoticeFormValues,
): { ok: true; data: NoticeFormValues } | { ok: false; message: string } {
  const parsed = noticeFormSchema.safeParse(values);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  const message = parsed.error.issues[0]?.message ?? 'Check the notice details and try again.';
  return { ok: false, message };
}

function trimmedOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function dedupeDocumentIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = raw.trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function buildNoticeCreatePayload(values: NoticeFormValues): CaseNoticeCreate {
  return {
    noticeTypeLabel: values.noticeTypeLabel.trim(),
    referenceNumber: trimmedOrNull(values.referenceNumber),
    receivedDate: trimmedOrNull(values.receivedDate),
    dueDate: trimmedOrNull(values.dueDate),
    status: values.status,
    assigneeUserId: trimmedOrNull(values.assigneeUserId),
    notes: values.notes,
    documentIds: dedupeDocumentIds(values.documentIds),
  };
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

export function buildNoticePatchPayload(
  previous: CaseNotice,
  next: NoticeFormValues,
): CaseNoticePatch | null {
  const patch: CaseNoticePatch = {};

  const nextType = next.noticeTypeLabel.trim();
  if (nextType !== previous.noticeTypeLabel) {
    patch.noticeTypeLabel = nextType;
  }

  const nextRef = trimmedOrNull(next.referenceNumber);
  if (nextRef !== (previous.referenceNumber ?? null)) {
    patch.referenceNumber = nextRef;
  }

  const nextReceived = trimmedOrNull(next.receivedDate);
  if (nextReceived !== (previous.receivedDate ?? null)) {
    patch.receivedDate = nextReceived;
  }

  const nextDue = trimmedOrNull(next.dueDate);
  if (nextDue !== (previous.dueDate ?? null)) {
    patch.dueDate = nextDue;
  }

  if (next.status !== previous.status) {
    patch.status = next.status;
  }

  const nextAssignee = trimmedOrNull(next.assigneeUserId);
  if (nextAssignee !== (previous.assigneeUserId ?? null)) {
    patch.assigneeUserId = nextAssignee;
  }

  if (next.notes !== previous.notes) {
    patch.notes = next.notes;
  }

  const prevDocs = dedupeDocumentIds(previous.documentIds);
  const nextDocs = dedupeDocumentIds(next.documentIds);
  if (!sameStringArray(prevDocs, nextDocs)) {
    patch.documentIds = nextDocs;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function toggleDocumentSelection(current: readonly string[], documentId: string): string[] {
  const deduped = dedupeDocumentIds(current);
  if (deduped.includes(documentId)) {
    return deduped.filter((id) => id !== documentId);
  }
  return [...deduped, documentId];
}

export function sortNoticesForDisplay(notices: readonly CaseNotice[]): CaseNotice[] {
  return [...notices].sort((a, b) => {
    const aClosed = a.status === 'CLOSED' ? 1 : 0;
    const bClosed = b.status === 'CLOSED' ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;

    const aDue = a.dueDate ?? null;
    const bDue = b.dueDate ?? null;
    if (aDue !== null && bDue !== null && aDue !== bDue) {
      return aDue.localeCompare(bDue);
    }
    if (aDue !== null && bDue === null) return -1;
    if (aDue === null && bDue !== null) return 1;

    if (a.createdAt !== b.createdAt) {
      return b.createdAt.localeCompare(a.createdAt);
    }
    return a.id.localeCompare(b.id);
  });
}

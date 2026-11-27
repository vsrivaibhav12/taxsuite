import type { CaseStatus, UUID } from '@taxsuite/domain';
import { ServiceError, type ActorContext } from './errors';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const NOTICE_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CLIENT',
  'RESPONDED',
  'CLOSED',
] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

const NOTICE_STATUS_SET = new Set<string>(NOTICE_STATUSES);

export const MAX_NOTICE_DOCUMENT_IDS = 50;
export const MAX_NOTICE_LABEL_LENGTH = 120;
export const MAX_NOTICE_NOTES_LENGTH = 4000;

export interface CaseNoticeRecord {
  id: UUID;
  caseId: UUID;
  clientId: UUID;
  noticeTypeLabel: string;
  referenceNumber: string | null;
  receivedDate: string | null;
  dueDate: string | null;
  status: NoticeStatus;
  assigneeUserId: UUID | null;
  assigneeDisplayName: string | null;
  notes: string;
  documentIds: UUID[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CaseNoticeCreateInput {
  noticeTypeLabel: string;
  referenceNumber?: string | null;
  receivedDate?: string | null;
  dueDate?: string | null;
  status?: NoticeStatus;
  assigneeUserId?: UUID | null;
  notes?: string;
  documentIds?: UUID[];
}

export interface CaseNoticePatchInput {
  noticeTypeLabel?: string;
  referenceNumber?: string | null;
  receivedDate?: string | null;
  dueDate?: string | null;
  status?: NoticeStatus;
  assigneeUserId?: UUID | null;
  notes?: string;
  documentIds?: UUID[];
}

export interface CaseNoticeListQuery {
  status?: NoticeStatus;
  cursor?: string;
  limit?: number;
}

export interface CaseNoticePage {
  items: CaseNoticeRecord[];
  nextCursor: string | null;
}

export interface NoticeCaseContext {
  id: UUID;
  clientId: UUID;
  status: CaseStatus;
}

export interface NoticeInsert {
  firmId: UUID;
  clientId: UUID;
  caseId: UUID;
  noticeTypeLabel: string;
  referenceNumber: string | null;
  receivedDate: string | null;
  dueDate: string | null;
  status: NoticeStatus;
  assigneeUserId: UUID | null;
  notes: string;
  documentIds: UUID[];
  actorId: UUID;
  correlationId?: string;
}

export interface NoticePatchData {
  noticeTypeLabel?: string;
  referenceNumber?: string | null;
  receivedDate?: string | null;
  dueDate?: string | null;
  status?: NoticeStatus;
  assigneeUserId?: UUID | null;
  notes?: string;
  documentIds?: UUID[];
}

export interface NoticeUpdate {
  firmId: UUID;
  caseId: UUID;
  noticeId: UUID;
  expectedVersion: number;
  patch: NoticePatchData;
  actorId: UUID;
  correlationId?: string;
}

export interface NoticeDelete {
  firmId: UUID;
  caseId: UUID;
  noticeId: UUID;
  expectedVersion: number;
  actorId: UUID;
  correlationId?: string;
}

export interface NoticeRepository {
  findCase(firmId: UUID, caseId: UUID): Promise<NoticeCaseContext | null>;
  isActiveFirmMember(firmId: UUID, userId: UUID): Promise<boolean>;
  countCaseDocuments(firmId: UUID, caseId: UUID, documentIds: readonly UUID[]): Promise<number>;
  list(
    firmId: UUID,
    caseId: UUID,
    query: { status?: NoticeStatus; cursor?: string; limit: number },
  ): Promise<CaseNoticePage>;
  findById(firmId: UUID, caseId: UUID, noticeId: UUID): Promise<CaseNoticeRecord | null>;
  insert(input: NoticeInsert): Promise<CaseNoticeRecord>;
  update(input: NoticeUpdate): Promise<CaseNoticeRecord | null>;
  delete(input: NoticeDelete): Promise<boolean>;
}

function badField(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

function requireUuid(value: unknown, path: string): UUID {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    badField(path, `${path.slice(1)} must be a valid UUID`);
  }
  return value;
}

function optionalUuid(value: unknown, path: string): UUID | null {
  if (value === undefined || value === null) return null;
  return requireUuid(value, path);
}

function requireTrimmedText(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string') {
    badField(path, `${path.slice(1)} must be non-empty text of at most ${maxLength} characters`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    badField(path, `${path.slice(1)} must be non-empty text of at most ${maxLength} characters`);
  }
  return trimmed;
}

function optionalTrimmedText(value: unknown, path: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  return requireTrimmedText(value, path, maxLength);
}

function optionalIsoDate(value: unknown, path: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    badField(path, `${path.slice(1)} must be a valid YYYY-MM-DD date`);
  }
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    badField(path, `${path.slice(1)} must be a valid YYYY-MM-DD date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    badField(path, `${path.slice(1)} must be a valid calendar date`);
  }
  return value;
}

function requireStatus(value: unknown, path = '/status'): NoticeStatus {
  if (typeof value !== 'string' || !NOTICE_STATUS_SET.has(value)) {
    badField(path, `status must be one of ${NOTICE_STATUSES.join(', ')}`);
  }
  return value as NoticeStatus;
}

function requireNotes(value: unknown, path = '/notes'): string {
  if (typeof value !== 'string' || value.length > MAX_NOTICE_NOTES_LENGTH) {
    badField(path, `notes must be a string of at most ${MAX_NOTICE_NOTES_LENGTH} characters`);
  }
  return value;
}

function normalizeDocumentIds(value: unknown): UUID[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    badField('/documentIds', 'documentIds must be an array of UUIDs');
  }
  const validated: UUID[] = [];
  for (let i = 0; i < value.length; i += 1) {
    validated.push(requireUuid(value[i], `/documentIds/${i}`));
  }
  const deduped = [...new Set(validated)];
  if (deduped.length > MAX_NOTICE_DOCUMENT_IDS) {
    badField(
      '/documentIds',
      `documentIds cannot contain more than ${MAX_NOTICE_DOCUMENT_IDS} items`,
    );
  }
  return deduped;
}

function clampLimit(limit: unknown): number {
  if (limit === undefined) return 25;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    badField('/limit', 'limit must be an integer between 1 and 100');
  }
  return limit;
}

function assertExpectedVersion(expectedVersion: number): void {
  if (
    typeof expectedVersion !== 'number' ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    badField('/If-Match', 'If-Match must contain a positive integer resource version');
  }
}

/**
 * Operational workflow service for recording and managing per-case notices.
 * Strictly workflow-only (R1-R15): stores no legal interpretations, tax
 * computations, demand/variance figures, reply drafts, or portal transmissions.
 */
export class NoticeService {
  constructor(private readonly repository: NoticeRepository) {}

  private async requireCase(
    actor: ActorContext,
    caseId: UUID,
    options: { editable: boolean },
  ): Promise<NoticeCaseContext> {
    const taxCase = await this.repository.findCase(actor.firmId, caseId);
    if (!taxCase) {
      throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    }
    if (options.editable && taxCase.status === 'CANCELLED') {
      throw new ServiceError(
        'CONFLICT',
        `Case ${taxCase.id} is CANCELLED and no longer accepts notice changes`,
      );
    }
    return taxCase;
  }

  private async requireActiveAssignee(firmId: UUID, userId: UUID | null): Promise<void> {
    if (userId === null) return;
    const active = await this.repository.isActiveFirmMember(firmId, userId);
    if (!active) {
      badField('/assigneeUserId', 'assigneeUserId must belong to an active member of this firm');
    }
  }

  private async requireCaseDocuments(
    firmId: UUID,
    caseId: UUID,
    documentIds: readonly UUID[],
  ): Promise<void> {
    if (documentIds.length === 0) return;
    const count = await this.repository.countCaseDocuments(firmId, caseId, documentIds);
    if (count !== documentIds.length) {
      throw new ServiceError(
        'NOT_FOUND',
        'One or more source documents were not found for this case',
      );
    }
  }

  async listNotices(
    actor: ActorContext,
    caseId: UUID,
    query: CaseNoticeListQuery = {},
  ): Promise<CaseNoticePage> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const status = query.status !== undefined ? requireStatus(query.status) : undefined;
    if (
      query.cursor !== undefined &&
      (typeof query.cursor !== 'string' || query.cursor.length === 0 || query.cursor.length > 512)
    ) {
      badField('/cursor', 'cursor is not valid');
    }
    const limit = clampLimit(query.limit);
    await this.requireCase(actor, validCaseId, { editable: false });
    return this.repository.list(actor.firmId, validCaseId, {
      ...(status !== undefined ? { status } : {}),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit,
    });
  }

  async getNotice(actor: ActorContext, caseId: UUID, noticeId: UUID): Promise<CaseNoticeRecord> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const validNoticeId = requireUuid(noticeId, '/noticeId');
    await this.requireCase(actor, validCaseId, { editable: false });
    const record = await this.repository.findById(actor.firmId, validCaseId, validNoticeId);
    if (!record) {
      throw new ServiceError('NOT_FOUND', 'Notice not found for this case');
    }
    return record;
  }

  async createNotice(
    actor: ActorContext,
    caseId: UUID,
    input: CaseNoticeCreateInput,
  ): Promise<CaseNoticeRecord> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const taxCase = await this.requireCase(actor, validCaseId, { editable: true });

    const noticeTypeLabel = requireTrimmedText(
      input.noticeTypeLabel,
      '/noticeTypeLabel',
      MAX_NOTICE_LABEL_LENGTH,
    );
    const referenceNumber = optionalTrimmedText(
      input.referenceNumber,
      '/referenceNumber',
      MAX_NOTICE_LABEL_LENGTH,
    );
    const receivedDate = optionalIsoDate(input.receivedDate, '/receivedDate');
    const dueDate = optionalIsoDate(input.dueDate, '/dueDate');
    const status = input.status === undefined ? 'OPEN' : requireStatus(input.status);
    const assigneeUserId = optionalUuid(input.assigneeUserId, '/assigneeUserId');
    const notes = input.notes === undefined ? '' : requireNotes(input.notes);
    const documentIds = normalizeDocumentIds(input.documentIds);

    await this.requireActiveAssignee(actor.firmId, assigneeUserId);
    await this.requireCaseDocuments(actor.firmId, validCaseId, documentIds);

    return this.repository.insert({
      firmId: actor.firmId,
      clientId: taxCase.clientId,
      caseId: validCaseId,
      noticeTypeLabel,
      referenceNumber,
      receivedDate,
      dueDate,
      status,
      assigneeUserId,
      notes,
      documentIds,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  async updateNotice(
    actor: ActorContext,
    caseId: UUID,
    noticeId: UUID,
    patch: CaseNoticePatchInput,
    expectedVersion: number,
  ): Promise<CaseNoticeRecord> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const validNoticeId = requireUuid(noticeId, '/noticeId');
    assertExpectedVersion(expectedVersion);

    await this.requireCase(actor, validCaseId, { editable: true });
    const before = await this.repository.findById(actor.firmId, validCaseId, validNoticeId);
    if (!before) {
      throw new ServiceError('NOT_FOUND', 'Notice not found for this case');
    }

    const changes: NoticePatchData = {};
    if (patch.noticeTypeLabel !== undefined) {
      changes.noticeTypeLabel = requireTrimmedText(
        patch.noticeTypeLabel,
        '/noticeTypeLabel',
        MAX_NOTICE_LABEL_LENGTH,
      );
    }
    if (patch.referenceNumber !== undefined) {
      changes.referenceNumber = optionalTrimmedText(
        patch.referenceNumber,
        '/referenceNumber',
        MAX_NOTICE_LABEL_LENGTH,
      );
    }
    if (patch.receivedDate !== undefined) {
      changes.receivedDate = optionalIsoDate(patch.receivedDate, '/receivedDate');
    }
    if (patch.dueDate !== undefined) {
      changes.dueDate = optionalIsoDate(patch.dueDate, '/dueDate');
    }
    if (patch.status !== undefined) {
      changes.status = requireStatus(patch.status);
    }
    if (patch.assigneeUserId !== undefined) {
      changes.assigneeUserId = optionalUuid(patch.assigneeUserId, '/assigneeUserId');
    }
    if (patch.notes !== undefined) {
      changes.notes = requireNotes(patch.notes);
    }
    if (patch.documentIds !== undefined) {
      changes.documentIds = normalizeDocumentIds(patch.documentIds);
    }

    if (before.version !== expectedVersion) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'Notice version has changed; reload before updating',
      );
    }

    if (Object.keys(changes).length === 0) {
      return before;
    }

    if (changes.assigneeUserId !== undefined && changes.assigneeUserId !== null) {
      await this.requireActiveAssignee(actor.firmId, changes.assigneeUserId);
    }
    if (changes.documentIds !== undefined) {
      await this.requireCaseDocuments(actor.firmId, validCaseId, changes.documentIds);
    }

    const updated = await this.repository.update({
      firmId: actor.firmId,
      caseId: validCaseId,
      noticeId: validNoticeId,
      expectedVersion,
      patch: changes,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'Notice version has changed; reload before updating',
      );
    }
    return updated;
  }

  async deleteNotice(
    actor: ActorContext,
    caseId: UUID,
    noticeId: UUID,
    expectedVersion: number,
  ): Promise<void> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const validNoticeId = requireUuid(noticeId, '/noticeId');
    assertExpectedVersion(expectedVersion);

    await this.requireCase(actor, validCaseId, { editable: true });
    const before = await this.repository.findById(actor.firmId, validCaseId, validNoticeId);
    if (!before) {
      throw new ServiceError('NOT_FOUND', 'Notice not found for this case');
    }
    if (before.version !== expectedVersion) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'Notice version has changed; reload before deleting',
      );
    }

    const deleted = await this.repository.delete({
      firmId: actor.firmId,
      caseId: validCaseId,
      noticeId: validNoticeId,
      expectedVersion,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!deleted) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'Notice version has changed; reload before deleting',
      );
    }
  }
}

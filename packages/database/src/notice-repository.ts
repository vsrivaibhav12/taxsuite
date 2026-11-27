import {
  ServiceError,
  type CaseNoticePage,
  type CaseNoticeRecord,
  type NoticeCaseContext,
  type NoticeDelete,
  type NoticeInsert,
  type NoticeRepository,
  type NoticeStatus,
  type NoticeUpdate,
} from '@taxsuite/application';
import type { CaseStatus, UUID } from '@taxsuite/domain';
import type { Pool, PoolClient } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface CaseRow {
  id: string;
  client_id: string;
  status: CaseStatus;
}

interface NoticeRow {
  id: string;
  tax_case_id: string;
  client_id: string;
  notice_type_label: string;
  reference_number: string | null;
  received_date: string | null;
  due_date: string | null;
  status: NoticeStatus;
  assignee_user_id: string | null;
  assignee_display_name: string | null;
  notes: string;
  document_ids: string[] | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_at_token: string;
}

const NOTICE_COLUMNS = `
  n.id,
  n.tax_case_id,
  n.client_id,
  n.notice_type_label,
  n.reference_number,
  n.received_date::text AS received_date,
  n.due_date::text AS due_date,
  n.status,
  n.assignee_user_id,
  u.full_name AS assignee_display_name,
  n.notes,
  COALESCE(
    (
      SELECT array_agg(d.source_document_id ORDER BY d.linked_at ASC, d.source_document_id ASC)
        FROM case_notice_documents d
       WHERE d.firm_id = n.firm_id
         AND d.tax_case_id = n.tax_case_id
         AND d.notice_id = n.id
    ),
    '{}'::uuid[]
  ) AS document_ids,
  n.version,
  n.created_at,
  n.updated_at,
  n.created_at::text AS created_at_token
`;

const NOTICE_FROM = 'FROM case_notices n LEFT JOIN app_users u ON u.id = n.assignee_user_id';

function isValidCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function mapNotice(row: NoticeRow): CaseNoticeRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    clientId: row.client_id,
    noticeTypeLabel: row.notice_type_label,
    referenceNumber: row.reference_number,
    receivedDate: row.received_date,
    dueDate: row.due_date,
    status: row.status,
    assigneeUserId: row.assignee_user_id,
    assigneeDisplayName: row.assignee_display_name,
    notes: row.notes,
    documentIds: row.document_ids ?? [],
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function encodeCursor(dueDate: string | null, createdAtToken: string, id: string): string {
  return Buffer.from(
    JSON.stringify({ d: dueDate, c: createdAtToken, i: id }),
    'utf8',
  ).toString('base64url');
}

function invalidCursorError(): ServiceError {
  return new ServiceError('VALIDATION_FAILED', 'Invalid cursor', [
    { path: '/cursor', code: 'INVALID_VALUE', message: 'cursor is not valid' },
  ]);
}

function decodeCursor(cursor: string): { dueDate: string | null; createdAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      d?: unknown;
      c?: unknown;
      i?: unknown;
    };
    if (typeof parsed !== 'object' || parsed === null) throw new Error('shape');
    if (
      parsed.d !== null &&
      (typeof parsed.d !== 'string' || !isValidCalendarDate(parsed.d))
    ) {
      throw new Error('dueDate');
    }
    if (
      typeof parsed.c !== 'string' ||
      parsed.c.length === 0 ||
      Number.isNaN(Date.parse(parsed.c))
    ) {
      throw new Error('createdAt');
    }
    if (typeof parsed.i !== 'string' || !UUID_PATTERN.test(parsed.i)) {
      throw new Error('id');
    }
    return { dueDate: parsed.d, createdAt: parsed.c, id: parsed.i };
  } catch {
    throw invalidCursorError();
  }
}

function isPgError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === code;
}

function pgConstraint(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  return (error as { constraint?: string }).constraint;
}

function auditCorrelationId(correlationId?: string): string | undefined {
  if (!correlationId || !UUID_PATTERN.test(correlationId)) {
    return undefined;
  }
  return correlationId;
}

function noticeAuditSummary(record: CaseNoticeRecord): Record<string, unknown> {
  return {
    version: record.version,
    status: record.status,
    dueDate: record.dueDate,
    receivedDate: record.receivedDate,
    assigneeUserId: record.assigneeUserId,
    documentIds: record.documentIds,
  };
}

function mapForeignKeyError(error: unknown): never {
  if (isPgError(error, '23503')) {
    if (pgConstraint(error) === 'case_notices_firm_id_assignee_user_id_fkey') {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'assigneeUserId must belong to an active member of this firm',
        [
          {
            path: '/assigneeUserId',
            code: 'INVALID_VALUE',
            message: 'assigneeUserId must belong to an active member of this firm',
          },
        ],
      );
    }
    throw new ServiceError(
      'NOT_FOUND',
      'Referenced tax case, client, or source document was not found',
    );
  }
  throw error;
}

export class PgNoticeRepository implements NoticeRepository {
  constructor(private readonly pool: Pool) {}

  async findCase(firmId: UUID, caseId: UUID): Promise<NoticeCaseContext | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CaseRow>(
        `SELECT id, client_id, status
           FROM tax_cases
          WHERE firm_id = $1 AND id = $2`,
        [firmId, caseId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        clientId: row.client_id,
        status: row.status,
      };
    });
  }

  async isActiveFirmMember(firmId: UUID, userId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query(
        `SELECT 1
           FROM firm_memberships m
           JOIN app_users u ON u.id = m.user_id
          WHERE m.firm_id = $1
            AND m.user_id = $2
            AND m.is_active
            AND u.is_active
          LIMIT 1`,
        [firmId, userId],
      );
      return rows.length > 0;
    });
  }

  async countCaseDocuments(
    firmId: UUID,
    caseId: UUID,
    documentIds: readonly UUID[],
  ): Promise<number> {
    const uniqueIds = [...new Set(documentIds)];
    if (uniqueIds.length === 0) return 0;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM source_documents
          WHERE firm_id = $1
            AND tax_case_id = $2
            AND id = ANY($3::uuid[])`,
        [firmId, caseId, uniqueIds],
      );
      return rows[0]?.n ?? 0;
    });
  }

  async list(
    firmId: UUID,
    caseId: UUID,
    query: { status?: NoticeStatus; cursor?: string; limit: number },
  ): Promise<CaseNoticePage> {
    const cursor = query.cursor !== undefined ? decodeCursor(query.cursor) : null;
    try {
      return await withTenant(this.pool, firmId, async (client) => {
        const { rows } = await client.query<NoticeRow>(
          `SELECT ${NOTICE_COLUMNS}
             ${NOTICE_FROM}
            WHERE n.firm_id = $1
              AND n.tax_case_id = $2
              AND ($3::text IS NULL OR n.status = $3)
              AND (
                $4::uuid IS NULL
                OR CASE
                     WHEN $5::date IS NOT NULL THEN
                       n.due_date IS NULL
                       OR n.due_date > $5::date
                       OR (
                         n.due_date = $5::date
                         AND (n.created_at, n.id) < ($6::timestamptz, $4::uuid)
                       )
                     ELSE
                       n.due_date IS NULL
                       AND (n.created_at, n.id) < ($6::timestamptz, $4::uuid)
                   END
              )
            ORDER BY n.due_date ASC NULLS LAST, n.created_at DESC, n.id DESC
            LIMIT $7`,
          [
            firmId,
            caseId,
            query.status ?? null,
            cursor?.id ?? null,
            cursor?.dueDate ?? null,
            cursor?.createdAt ?? null,
            query.limit + 1,
          ],
        );
        const hasMore = rows.length > query.limit;
        const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
        const last = pageRows[pageRows.length - 1];
        return {
          items: pageRows.map(mapNotice),
          nextCursor:
            hasMore && last ? encodeCursor(last.due_date, last.created_at_token, last.id) : null,
        };
      });
    } catch (error) {
      if (isPgError(error, '22007') || isPgError(error, '22008') || isPgError(error, '22P02')) {
        throw invalidCursorError();
      }
      throw error;
    }
  }

  async findById(firmId: UUID, caseId: UUID, noticeId: UUID): Promise<CaseNoticeRecord | null> {
    return withTenant(this.pool, firmId, (client) =>
      this.selectById(client, firmId, caseId, noticeId),
    );
  }

  async insert(input: NoticeInsert): Promise<CaseNoticeRecord> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO case_notices (
             firm_id, client_id, tax_case_id, notice_type_label, reference_number,
             received_date, due_date, status, assignee_user_id, notes, created_by, updated_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
           RETURNING id`,
          [
            input.firmId,
            input.clientId,
            input.caseId,
            input.noticeTypeLabel,
            input.referenceNumber,
            input.receivedDate,
            input.dueDate,
            input.status,
            input.assigneeUserId,
            input.notes,
            input.actorId,
          ],
        );
        const id = rows[0]?.id;
        if (!id) {
          throw new Error('Case notice insert returned no row');
        }

        const uniqueDocumentIds = [...new Set(input.documentIds)];
        if (uniqueDocumentIds.length > 0) {
          await client.query(
            `INSERT INTO case_notice_documents (
               firm_id, tax_case_id, notice_id, source_document_id, linked_by
             )
             SELECT $1, $2, $3, doc_id, $4
               FROM unnest($5::uuid[]) AS doc_id
             ON CONFLICT (notice_id, source_document_id) DO NOTHING`,
            [input.firmId, input.caseId, id, input.actorId, uniqueDocumentIds],
          );
        }

        const created = await this.selectById(client, input.firmId, input.caseId, id);
        if (!created) {
          throw new Error('Case notice was not readable after insert');
        }

        const corr = auditCorrelationId(input.correlationId);
        await insertAuditEvent(client, {
          firmId: input.firmId,
          actorId: input.actorId,
          caseId: input.caseId,
          entityType: 'CASE_NOTICE',
          entityId: created.id,
          actionCode: 'CREATE',
          after: noticeAuditSummary(created),
          ...(corr !== undefined ? { correlationId: corr } : {}),
        });

        return created;
      });
    } catch (error) {
      mapForeignKeyError(error);
    }
  }

  async update(input: NoticeUpdate): Promise<CaseNoticeRecord | null> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const beforeRow = await this.selectRowById(
          client,
          input.firmId,
          input.caseId,
          input.noticeId,
          true,
        );
        if (!beforeRow || beforeRow.version !== input.expectedVersion) {
          return null;
        }
        const before = mapNotice(beforeRow);

        const assignments: string[] = [];
        const values: unknown[] = [
          input.firmId,
          input.caseId,
          input.noticeId,
          input.expectedVersion,
        ];
        const add = (column: string, value: unknown): void => {
          values.push(value);
          assignments.push(`${column} = $${values.length}`);
        };

        if (input.patch.noticeTypeLabel !== undefined) {
          add('notice_type_label', input.patch.noticeTypeLabel);
        }
        if (input.patch.referenceNumber !== undefined) {
          add('reference_number', input.patch.referenceNumber);
        }
        if (input.patch.receivedDate !== undefined) {
          add('received_date', input.patch.receivedDate);
        }
        if (input.patch.dueDate !== undefined) {
          add('due_date', input.patch.dueDate);
        }
        if (input.patch.status !== undefined) {
          add('status', input.patch.status);
        }
        if (input.patch.assigneeUserId !== undefined) {
          add('assignee_user_id', input.patch.assigneeUserId);
        }
        if (input.patch.notes !== undefined) {
          add('notes', input.patch.notes);
        }
        add('updated_by', input.actorId);

        const updateResult = await client.query(
          `UPDATE case_notices
              SET ${assignments.join(', ')},
                  updated_at = now(),
                  version = version + 1
            WHERE firm_id = $1
              AND tax_case_id = $2
              AND id = $3
              AND version = $4`,
          values,
        );
        if ((updateResult.rowCount ?? 0) === 0) {
          return null;
        }

        if (input.patch.documentIds !== undefined) {
          await client.query(
            `DELETE FROM case_notice_documents
              WHERE firm_id = $1
                AND tax_case_id = $2
                AND notice_id = $3`,
            [input.firmId, input.caseId, input.noticeId],
          );
          const uniqueDocumentIds = [...new Set(input.patch.documentIds)];
          if (uniqueDocumentIds.length > 0) {
            await client.query(
              `INSERT INTO case_notice_documents (
                 firm_id, tax_case_id, notice_id, source_document_id, linked_by
               )
               SELECT $1, $2, $3, doc_id, $4
                 FROM unnest($5::uuid[]) AS doc_id
               ON CONFLICT (notice_id, source_document_id) DO NOTHING`,
              [input.firmId, input.caseId, input.noticeId, input.actorId, uniqueDocumentIds],
            );
          }
        }

        const after = await this.selectById(client, input.firmId, input.caseId, input.noticeId);
        if (!after) {
          throw new Error('Case notice was not readable after update');
        }

        const corr = auditCorrelationId(input.correlationId);
        await insertAuditEvent(client, {
          firmId: input.firmId,
          actorId: input.actorId,
          caseId: input.caseId,
          entityType: 'CASE_NOTICE',
          entityId: input.noticeId,
          actionCode: 'UPDATE',
          before: noticeAuditSummary(before),
          after: {
            ...noticeAuditSummary(after),
            changedFields: Object.keys(input.patch),
          },
          ...(corr !== undefined ? { correlationId: corr } : {}),
        });

        return after;
      });
    } catch (error) {
      mapForeignKeyError(error);
    }
  }

  async delete(input: NoticeDelete): Promise<boolean> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const beforeRow = await this.selectRowById(
        client,
        input.firmId,
        input.caseId,
        input.noticeId,
        true,
      );
      if (!beforeRow || beforeRow.version !== input.expectedVersion) {
        return false;
      }
      const before = mapNotice(beforeRow);

      const deleteResult = await client.query(
        `DELETE FROM case_notices
          WHERE firm_id = $1
            AND tax_case_id = $2
            AND id = $3
            AND version = $4`,
        [input.firmId, input.caseId, input.noticeId, input.expectedVersion],
      );
      if ((deleteResult.rowCount ?? 0) === 0) {
        return false;
      }

      const corr = auditCorrelationId(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'CASE_NOTICE',
        entityId: input.noticeId,
        actionCode: 'DELETE',
        before: noticeAuditSummary(before),
        ...(corr !== undefined ? { correlationId: corr } : {}),
      });

      return true;
    });
  }

  private async selectRowById(
    client: PoolClient,
    firmId: UUID,
    caseId: UUID,
    noticeId: UUID,
    forUpdate = false,
  ): Promise<NoticeRow | null> {
    const lockClause = forUpdate ? ' FOR UPDATE OF n' : '';
    const { rows } = await client.query<NoticeRow>(
      `SELECT ${NOTICE_COLUMNS}
         ${NOTICE_FROM}
        WHERE n.firm_id = $1
          AND n.tax_case_id = $2
          AND n.id = $3${lockClause}`,
      [firmId, caseId, noticeId],
    );
    return rows[0] ?? null;
  }

  private async selectById(
    client: PoolClient,
    firmId: UUID,
    caseId: UUID,
    noticeId: UUID,
  ): Promise<CaseNoticeRecord | null> {
    const row = await this.selectRowById(client, firmId, caseId, noticeId, false);
    return row ? mapNotice(row) : null;
  }
}

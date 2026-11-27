import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
// Nest injects NoticeService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  MAX_NOTICE_DOCUMENT_IDS,
  MAX_NOTICE_LABEL_LENGTH,
  MAX_NOTICE_NOTES_LENGTH,
  NOTICE_STATUSES,
  NoticeService,
  ServiceError,
} from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const NoticeListQuery = z
  .object({
    status: z.enum(NOTICE_STATUSES).optional(),
    cursor: z.string().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

const NoticeCreateSchema = z
  .object({
    noticeTypeLabel: z.string().trim().min(1).max(MAX_NOTICE_LABEL_LENGTH),
    referenceNumber: z.string().trim().min(1).max(MAX_NOTICE_LABEL_LENGTH).nullable().optional(),
    receivedDate: IsoDate.nullable().optional(),
    dueDate: IsoDate.nullable().optional(),
    status: z.enum(NOTICE_STATUSES).optional(),
    assigneeUserId: Uuid.nullable().optional(),
    notes: z.string().max(MAX_NOTICE_NOTES_LENGTH).optional(),
    documentIds: z.array(Uuid).max(MAX_NOTICE_DOCUMENT_IDS).optional(),
  })
  .strict();

const NoticePatchSchema = NoticeCreateSchema.partial().strict();

function versionOf(value: string | undefined): number {
  if (!value) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Send the ETag (version) returned with the resource',
      },
    ]);
  }
  const match = /^"?(\d+)"?$/.exec(value.trim());
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match must contain the resource version');
  }
  return Number(match[1]);
}

function versioned<T extends { id: string; version: number }>(record: T, response: Response): T {
  response.setHeader('ETag', `"${record.version}"`);
  return record;
}

@Controller('tax-cases')
export class NoticesController {
  constructor(private readonly notices: NoticeService) {}

  @Get(':caseId/notices')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const filter = parse(NoticeListQuery, query);
    return this.notices.listNotices(actorOf(session), validCaseId, {
      ...(filter.status !== undefined ? { status: filter.status } : {}),
      ...(filter.cursor !== undefined ? { cursor: filter.cursor } : {}),
      ...(filter.limit !== undefined ? { limit: filter.limit } : {}),
    });
  }

  @Post(':caseId/notices')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const input = parse(NoticeCreateSchema, body);
    const record = await this.notices.createNotice(actorOf(session), validCaseId, input);
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${validCaseId}/notices/${record.id}`);
    return versioned(record, response);
  }

  @Get(':caseId/notices/:noticeId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('noticeId') noticeId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const validNoticeId = parse(Uuid, noticeId);
    const record = await this.notices.getNotice(actorOf(session), validCaseId, validNoticeId);
    return versioned(record, response);
  }

  @Patch(':caseId/notices/:noticeId')
  @RequirePermission('case:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('noticeId') noticeId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const validNoticeId = parse(Uuid, noticeId);
    const patch = parse(NoticePatchSchema, body);
    const expectedVersion = versionOf(ifMatch);
    const record = await this.notices.updateNotice(
      actorOf(session),
      validCaseId,
      validNoticeId,
      patch,
      expectedVersion,
    );
    return versioned(record, response);
  }

  @Delete(':caseId/notices/:noticeId')
  @RequirePermission('case:write')
  async remove(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('noticeId') noticeId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res() response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const validNoticeId = parse(Uuid, noticeId);
    const expectedVersion = versionOf(ifMatch);
    await this.notices.deleteNotice(actorOf(session), validCaseId, validNoticeId, expectedVersion);
    response.status(204).end();
  }
}

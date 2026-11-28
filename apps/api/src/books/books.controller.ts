import { Body, Controller, Get, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
// Nest injects BooksService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  BOOKS_IMPORT_FORMATS,
  BOOKS_LINES,
  BooksService,
  MAX_TRIAL_BALANCE_BYTES,
} from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const ImportFileSchema = z
  .object({
    format: z.enum(BOOKS_IMPORT_FORMATS),
    content: z.string().min(1).max(MAX_TRIAL_BALANCE_BYTES),
  })
  .strict();

const MappingsSchema = z
  .object({
    mappings: z
      .array(
        z
          .object({
            ledgerName: z.string().trim().min(1).max(200),
            line: z.enum(BOOKS_LINES),
          })
          .strict(),
      )
      .min(1)
      .max(5000),
  })
  .strict();

/**
 * Accounting books for a case. Read-only towards Tally (R14); an import is a proposal until a
 * preparer confirms it (R12); nothing here computes tax.
 */
@Controller('tax-cases')
export class BooksController {
  constructor(private readonly books: BooksService) {}

  @Get(':caseId/books/connector')
  @RequirePermission('case:read')
  handshake() {
    return this.books.handshake();
  }

  @Get(':caseId/books/imports')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return { items: await this.books.listImports(actorOf(session), parse(Uuid, caseId)) };
  }

  @Post(':caseId/books/imports')
  @RequirePermission('case:write')
  async importFile(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const record = await this.books.importFile(
      actorOf(session),
      validCaseId,
      parse(ImportFileSchema, body),
    );
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${validCaseId}/books/imports/${record.id}`);
    return record;
  }

  @Post(':caseId/books/imports/from-connector')
  @RequirePermission('case:write')
  async importFromConnector(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const validCaseId = parse(Uuid, caseId);
    const record = await this.books.importFromConnector(actorOf(session), validCaseId);
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${validCaseId}/books/imports/${record.id}`);
    return record;
  }

  @Get(':caseId/books/imports/:importId')
  @RequirePermission('case:read')
  get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('importId') importId: string,
  ) {
    return this.books.getImport(actorOf(session), parse(Uuid, caseId), parse(Uuid, importId));
  }

  @Post(':caseId/books/imports/:importId/confirm')
  @HttpCode(200)
  @RequirePermission('case:write')
  confirm(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('importId') importId: string,
  ) {
    return this.books.confirmImport(actorOf(session), parse(Uuid, caseId), parse(Uuid, importId));
  }

  @Put(':caseId/books/mappings')
  @RequirePermission('case:write')
  async saveMappings(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
  ) {
    const input = parse(MappingsSchema, body);
    return {
      mappings: await this.books.saveMappings(actorOf(session), parse(Uuid, caseId), input.mappings),
    };
  }
}

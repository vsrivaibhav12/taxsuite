import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';// Nest injects DocumentService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DocumentService, ServiceError } from '@taxsuite/application';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const UploadIntentSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(200),
    sizeBytes: z.number().int().positive(),
    documentType: z.string().trim().min(2).max(40),
  })
  .strict();

const RegisterSchema = z
  .object({
    documentType: z.string().trim().min(2).max(40),
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(200),
    sizeBytes: z.number().int().positive(),
    uploadToken: z.string().min(16).max(512),
    sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  })
  .strict();

const ReviewSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'CORRECT', 'REJECT']),
    correctedValue: z.unknown().optional(),
    note: z.string().max(2000).optional(),
  })
  .strict();

function idempotencyKeyOf(value: string | undefined): string {
  if (!value || value.length < 12 || value.length > 128) {
    throw new ServiceError('VALIDATION_FAILED', 'Idempotency-Key header is required', [
      {
        path: '/Idempotency-Key',
        code: 'REQUIRED',
        message: 'Send a unique key of 12-128 characters for this operation',
      },
    ]);
  }
  return value;
}

export function toDocument(document: {
  id: string;
  caseId: string;
  documentType: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string | null;
  status: string;
  uploadedAt: string;
  pageCount: number | null;
  scanStatus: string;
  scanEngine: string | null;
  scanCompletedAt: string | null;
}): Record<string, unknown> {
  return {
    id: document.id,
    caseId: document.caseId,
    documentType: document.documentType,
    filename: document.filename,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    sha256: document.sha256,
    status: document.status,
    uploadedAt: document.uploadedAt,
    pageCount: document.pageCount,
    scanStatus: document.scanStatus,
    scanEngine: document.scanEngine,
    scanCompletedAt: document.scanCompletedAt,
  };
}

@Controller('tax-cases')
export class CaseDocumentsController {
  constructor(private readonly documents: DocumentService) {}

  @Post(':caseId/documents/upload-intents')
  @RequirePermission('document:write')
  async createIntent(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const intent = await this.documents.createIntent(
      actorOf(session),
      parse(Uuid, caseId),
      parse(UploadIntentSchema, body),
    );
    response.status(201);
    return {
      documentId: intent.documentId,
      uploadToken: intent.uploadToken,
      uploadUrl: intent.uploadUrl,
      expiresAt: intent.expiresAt,
      method: intent.method,
      requiredHeaders: intent.requiredHeaders,
    };
  }

  @Get(':caseId/documents')
  @RequirePermission('document:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const { items } = await this.documents.list(actorOf(session), parse(Uuid, caseId));
    return { items: items.map(toDocument) };
  }

  @Post(':caseId/documents')
  @RequirePermission('document:write')
  async register(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const registered = await this.documents.register(
      actorOf(session),
      parse(Uuid, caseId),
      parse(RegisterSchema, body),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(202);
    response.setHeader('Location', `/api/v1/documents/${registered.document.id}`);
    return { document: toDocument(registered.document), job: registered.job };
  }
}

/** Single-use upload target issued by the upload intent; raw bytes, not JSON. */
@Controller('document-uploads')
export class DocumentUploadsController {
  constructor(private readonly documents: DocumentService) {}

  @Put(':token')
  @RequirePermission('document:write')
  async upload(
    @CurrentSession() session: ServerSession,
    @Param('token') token: string,
    @Req() request: Request,
  ) {
    if (!Buffer.isBuffer(request.body)) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'Send the file as application/octet-stream raw bytes',
      );
    }
    const stored = await this.documents.storeUploadedBytes(actorOf(session), token, request.body);
    return { sizeBytes: stored.sizeBytes, sha256: stored.sha256 };
  }
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentService) {}

  @Get(':documentId')
  @RequirePermission('document:read')
  async get(@CurrentSession() session: ServerSession, @Param('documentId') documentId: string) {
    return toDocument(await this.documents.get(actorOf(session), parse(Uuid, documentId)));
  }

  @Get(':documentId/content')
  @RequirePermission('document:read')
  async download(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
    @Res() response: Response,
  ) {
    const file = await this.documents.download(actorOf(session), parse(Uuid, documentId));
    const safeName = file.filename.replace(/["\\\r\n]/g, '_');
    // PDFs are reviewed inside the application; other types stay downloads.
    const disposition = file.mimeType === 'application/pdf' ? 'inline' : 'attachment';
    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Content-Length', file.body.length);
    response.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    response.setHeader('ETag', `"${file.sha256}"`);
    response.setHeader('X-Content-SHA256', file.sha256);
    response.setHeader('X-Content-Verification', 'verified');
    response.setHeader('Cache-Control', 'private, no-store');
    response.end(file.body);
  }

  @Post(':documentId/scan')
  @RequirePermission('document:write')
  async scan(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.documents.rescan(actorOf(session), parse(Uuid, documentId));
    response.setHeader('X-Scan-Status', result.scan.status);
    return { document: toDocument(result.document), scan: result.scan };
  }

  @Post(':documentId/process')
  @RequirePermission('document:write')
  async process(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const job = await this.documents.process(
      actorOf(session),
      parse(Uuid, documentId),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(202);
    return job;
  }

  @Get(':documentId/extraction')
  @RequirePermission('document:read')
  async extraction(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
  ) {
    const bundle = await this.documents.listExtraction(
      actorOf(session),
      parse(Uuid, documentId),
    );
    return {
      document: toDocument(bundle.document),
      runs: bundle.runs,
    };
  }

  @Get(':documentId/extracted-facts/:factId/history')
  @RequirePermission('document:read')
  async history(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
    @Param('factId') factId: string,
  ) {
    const items = await this.documents.listFactHistory(
      actorOf(session),
      parse(Uuid, documentId),
      parse(Uuid, factId),
    );
    return { items };
  }

  @Post(':documentId/extracted-facts/:factId/review')
  @RequirePermission('fact:confirm')
  async review(
    @CurrentSession() session: ServerSession,
    @Param('documentId') documentId: string,
    @Param('factId') factId: string,
    @Body() body: unknown,
  ) {
    const input = parse(ReviewSchema, body);
    const result = await this.documents.reviewExtractedFact(
      actorOf(session),
      parse(Uuid, documentId),
      parse(Uuid, factId),
      input.decision,
      {
        ...(input.correctedValue !== undefined ? { correctedValue: input.correctedValue } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
    );
    return { fact: result.fact, extracted: result.extracted };
  }
}

@Controller('jobs')
export class JobsController {
  constructor(private readonly documents: DocumentService) {}

  @Get(':jobId')
  @RequirePermission('document:read')
  async get(@CurrentSession() session: ServerSession, @Param('jobId') jobId: string) {
    return this.documents.getJob(actorOf(session), parse(Uuid, jobId));
  }

  @Post(':jobId/replay')
  @RequirePermission('case:write')
  async replay(
    @CurrentSession() session: ServerSession,
    @Param('jobId') jobId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const job = await this.documents.replayJob(
      actorOf(session),
      parse(Uuid, jobId),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(202);
    response.setHeader('Location', `/api/v1/jobs/${job.id}`);
    return job;
  }
}

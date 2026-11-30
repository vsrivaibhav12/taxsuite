import { Body, Controller, Post } from '@nestjs/common';
// Nest injects IntimationService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { IntimationService, ServiceError, parseEml } from '@taxsuite/application';
import { extractPdfText } from '@taxsuite/document-ingestion';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const MAX_BASE64_CHARS = 7_000_000;

const IngestSchema = z
  .object({
    format: z.enum(['EML_BASE64', 'PDF_BASE64', 'TEXT']),
    content: z.string().min(1).max(MAX_BASE64_CHARS),
    filename: z.string().trim().min(1).max(255).nullable().optional(),
    caseId: z.string().uuid().optional(),
  })
  .strict();

/**
 * Reads a forwarded notice file. Nothing is stored, sent or fetched: the response is a
 * proposal for a preparer to review (R12), and recording it is a separate, explicit call to
 * the notices register.
 */
@Controller('intimations')
export class IntimationsController {
  constructor(private readonly intimations: IntimationService) {}

  @Post('ingest')
  @RequirePermission('case:write')
  async ingest(@CurrentSession() session: ServerSession, @Body() body: unknown) {
    const input = parse(IngestSchema, body);
    const common = {
      ...(input.filename ? { filename: input.filename } : {}),
      ...(input.caseId ? { caseId: input.caseId } : {}),
    };
    if (input.format === 'TEXT') {
      return this.intimations.ingest(actorOf(session), { ...common, text: input.content });
    }
    const bytes = Buffer.from(input.content, 'base64');
    if (bytes.length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'The file content is empty or not valid base64');
    }
    if (input.format === 'PDF_BASE64') {
      const text = await readPdf(bytes);
      return this.intimations.ingest(actorOf(session), { ...common, pdfText: text });
    }
    const attachmentTexts: string[] = [];
    for (const attachment of parseEml(bytes).attachments) {
      const isPdf = attachment.contentType === 'application/pdf' || /\.pdf$/i.test(attachment.filename ?? '');
      if (isPdf && attachmentTexts.length < 3) {
        attachmentTexts.push(await readPdf(attachment.content).catch(() => ''));
      }
    }
    return this.intimations.ingest(actorOf(session), { ...common, eml: bytes, attachmentTexts });
  }
}

async function readPdf(bytes: Buffer): Promise<string> {
  let text: string;
  try {
    text = await extractPdfText(new Uint8Array(bytes));
  } catch {
    throw new ServiceError('VALIDATION_FAILED', 'The PDF could not be read as text');
  }
  if (text.trim().length === 0) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The PDF has no text layer (it may be a scan); paste the notice text instead',
    );
  }
  return text;
}

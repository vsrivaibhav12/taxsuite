import { Body, Controller, Get, Headers, Param, Post, Res } from '@nestjs/common';
import { safePortalFilename } from '@taxsuite/integrations';
import { ServiceError } from '@taxsuite/application';
// Nest needs the service's runtime metadata for constructor injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PortalFetchService } from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
// Nest needs the coordinator's runtime metadata for constructor injection.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PortalFetchCoordinator } from './portal-fetch.coordinator.js';

const Uuid = z.string().uuid();
const CreateSchema = z
  .object({
    authenticationMode: z.enum(['TAXPAYER', 'ERI_PORTAL']),
    artifactKinds: z
      .array(
        z.enum([
          'PREFILL_JSON',
          'AIS_JSON',
          'AIS_PDF',
          'TIS_PDF',
          'FORM_26AS_TXT',
          'FORM_26AS_PDF',
        ]),
      )
      .min(1)
      .max(6),
    authorisationReference: z.string().trim().min(3).max(200),
  })
  .strict();

const PORTAL_KINDS = [
  'PREFILL_JSON',
  'AIS_JSON',
  'AIS_PDF',
  'TIS_PDF',
  'FORM_26AS_TXT',
  'FORM_26AS_PDF',
] as const;

function idempotencyKeyOf(value: string | undefined): string {
  if (!value || value.length < 12 || value.length > 128) {
    throw new ServiceError('VALIDATION_FAILED', 'Idempotency-Key header is required');
  }
  return value;
}

@Controller()
export class PortalFetchController {
  constructor(
    private readonly service: PortalFetchService,
    private readonly coordinator: PortalFetchCoordinator,
  ) {}

  @Post('tax-cases/:caseId/portal-fetch-runs')
  @RequirePermission('document:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(CreateSchema, body);
    const run = await this.service.create(
      actorOf(session),
      parse(Uuid, caseId),
      {
        authenticationMode: input.authenticationMode,
        artifactKinds: input.artifactKinds,
        authorisationReference: input.authorisationReference,
      },
      idempotencyKeyOf(key),
    );
    response.status(201);
    return run;
  }

  /**
   * A file the preparer downloaded from the portal in their own browser, sent by the TaxSuite
   * extension. The body is the raw file; the kind and filename travel in headers.
   */
  @Post('tax-cases/:caseId/portal-captures')
  @RequirePermission('document:write')
  async capture(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Headers('x-portal-kind') kindHeader: string | undefined,
    @Headers('x-portal-filename') filenameHeader: string | undefined,
    @Headers('x-authorisation-reference') authorisationHeader: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const kind = parse(z.enum(PORTAL_KINDS), kindHeader);
    if (!Buffer.isBuffer(body)) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'Send the downloaded file as the raw request body',
      );
    }
    let suggested: string | undefined;
    try {
      suggested = filenameHeader ? decodeURIComponent(filenameHeader) : undefined;
    } catch {
      suggested = undefined;
    }
    const run = await this.coordinator.ingestCapture(actorOf(session), parse(Uuid, caseId), {
      kind,
      filename: safePortalFilename(kind, suggested, 'capture'),
      bytes: body,
      idempotencyKey: idempotencyKeyOf(key),
      authorisationReference:
        authorisationHeader?.trim() || 'Browser extension capture by the signed-in preparer',
    });
    response.status(201);
    response.setHeader('Cache-Control', 'no-store');
    return run;
  }

  @Get('tax-cases/:caseId/portal-fetch-runs')
  @RequirePermission('document:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return { items: await this.service.list(actorOf(session), parse(Uuid, caseId)) };
  }

  @Get('portal-fetch-runs/:runId')
  @RequirePermission('document:read')
  async get(@CurrentSession() session: ServerSession, @Param('runId') runId: string) {
    return this.service.get(actorOf(session), parse(Uuid, runId));
  }

  @Post('portal-fetch-runs/:runId/launch')
  @RequirePermission('document:write')
  async launch(
    @CurrentSession() session: ServerSession,
    @Param('runId') runId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const run = await this.coordinator.launch(actorOf(session), parse(Uuid, runId));
    response.status(202);
    return run;
  }

  @Post('portal-fetch-runs/:runId/resume')
  @RequirePermission('document:write')
  async resume(
    @CurrentSession() session: ServerSession,
    @Param('runId') runId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const run = await this.coordinator.resume(actorOf(session), parse(Uuid, runId));
    response.status(202);
    return run;
  }

  @Post('portal-fetch-runs/:runId/cancel')
  @RequirePermission('document:write')
  async cancel(@CurrentSession() session: ServerSession, @Param('runId') runId: string) {
    return this.coordinator.cancel(actorOf(session), parse(Uuid, runId));
  }

  @Post('portal-fetch-artifacts/:artifactId/retry')
  @RequirePermission('document:write')
  async retry(
    @CurrentSession() session: ServerSession,
    @Param('artifactId') artifactId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const run = await this.coordinator.retry(actorOf(session), parse(Uuid, artifactId));
    response.status(202);
    return run;
  }

  @Get('portal-fetch-connector/status')
  @RequirePermission('document:read')
  connectorStatus() {
    return this.coordinator.status();
  }
}

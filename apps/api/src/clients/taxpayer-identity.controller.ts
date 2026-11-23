import { Body, Controller, Get, Headers, Param, Put, Res } from '@nestjs/common';
// Nest injects the service through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ServiceError, TaxpayerIdentityService, type TaxpayerIdentityView } from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

function requiredIfMatch(value: string | undefined): string {
  if (!value || value.trim().length === 0) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Use * for the first write, or the ETag returned by GET',
      },
    ]);
  }
  return value;
}

function toResponse(view: TaxpayerIdentityView): Record<string, unknown> {
  return { clientId: view.clientId, recorded: view.recorded, identity: view.identity };
}

/**
 * Identity values (date of birth, bank accounts) are sensitive, so both
 * directions need the write permission; read-only roles never receive them.
 * The response is never cached.
 */
@Controller('clients')
export class TaxpayerIdentityController {
  constructor(private readonly identities: TaxpayerIdentityService) {}

  @Get(':clientId/taxpayer-identity')
  @RequirePermission('client:write')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.identities.get(actorOf(session), parse(Uuid, clientId));
    response.setHeader('ETag', `"${view.etag}"`);
    response.setHeader('Cache-Control', 'no-store');
    return toResponse(view);
  }

  @Put(':clientId/taxpayer-identity')
  @RequirePermission('client:write')
  async put(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.identities.put(
      actorOf(session),
      parse(Uuid, clientId),
      body,
      requiredIfMatch(ifMatch),
    );
    response.setHeader('ETag', `"${view.etag}"`);
    response.setHeader('Cache-Control', 'no-store');
    return toResponse(view);
  }
}

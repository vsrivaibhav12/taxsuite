import { Body, Controller, Get, Headers, Param, Put, Res } from '@nestjs/common';
// Nest injects TaxpayerProfileService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  ServiceError,
  TaxpayerProfileService,
  type TaxpayerProfileView,
} from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();

const TaxpayerProfileReplaceSchema = z
  .object({
    taxpayerCategory: z.string().trim().max(60).nullable().optional(),
    residentialStatusDefault: z.string().trim().max(60).nullable().optional(),
    citizenshipCountry: z.string().trim().max(2).nullable().optional(),
    passportCountry: z.string().trim().max(2).nullable().optional(),
    representativeAssessee: z.boolean().optional(),
    profileJson: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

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

export function toResponse(view: TaxpayerProfileView): Record<string, unknown> {
  return {
    clientId: view.clientId,
    recorded: view.recorded,
    taxpayerCategory: view.taxpayerCategory,
    residentialStatusDefault: view.residentialStatusDefault,
    citizenshipCountry: view.citizenshipCountry,
    passportCountry: view.passportCountry,
    representativeAssessee: view.representativeAssessee,
    profileJson: view.profileJson,
    verifiedAt: view.verifiedAt,
    verifiedBy: view.verifiedBy,
    updatedAt: view.updatedAt,
  };
}

@Controller('clients')
export class TaxpayerProfileController {
  constructor(private readonly profiles: TaxpayerProfileService) {}

  @Get(':clientId/taxpayer-profile')
  @RequirePermission('client:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.profiles.get(actorOf(session), parse(Uuid, clientId));
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }

  @Put(':clientId/taxpayer-profile')
  @RequirePermission('client:write')
  async put(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.profiles.put(
      actorOf(session),
      parse(Uuid, clientId),
      parse(TaxpayerProfileReplaceSchema, body),
      requiredIfMatch(ifMatch),
    );
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }
}

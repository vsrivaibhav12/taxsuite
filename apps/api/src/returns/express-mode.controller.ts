import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
// Nest injects these through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { FirmExpressPolicyService, ServiceError } from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
// Nest injects the service through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ExpressModeService } from './express-mode.service.js';

const Uuid = z.string().uuid();

const PolicyPatch = z
  .object({
    expressModeEnabled: z.boolean().optional(),
    expressIncomeLimit: z
      .string()
      .regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/)
      .nullable()
      .optional(),
  })
  .strict();

const ExpressApproveBody = z
  .object({
    // Required here, unlike the normal approve route: Express never signs off an unseen payload.
    payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
    note: z.string().trim().min(5).max(2000).optional(),
  })
  .strict();

function versionOf(value: string | undefined): number {
  const match = value ? /^"?(\d+)"?$/.exec(value.trim()) : null;
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Send the ETag (version) returned with the policy',
      },
    ]);
  }
  return Number(match[1]);
}

@Controller('firm-settings/express-mode')
export class FirmExpressPolicyController {
  constructor(private readonly policies: FirmExpressPolicyService) {}

  /** Any signed-in member may read the policy so the filing panel can explain itself. */
  @Get()
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Res({ passthrough: true }) response: Response,
  ) {
    const policy = await this.policies.get(actorOf(session));
    response.setHeader('ETag', `"${policy.version}"`);
    response.setHeader('Cache-Control', 'no-store');
    return policy;
  }

  /** ADMIN and PARTNER only (admin:manage); the service re-checks the role. */
  @Patch()
  @RequirePermission('admin:manage')
  async update(
    @CurrentSession() session: ServerSession,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorOf(session);
    const policy = await this.policies.update(actor, parse(PolicyPatch, body), versionOf(ifMatch));
    response.setHeader('ETag', `"${policy.version}"`);
    response.setHeader('Cache-Control', 'no-store');
    return policy;
  }
}

@Controller('return-packages')
export class ReturnPackageExpressController {
  constructor(private readonly express: ExpressModeService) {}

  @Get(':packageId/express-eligibility')
  @RequirePermission('case:read')
  async eligibility(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.express.eligibility(
      { ...actorOf(session), mfaSatisfied: session.mfaSatisfied },
      parse(Uuid, packageId) as UUID,
    );
  }

  @Post(':packageId/express-approve')
  @HttpCode(200)
  @RequirePermission('package:approve')
  async approve(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.express.expressApprove(
      { ...actorOf(session), mfaSatisfied: session.mfaSatisfied },
      parse(Uuid, packageId) as UUID,
      parse(ExpressApproveBody, body),
    );
  }
}

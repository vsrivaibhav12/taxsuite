import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import type { UUID } from '@taxsuite/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
// Nest injects the service through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ReturnPackagesService } from './return-packages.service.js';

const Uuid = z.string().uuid();

const ReviewCreate = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    note: z.string().trim().min(5).max(2000),
    payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

@Controller('tax-cases')
export class ReturnPackagesController {
  constructor(private readonly packages: ReturnPackagesService) {}

  /** Freezes the current draft of a run as an immutable, encrypted review package. */
  @Post(':caseId/calculations/:runId/return-packages')
  @RequirePermission('calculation:run')
  async freeze(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.packages.freeze(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
    response.status(result.created ? 201 : 200);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/return-packages/${result.package.id}`);
    response.setHeader('Cache-Control', 'no-store');
    return result.package;
  }

  @Get(':caseId/return-packages')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return { items: await this.packages.list(actorOf(session), parse(Uuid, caseId) as UUID) };
  }

  @Get(':caseId/return-packages/:packageId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.packages.get(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, packageId) as UUID,
    );
  }

  /** A review acknowledgement of the exact payload hash. It is not a filing approval. */
  @Post(':caseId/return-packages/:packageId/reviews')
  @RequirePermission('package:approve')
  async review(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('packageId') packageId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.packages.review(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, packageId) as UUID,
      parse(ReviewCreate, body),
    );
    response.status(201);
    response.setHeader('Cache-Control', 'no-store');
    return result;
  }

  /** Always refused while any release gate is open; records nothing. */
  @Post(':caseId/return-packages/:packageId/approvals')
  @RequirePermission('package:approve')
  async approve(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('packageId') packageId: string,
  ) {
    return this.packages.requestFilingApproval(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, packageId) as UUID,
    );
  }
}

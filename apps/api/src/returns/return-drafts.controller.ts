import { Controller, Get, Param } from '@nestjs/common';
import type { UUID } from '@taxsuite/domain';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
// Nest injects the service through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ReturnDraftService } from './return-drafts.service.js';

const Uuid = z.string().uuid();

@Controller('tax-cases')
export class ReturnDraftsController {
  constructor(private readonly drafts: ReturnDraftService) {}

  /** Read-only: nothing is persisted and nothing can be exported from this response. */
  @Get(':caseId/calculations/:runId/return-draft')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.drafts.build(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
  }
}

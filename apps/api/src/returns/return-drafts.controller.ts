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

  /** Reviewer pack with the regime comparison. Read-only; nothing is persisted or exportable. */
  @Get(':caseId/calculations/:runId/filing-pack')
  @RequirePermission('case:read')
  async filingPack(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.drafts.filingPack(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
  }

  /** Planning aid: the s.207-211 instalment schedule for the run's tax, with a s.234C estimate. */
  @Get(':caseId/calculations/:runId/advance-tax-projection')
  @RequirePermission('case:read')
  async advanceTaxProjection(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.drafts.advanceTaxProjection(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
  }
  /** Form 3CD particulars drafted for a chartered accountant. Read-only; not an audit report. */
  @Get(':caseId/calculations/:runId/form-3cd')
  @RequirePermission('case:read')
  async form3cd(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.drafts.form3cd(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
  }
}

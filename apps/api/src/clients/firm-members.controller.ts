import { Controller, Get } from '@nestjs/common';
// Nest injects FirmMemberService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { FirmMemberService } from '@taxsuite/application';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';

/**
 * Read-only directory used by the new-case wizard to offer permitted preparer
 * and reviewer assignments. It exposes names and firm roles only; assignments
 * are still validated by the tax-case service on create.
 */
@Controller('firm-members')
export class FirmMembersController {
  constructor(private readonly members: FirmMemberService) {}

  @Get()
  @RequirePermission('client:read')
  async list(@CurrentSession() session: ServerSession) {
    return this.members.list(actorOf(session));
  }
}

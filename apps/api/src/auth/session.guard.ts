import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
// Nest injects Reflector through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Reflector } from '@nestjs/core';
import { requiresMfa } from '@taxsuite/security';
import type { Request } from 'express';
import { ALLOW_PENDING_MFA_KEY, IS_PUBLIC_KEY } from './decorators.js';
import { attachSession, type SessionResolver } from './session.js';

export const SESSION_RESOLVER = 'SESSION_RESOLVER';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(SESSION_RESOLVER) private readonly resolver: SessionResolver,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const session = await this.resolver.resolve(request);
    if (!session) {
      throw new UnauthorizedException('Authentication is required');
    }
    if (Number.isNaN(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= Date.now()) {
      throw new UnauthorizedException('The session has expired');
    }
    if (requiresMfa(session.roles) && !session.mfaSatisfied) {
      const allowPendingMfa = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_MFA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!allowPendingMfa) {
        throw new ForbiddenException(
          'Multi-factor authentication is required for administrator, reviewer and partner roles',
        );
      }
    }
    attachSession(request, session);
    return true;
  }
}

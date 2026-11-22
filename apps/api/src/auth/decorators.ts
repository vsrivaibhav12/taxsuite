import type { Permission, RoleCode } from '@taxsuite/security';
import { BadRequestException, createParamDecorator, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { readSession, type ServerSession } from './session.js';

export const IS_PUBLIC_KEY = 'taxsuite:isPublic';
export const PERMISSIONS_KEY = 'taxsuite:permissions';
export const ALLOW_PENDING_MFA_KEY = 'taxsuite:allowPendingMfa';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Lets an identity-only endpoint describe a session whose roles still need
 * MFA. The session guard still refuses every other route, so this never
 * substitutes for satisfying the MFA requirement.
 */
export const AllowPendingMfa = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_PENDING_MFA_KEY, true);

export const RequirePermission = (...permissions: Permission[]): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ServerSession => {
    const request = context.switchToHttp().getRequest<Request>();
    const session = readSession(request);
    if (!session) throw new BadRequestException('No server session is attached to this request');
    return session;
  },
);

export function actorOf(session: ServerSession): {
  firmId: string;
  userId: string;
  roles: readonly RoleCode[];
} {
  return { firmId: session.firmId, userId: session.userId, roles: session.roles };
}

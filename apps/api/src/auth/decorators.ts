import type { Permission, RoleCode } from '@taxsuite/security';
import { BadRequestException, createParamDecorator, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { readSession, type ServerSession } from './session.js';

export const IS_PUBLIC_KEY = 'taxsuite:isPublic';
export const PERMISSIONS_KEY = 'taxsuite:permissions';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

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

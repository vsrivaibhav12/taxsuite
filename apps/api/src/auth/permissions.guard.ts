import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
// Nest injects Reflector through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Reflector } from '@nestjs/core';
import { can, type Permission } from '@taxsuite/security';
import type { Request } from 'express';
import { PERMISSIONS_KEY } from './decorators.js';
import { readSession } from './session.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const session = readSession(request);
    if (!session) throw new UnauthorizedException('Authentication is required');

    for (const permission of required) {
      if (!can({ userId: session.userId, firmId: session.firmId, roles: session.roles }, permission)) {
        throw new ForbiddenException(
          `Role(s) ${session.roles.join(', ') || '(none)'} cannot perform ${permission}`,
        );
      }
    }
    return true;
  }
}

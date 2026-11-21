import { ForbiddenException } from '@nestjs/common';
import type { SessionService } from '@taxsuite/application';
import {
  ROLE_PERMISSIONS,
  constantTimeEqualHex,
  hashToken,
  type RoleCode,
} from '@taxsuite/security';
import type { Request } from 'express';
import { parseCookies } from './cookies.js';
import type { ServerSession, SessionResolver } from './session.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const REQUEST_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']);

export interface CookieSessionOptions {
  sessionCookieName: string;
  csrfHeaderName: string;
  allowBearerToken: boolean;
}

/**
 * Resolves the opaque session cookie (or bearer token) to a server session.
 * Firm, user and roles come from the database session and current membership,
 * never from browser-supplied fields. Unsafe methods require the CSRF header
 * whose hash is bound to the session.
 */
export class CookieSessionResolver implements SessionResolver {
  constructor(
    private readonly sessions: SessionService,
    private readonly options: CookieSessionOptions,
  ) {}

  async resolve(request: Request): Promise<ServerSession | null> {
    if (!REQUEST_METHODS.has(request.method)) return null;
    const cookies = parseCookies(request.headers.cookie);
    let token = cookies[this.options.sessionCookieName];
    if (!token && this.options.allowBearerToken) {
      const authorization = request.header('authorization');
      if (authorization?.startsWith('Bearer ')) token = authorization.slice(7).trim();
    }
    if (!token) return null;

    const result = await this.sessions.resolve(token);
    if (result.status !== 'active') return null;

    if (!SAFE_METHODS.has(request.method)) {
      const provided = request.header(this.options.csrfHeaderName);
      if (!provided || !constantTimeEqualHex(hashToken(provided), result.session.csrfHash)) {
        throw new ForbiddenException('CSRF token is missing or invalid');
      }
    }

    const roleCode = result.membership.roleCode;
    if (!(roleCode in ROLE_PERMISSIONS)) {
      throw new ForbiddenException(`Unknown role code ${roleCode}`);
    }

    return {
      sessionId: result.session.id,
      userId: result.session.userId,
      firmId: result.session.firmId,
      roles: [roleCode as RoleCode],
      mfaSatisfied: result.session.mfaSatisfied,
      expiresAt: result.session.expiresAt,
    };
  }
}

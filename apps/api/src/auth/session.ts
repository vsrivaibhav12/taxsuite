import type { UUID } from '@taxsuite/domain';
import type { RoleCode } from '@taxsuite/security';
import type { Request } from 'express';

/**
 * Session state as resolved on the server. The browser never supplies firm,
 * user or role fields: only an opaque session reference may identify it.
 */
export interface ServerSession {
  sessionId: string;
  userId: UUID;
  firmId: UUID;
  roles: readonly RoleCode[];
  displayName?: string;
  mfaSatisfied: boolean;
  /** ISO-8601 instant after which the session must be rejected. */
  expiresAt: string;
}

export interface SessionResolver {
  resolve(request: Request): Promise<ServerSession | null>;
}

export class UnconfiguredSessionResolver implements SessionResolver {
  async resolve(_request: Request): Promise<ServerSession | null> {
    return null;
  }
}

const sessions = new WeakMap<Request, ServerSession>();

export function attachSession(request: Request, session: ServerSession): void {
  sessions.set(request, Object.freeze(session));
}

export function readSession(request: Request): ServerSession | undefined {
  return sessions.get(request);
}

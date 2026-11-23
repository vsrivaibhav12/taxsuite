import { ForbiddenException } from '@nestjs/common';
import type { SessionRecord, SessionService } from '@taxsuite/application';
import { hashToken } from '@taxsuite/security';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { CookieSessionResolver } from '../src/auth/cookie-session.resolver.js';

const CSRF_TOKEN = 'csrf-token-value';
const SESSION_RECORD: SessionRecord = {
  id: 'session-1',
  userId: '11111111-1111-4111-8111-111111111111',
  firmId: '22222222-2222-4222-8222-222222222222',
  csrfHash: hashToken(CSRF_TOKEN),
  idpSubject: 'subject-1',
  idpRealm: 'realm',
  mfaSatisfied: true,
  createdAt: '2026-11-15T10:00:00.000Z',
  lastSeenAt: '2026-11-15T10:00:00.000Z',
  expiresAt: '2026-11-15T18:00:00.000Z',
  revokedAt: null,
};

function request(input: {
  method?: string;
  cookie?: string;
  csrf?: string;
  bearer?: string;
}): Request {
  const headers: Record<string, string> = {};
  if (input.cookie) headers.cookie = input.cookie;
  if (input.csrf) headers['x-csrf-token'] = input.csrf;
  if (input.bearer) headers.authorization = `Bearer ${input.bearer}`;
  return {
    method: input.method ?? 'GET',
    headers,
    header(name: string) {
      return headers[name.toLowerCase()];
    },
  } as unknown as Request;
}

function harness(
  resolution: unknown = {
    status: 'active',
    session: SESSION_RECORD,
    membership: { firmId: SESSION_RECORD.firmId, roleCode: 'TAX_PREPARER' },
  },
) {
  const sessions = { resolve: vi.fn(async () => resolution) } as unknown as SessionService;
  const resolver = new CookieSessionResolver(sessions, {
    sessionCookieName: 'taxsuite_session',
    csrfHeaderName: 'x-csrf-token',
    allowBearerToken: true,
  });
  return { sessions, resolver };
}

describe('CookieSessionResolver', () => {
  it('resolves a read-only request from the session cookie', async () => {
    const { resolver } = harness();
    const session = await resolver.resolve(request({ cookie: 'taxsuite_session=opaque-token' }));
    expect(session).toEqual({
      sessionId: 'session-1',
      userId: SESSION_RECORD.userId,
      firmId: SESSION_RECORD.firmId,
      roles: ['TAX_PREPARER'],
      mfaSatisfied: true,
      expiresAt: SESSION_RECORD.expiresAt,
    });
  });

  it('returns null without a token or for an inactive session', async () => {
    const { resolver } = harness();
    expect(await resolver.resolve(request({}))).toBeNull();

    const inactive = harness({ status: 'expired' });
    expect(
      await inactive.resolver.resolve(request({ cookie: 'taxsuite_session=opaque-token' })),
    ).toBeNull();
  });

  it('requires the CSRF header on unsafe methods', async () => {
    const { resolver } = harness();
    const base = { method: 'POST', cookie: 'taxsuite_session=opaque-token' };

    await expect(resolver.resolve(request(base))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(resolver.resolve(request({ ...base, csrf: 'wrong' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(resolver.resolve(request({ ...base, csrf: CSRF_TOKEN }))).resolves.toMatchObject({
      userId: SESSION_RECORD.userId,
    });
  });

  it('accepts a bearer token when enabled', async () => {
    const { resolver } = harness();
    const session = await resolver.resolve(request({ bearer: 'opaque-token' }));
    expect(session?.sessionId).toBe('session-1');
  });

  it('rejects a membership carrying an unknown role code', async () => {
    const { resolver } = harness({
      status: 'active',
      session: SESSION_RECORD,
      membership: { firmId: SESSION_RECORD.firmId, roleCode: 'SUPERUSER' },
    });
    await expect(
      resolver.resolve(request({ cookie: 'taxsuite_session=opaque-token' })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ServiceError } from './errors';
import {
  SessionService,
  type IdentityRepository,
  type MembershipRecord,
  type NewSessionRecord,
  type OidcIdentityBinding,
  type SessionRecord,
  type SessionRepository,
} from './sessions';

const USER = randomUUID();
const FIRM = randomUUID();
const OTHER_FIRM = randomUUID();

interface Clock {
  now: Date;
}

class MemorySessionRepository implements SessionRepository {
  private readonly byTokenHash = new Map<string, SessionRecord>();

  constructor(private readonly clock: Clock) {}

  async create(input: NewSessionRecord): Promise<SessionRecord> {
    const at = this.clock.now.toISOString();
    const record: SessionRecord = {
      id: randomUUID(),
      userId: input.userId,
      firmId: input.firmId,
      csrfHash: input.csrfHash,
      idpSubject: input.idpSubject,
      idpRealm: input.idpRealm,
      mfaSatisfied: input.mfaSatisfied,
      createdAt: at,
      lastSeenAt: at,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.byTokenHash.set(input.tokenHash, record);
    return { ...record };
  }

  async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const record = this.byTokenHash.get(tokenHash);
    return record ? { ...record } : null;
  }

  async touch(sessionId: string, _firmId: string, at: string): Promise<void> {
    for (const record of this.byTokenHash.values()) {
      if (record.id === sessionId) record.lastSeenAt = at;
    }
  }

  async revoke(sessionId: string, _firmId: string, at: string): Promise<void> {
    for (const record of this.byTokenHash.values()) {
      if (record.id === sessionId) record.revokedAt = at;
    }
  }
}

class MemoryIdentityRepository implements IdentityRepository {
  binding: OidcIdentityBinding | null = {
    identity: { userId: USER, displayName: 'Preparer', isActive: true },
    memberships: [{ firmId: FIRM, roleCode: 'TAX_PREPARER' }],
  };
  loggedIn: string[] = [];

  async findByOidcIdentity(realm: string, subject: string): Promise<OidcIdentityBinding | null> {
    if (realm !== 'test-realm' || subject !== 'subject-1') return null;
    return this.binding;
  }

  async findActiveMembership(firmId: string, userId: string): Promise<MembershipRecord | null> {
    if (userId !== USER) return null;
    return this.binding?.memberships.find((membership) => membership.firmId === firmId) ?? null;
  }

  async recordLogin(userId: string): Promise<void> {
    this.loggedIn.push(userId);
  }
}

function harness(start = '2026-11-15T10:00:00.000Z') {
  const clock: Clock = { now: new Date(start) };
  const sessions = new MemorySessionRepository(clock);
  const identities = new MemoryIdentityRepository();
  const service = new SessionService(sessions, identities, {
    ttlMinutes: 480,
    idleMinutes: 30,
    now: () => clock.now,
  });
  return { clock, sessions, identities, service };
}

async function establish(service: SessionService, mfaSatisfied = false) {
  return service.establish({ realm: 'test-realm', subject: 'subject-1', mfaSatisfied });
}

describe('SessionService', () => {
  it('stores only hashed tokens and resolves an active session', async () => {
    const { service } = harness();
    const established = await establish(service, true);

    expect(established.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(established.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(established.session.firmId).toBe(FIRM);
    expect(established.session.mfaSatisfied).toBe(true);

    const resolved = await service.resolve(established.token);
    expect(resolved.status).toBe('active');
    if (resolved.status === 'active') {
      expect(resolved.session.csrfHash).toMatch(/^[0-9a-f]{64}$/);
      expect(resolved.session.csrfHash).not.toBe(established.csrfToken);
      expect(resolved.membership.roleCode).toBe('TAX_PREPARER');
    }
  });

  it('rejects unprovisioned, inactive and unaffiliated identities', async () => {
    const { service, identities } = harness();
    await expect(
      service.establish({ realm: 'test-realm', subject: 'unknown', mfaSatisfied: true }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    if (identities.binding) identities.binding.identity.isActive = false;
    await expect(establish(service)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    if (identities.binding) {
      identities.binding.identity.isActive = true;
      identities.binding.memberships = [];
    }
    await expect(establish(service)).rejects.toBeInstanceOf(ServiceError);
  });

  it('requires firm selection when the identity belongs to several firms', async () => {
    const { service, identities } = harness();
    identities.binding?.memberships.push({ firmId: OTHER_FIRM, roleCode: 'REVIEWER' });
    await expect(establish(service)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects revoked, expired and idle sessions', async () => {
    const { service, clock } = harness();
    const first = await establish(service);

    expect(await service.revoke(first.token)).toBe(true);
    expect((await service.resolve(first.token)).status).toBe('revoked');

    const second = await establish(service);
    clock.now = new Date(clock.now.getTime() + 481 * 60_000);
    expect((await service.resolve(second.token)).status).toBe('expired');

    const third = await establish(service);
    clock.now = new Date(clock.now.getTime() + 31 * 60_000);
    expect((await service.resolve(third.token)).status).toBe('idle_timeout');
    const replayed = await service.resolve(third.token);
    expect(replayed.status).toBe('revoked');
  });

  it('rejects a session whose membership was removed', async () => {
    const { service, identities } = harness();
    const established = await establish(service);
    if (identities.binding) identities.binding.memberships = [];
    expect((await service.resolve(established.token)).status).toBe('membership_inactive');
  });

  it('refreshes last-seen at most once per minute', async () => {
    const { service, clock } = harness();
    const established = await establish(service);

    clock.now = new Date(clock.now.getTime() + 30_000);
    const early = await service.resolve(established.token);
    expect(early.status).toBe('active');
    if (early.status === 'active') {
      expect(early.session.lastSeenAt).toBe('2026-11-15T10:00:00.000Z');
    }

    clock.now = new Date(clock.now.getTime() + 40_000);
    const later = await service.resolve(established.token);
    expect(later.status).toBe('active');
    if (later.status === 'active') {
      expect(later.session.lastSeenAt).toBe('2026-11-15T10:01:10.000Z');
    }
  });
});

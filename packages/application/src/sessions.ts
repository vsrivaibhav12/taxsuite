import type { UUID } from '@taxsuite/domain';
import { createOpaqueToken, hashToken } from '@taxsuite/security';
import { ServiceError } from './errors';

export interface SessionRecord {
  id: UUID;
  userId: UUID;
  firmId: UUID;
  csrfHash: string;
  idpSubject: string;
  idpRealm: string;
  mfaSatisfied: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface NewSessionRecord {
  userId: UUID;
  firmId: UUID;
  tokenHash: string;
  csrfHash: string;
  idpSubject: string;
  idpRealm: string;
  mfaSatisfied: boolean;
  expiresAt: string;
}

export interface SessionRepository {
  create(input: NewSessionRecord): Promise<SessionRecord>;
  /** Pre-tenant lookup by hashed token; returns no raw token. */
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  touch(sessionId: UUID, firmId: UUID, at: string): Promise<void>;
  revoke(sessionId: UUID, firmId: UUID, at: string): Promise<void>;
}

export interface IdentityRecord {
  userId: UUID;
  displayName: string;
  isActive: boolean;
}

export interface MembershipRecord {
  firmId: UUID;
  roleCode: string;
}

export interface OidcIdentityBinding {
  identity: IdentityRecord;
  memberships: MembershipRecord[];
}

export interface IdentityRepository {
  findByOidcIdentity(realm: string, subject: string): Promise<OidcIdentityBinding | null>;
  findActiveMembership(firmId: UUID, userId: UUID): Promise<MembershipRecord | null>;
  recordLogin(userId: UUID, at: string): Promise<void>;
}

export type SessionResolution =
  | { status: 'active'; session: SessionRecord; membership: MembershipRecord }
  | { status: 'invalid' | 'expired' | 'revoked' | 'idle_timeout' | 'membership_inactive' };

export interface EstablishedSession {
  session: SessionRecord;
  /** Raw opaque token; returned exactly once, never stored. */
  token: string;
  csrfToken: string;
}

export interface SessionPolicy {
  ttlMinutes: number;
  idleMinutes: number;
  now?: () => Date;
}

const TOUCH_INTERVAL_MS = 60_000;

export class SessionService {
  private readonly now: () => Date;

  constructor(
    private readonly sessions: SessionRepository,
    private readonly identities: IdentityRepository,
    private readonly policy: SessionPolicy,
  ) {
    this.now = policy.now ?? (() => new Date());
  }

  get ttlSeconds(): number {
    return this.policy.ttlMinutes * 60;
  }

  /**
   * Resolves the OIDC subject to a provisioned user and exactly one active firm
   * membership. Unknown or inactive identities are never auto-provisioned.
   */
  async establish(input: {
    realm: string;
    subject: string;
    mfaSatisfied: boolean;
  }): Promise<EstablishedSession> {
    const binding = await this.identities.findByOidcIdentity(input.realm, input.subject);
    if (!binding || !binding.identity.isActive) {
      throw new ServiceError('FORBIDDEN', 'This identity is not provisioned in the firm directory');
    }
    if (binding.memberships.length === 0) {
      throw new ServiceError('FORBIDDEN', 'This identity has no active firm membership');
    }
    if (binding.memberships.length > 1) {
      throw new ServiceError(
        'CONFLICT',
        'Firm selection is required: the identity belongs to more than one firm',
      );
    }
    const membership = binding.memberships[0];
    if (!membership) throw new ServiceError('FORBIDDEN', 'No active firm membership');

    const now = this.now();
    const token = createOpaqueToken(32);
    const csrfToken = createOpaqueToken(32);
    const session = await this.sessions.create({
      userId: binding.identity.userId,
      firmId: membership.firmId,
      tokenHash: hashToken(token),
      csrfHash: hashToken(csrfToken),
      idpSubject: input.subject,
      idpRealm: input.realm,
      mfaSatisfied: input.mfaSatisfied,
      expiresAt: new Date(now.getTime() + this.policy.ttlMinutes * 60_000).toISOString(),
    });
    await this.identities.recordLogin(binding.identity.userId, now.toISOString());
    return { session, token, csrfToken };
  }

  async resolve(token: string): Promise<SessionResolution> {
    if (!token) return { status: 'invalid' };
    const record = await this.sessions.findByTokenHash(hashToken(token));
    if (!record) return { status: 'invalid' };
    if (record.revokedAt !== null) return { status: 'revoked' };

    const now = this.now();
    if (Date.parse(record.expiresAt) <= now.getTime()) return { status: 'expired' };
    if (now.getTime() - Date.parse(record.lastSeenAt) > this.policy.idleMinutes * 60_000) {
      await this.sessions.revoke(record.id, record.firmId, now.toISOString());
      return { status: 'idle_timeout' };
    }

    const membership = await this.identities.findActiveMembership(record.firmId, record.userId);
    if (!membership) return { status: 'membership_inactive' };

    if (now.getTime() - Date.parse(record.lastSeenAt) > TOUCH_INTERVAL_MS) {
      const at = now.toISOString();
      await this.sessions.touch(record.id, record.firmId, at);
      record.lastSeenAt = at;
    }
    return { status: 'active', session: record, membership };
  }

  async revoke(token: string): Promise<boolean> {
    if (!token) return false;
    const record = await this.sessions.findByTokenHash(hashToken(token));
    if (!record || record.revokedAt !== null) return false;
    await this.sessions.revoke(record.id, record.firmId, this.now().toISOString());
    return true;
  }
}

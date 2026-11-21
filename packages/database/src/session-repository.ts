import type {
  NewSessionRecord,
  SessionRecord,
  SessionRepository,
} from '@taxsuite/application';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface SessionRow {
  id: string;
  user_id: string;
  firm_id: string;
  csrf_hash: string;
  idp_subject: string;
  idp_realm: string;
  mfa_satisfied: boolean;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

const SESSION_COLUMNS = `
  id, user_id, firm_id, csrf_hash, idp_subject, idp_realm, mfa_satisfied,
  created_at, last_seen_at, expires_at, revoked_at
`;

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    firmId: row.firm_id,
    csrfHash: row.csrf_hash,
    idpSubject: row.idp_subject,
    idpRealm: row.idp_realm,
    mfaSatisfied: row.mfa_satisfied,
    createdAt: row.created_at.toISOString(),
    lastSeenAt: row.last_seen_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    revokedAt: row.revoked_at ? row.revoked_at.toISOString() : null,
  };
}

export class PgSessionRepository implements SessionRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: NewSessionRecord): Promise<SessionRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<SessionRow>(
        `INSERT INTO user_sessions (
           user_id, firm_id, token_hash, csrf_hash, idp_subject, idp_realm, mfa_satisfied, expires_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING ${SESSION_COLUMNS}`,
        [
          input.userId,
          input.firmId,
          input.tokenHash,
          input.csrfHash,
          input.idpSubject,
          input.idpRealm,
          input.mfaSatisfied,
          input.expiresAt,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Session insert returned no row');
      return mapSession(row);
    });
  }

  async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const { rows } = await this.pool.query<SessionRow>(
      `SELECT ${SESSION_COLUMNS} FROM app_session_by_token_hash($1)`,
      [tokenHash],
    );
    const row = rows[0];
    return row ? mapSession(row) : null;
  }

  async touch(sessionId: string, firmId: string, at: string): Promise<void> {
    await withTenant(this.pool, firmId, async (client) => {
      await client.query(`UPDATE user_sessions SET last_seen_at = $3 WHERE id = $1 AND firm_id = $2`, [
        sessionId,
        firmId,
        at,
      ]);
    });
  }

  async revoke(sessionId: string, firmId: string, at: string): Promise<void> {
    await withTenant(this.pool, firmId, async (client) => {
      await client.query(
        `UPDATE user_sessions SET revoked_at = $3 WHERE id = $1 AND firm_id = $2 AND revoked_at IS NULL`,
        [sessionId, firmId, at],
      );
    });
  }
}

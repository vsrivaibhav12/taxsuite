import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

export interface LoginAttempt {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  expiresAt: number;
}

export interface LoginAttemptStore {
  put(attempt: Omit<LoginAttempt, 'expiresAt'>): Promise<LoginAttempt>;
  consume(state: string): Promise<LoginAttempt | null>;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;

function stateHash(state: string): string {
  return createHash('sha256').update(state, 'utf8').digest('hex');
}

/**
 * Short-lived, single-use login attempts persisted in PostgreSQL. The browser
 * only receives the opaque state in an HttpOnly cookie; the PKCE verifier and
 * nonce stay server-side, and only a SHA-256 of the state is stored.
 *
 * Consumption is one atomic DELETE ... RETURNING, so two API instances sharing
 * the database cannot both complete the same login attempt.
 */
export class PgLoginAttemptStore implements LoginAttemptStore {
  constructor(
    private readonly pool: Pool,
    private readonly ttlMs = DEFAULT_TTL_MS,
  ) {}

  async put(attempt: Omit<LoginAttempt, 'expiresAt'>): Promise<LoginAttempt> {
    const expiresAt = Date.now() + this.ttlMs;
    await this.pool.query(`DELETE FROM login_attempts WHERE expires_at <= now()`);
    await this.pool.query(
      `INSERT INTO login_attempts (state_hash, nonce, code_verifier, return_to, expires_at)
       VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0))`,
      [stateHash(attempt.state), attempt.nonce, attempt.codeVerifier, attempt.returnTo, expiresAt],
    );
    return { ...attempt, expiresAt };
  }

  async consume(state: string): Promise<LoginAttempt | null> {
    const { rows } = await this.pool.query<{
      nonce: string;
      code_verifier: string;
      return_to: string;
      expires_at: Date;
    }>(
      `DELETE FROM login_attempts
        WHERE state_hash = $1 AND expires_at > now()
        RETURNING nonce, code_verifier, return_to, expires_at`,
      [stateHash(state)],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      state,
      nonce: row.nonce,
      codeVerifier: row.code_verifier,
      returnTo: row.return_to,
      expiresAt: row.expires_at.getTime(),
    };
  }
}

import type {
  IdentityRecord,
  IdentityRepository,
  MembershipRecord,
  OidcIdentityBinding,
} from '@taxsuite/application';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface UserRow {
  id: string;
  full_name: string;
  is_active: boolean;
}

interface MembershipRow {
  firm_id: string;
  role_code: string;
}

export class PgIdentityRepository implements IdentityRepository {
  constructor(private readonly pool: Pool) {}

  async findByOidcIdentity(realm: string, subject: string): Promise<OidcIdentityBinding | null> {
    const { rows } = await this.pool.query<UserRow>(
      `SELECT id, full_name, is_active FROM app_users WHERE oidc_realm = $1 AND oidc_subject = $2`,
      [realm, subject],
    );
    const user = rows[0];
    if (!user) return null;

    const memberships = await this.pool.query<MembershipRow>(
      `SELECT firm_id, role_code FROM app_user_active_memberships($1)`,
      [user.id],
    );
    const identity: IdentityRecord = {
      userId: user.id,
      displayName: user.full_name,
      isActive: user.is_active,
    };
    return {
      identity,
      memberships: memberships.rows.map((row) => ({ firmId: row.firm_id, roleCode: row.role_code })),
    };
  }

  async findActiveMembership(firmId: string, userId: string): Promise<MembershipRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ role_code: string }>(
        `SELECT role_code FROM firm_memberships
          WHERE firm_id = $1 AND user_id = $2 AND is_active
          LIMIT 1`,
        [firmId, userId],
      );
      const row = rows[0];
      return row ? { firmId, roleCode: row.role_code } : null;
    });
  }

  async recordLogin(userId: string, at: string): Promise<void> {
    await this.pool.query(`UPDATE app_users SET last_login_at = $2 WHERE id = $1`, [userId, at]);
  }
}

import type { FirmMemberRecord, FirmMemberRepository, FirmMemberRole } from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface FirmMemberRow {
  user_id: string;
  full_name: string;
  role_code: FirmMemberRole;
}

export class PgFirmMemberRepository implements FirmMemberRepository {
  constructor(private readonly pool: Pool) {}

  async list(firmId: UUID): Promise<FirmMemberRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<FirmMemberRow>(
        `SELECT u.id AS user_id, u.full_name, m.role_code
           FROM firm_memberships m
           JOIN app_users u ON u.id = m.user_id
          WHERE m.firm_id = $1
            AND m.is_active
            AND u.is_active
          ORDER BY lower(u.full_name), u.id`,
        [firmId],
      );
      return rows.map((row) => ({
        userId: row.user_id,
        displayName: row.full_name,
        role: row.role_code,
      }));
    });
  }
}

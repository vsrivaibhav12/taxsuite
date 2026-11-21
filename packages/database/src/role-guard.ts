import type { Pool } from 'pg';

export interface RuntimeRoleReport {
  role: string;
  isSuperuser: boolean;
  bypassRls: boolean;
  ownedApplicationTables: number;
}

/**
 * Reads the effective role's PostgreSQL attributes. Runtime services must never
 * connect as a superuser, a BYPASSRLS role or the owner of application tables,
 * because any of those bypass row-level security.
 */
export async function inspectRuntimeRole(pool: Pool): Promise<RuntimeRoleReport> {
  const { rows } = await pool.query<{
    role: string;
    is_superuser: boolean;
    bypass_rls: boolean;
    owned_tables: string;
  }>(
    `SELECT current_user AS role,
            r.rolsuper AS is_superuser,
            r.rolbypassrls AS bypass_rls,
            (SELECT count(*)
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public'
                AND c.relkind IN ('r', 'p')
                AND c.relowner = r.oid) AS owned_tables
       FROM pg_roles r
      WHERE r.rolname = current_user`,
  );
  const row = rows[0];
  if (!row) throw new Error('Could not resolve the connected PostgreSQL role');
  return {
    role: row.role,
    isSuperuser: row.is_superuser,
    bypassRls: row.bypass_rls,
    ownedApplicationTables: Number(row.owned_tables),
  };
}

/** Throws when a runtime connection could bypass tenant isolation. */
export async function assertRestrictedDatabaseRole(
  pool: Pool,
  label: string,
): Promise<RuntimeRoleReport> {
  const report = await inspectRuntimeRole(pool);
  if (report.isSuperuser) {
    throw new Error(
      `${label} refuses to start as superuser "${report.role}": superusers bypass row-level security`,
    );
  }
  if (report.bypassRls) {
    throw new Error(
      `${label} refuses to start as "${report.role}" because it has BYPASSRLS`,
    );
  }
  if (report.ownedApplicationTables > 0) {
    throw new Error(
      `${label} refuses to start as "${report.role}" because it owns ` +
        `${report.ownedApplicationTables} application table(s); table owners bypass FORCE RLS`,
    );
  }
  return report;
}

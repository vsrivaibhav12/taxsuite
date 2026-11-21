import type { Pool, PoolClient } from 'pg';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Sets the tenant for the current transaction. The setting is transaction-local:
 * it is discarded on COMMIT or ROLLBACK and cannot leak to a pooled connection.
 */
export async function setTenant(client: PoolClient, firmId: string): Promise<void> {
  if (!UUID_PATTERN.test(firmId)) {
    throw new Error('firmId must be a UUID');
  }
  await client.query("SELECT set_config('app.current_firm_id', $1, true)", [firmId]);
}

/**
 * Runs work inside a transaction scoped to one firm. RLS policies on firm-owned
 * tables reject reads and writes outside that firm.
 */
export async function withTenant<T>(
  pool: Pool,
  firmId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await setTenant(client, firmId);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

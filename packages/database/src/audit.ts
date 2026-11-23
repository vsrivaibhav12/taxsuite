import type { UUID } from '@taxsuite/domain';
import type { AuditEventInput, AuditLog } from '@taxsuite/application';
import type { Pool, PoolClient } from 'pg';
import { withTenant } from './tenant';

/**
 * Appends one audit event inside the caller's transaction. `audit_events` is
 * append-only for the application roles. Callers must never put a secret or a
 * plaintext identifier in `before` or `after`: record hashes, versions, key ids
 * and field names only.
 */
export async function insertAuditEvent(
  client: PoolClient,
  input: AuditEventInput & { firmId: UUID },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (
       firm_id, actor_user_id, tax_case_id, entity_type, entity_id,
       action_code, before_json, after_json, reason, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10)`,
    [
      input.firmId,
      input.actorId,
      input.caseId ?? null,
      input.entityType,
      input.entityId ?? null,
      input.actionCode,
      input.before === undefined ? null : JSON.stringify(input.before),
      input.after === undefined ? null : JSON.stringify(input.after),
      input.reason ?? null,
      input.correlationId ?? null,
    ],
  );
}

/** Stand-alone audit writer for events that have no database change of their own, such as a decrypt. */
export class PgAuditLog implements AuditLog {
  constructor(private readonly pool: Pool) {}

  async record(input: AuditEventInput & { firmId: UUID }): Promise<void> {
    await withTenant(this.pool, input.firmId, (client) => insertAuditEvent(client, input));
  }
}

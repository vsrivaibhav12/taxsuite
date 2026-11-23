import type { UUID } from '@taxsuite/domain';
import {
  AUDIT_ACTIONS,
  ServiceError,
  type TaxpayerIdentityRecord,
  type TaxpayerIdentityRepository,
} from '@taxsuite/application';
import type { Pool } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

interface IdentityRow {
  client_id: string;
  identity_ciphertext: string;
  key_id: string;
  updated_at_token: string;
}

const COLUMNS = `i.client_id, i.identity_ciphertext, i.key_id, i.updated_at::text AS updated_at_token`;

function map(row: IdentityRow): TaxpayerIdentityRecord {
  return {
    clientId: row.client_id,
    ciphertext: row.identity_ciphertext,
    keyId: row.key_id,
    updatedAtToken: row.updated_at_token,
  };
}

export class PgTaxpayerIdentityRepository implements TaxpayerIdentityRepository {
  constructor(private readonly pool: Pool) {}

  async find(firmId: UUID, clientId: UUID): Promise<TaxpayerIdentityRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<IdentityRow>(
        `SELECT ${COLUMNS}
           FROM taxpayer_identities i
           JOIN clients c ON c.id = i.client_id
          WHERE c.firm_id = $1 AND i.client_id = $2`,
        [firmId, clientId],
      );
      const row = rows[0];
      return row ? map(row) : null;
    });
  }

  async insert(input: {
    firmId: UUID;
    clientId: UUID;
    ciphertext: string;
    keyId: string;
    updatedBy: UUID;
  }): Promise<TaxpayerIdentityRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<IdentityRow>(
        `INSERT INTO taxpayer_identities (client_id, identity_ciphertext, key_id, updated_by)
         SELECT c.id, $3, $4, $5
           FROM clients c
          WHERE c.id = $2 AND c.firm_id = $1
         ON CONFLICT (client_id) DO NOTHING
         RETURNING client_id, identity_ciphertext, key_id, updated_at::text AS updated_at_token`,
        [input.firmId, input.clientId, input.ciphertext, input.keyId, input.updatedBy],
      );
      const row = rows[0];
      if (row) {
        await insertAuditEvent(client, {
          firmId: input.firmId,
          actorId: input.updatedBy,
          entityType: 'taxpayer_identity',
          entityId: input.clientId,
          actionCode: AUDIT_ACTIONS.IDENTITY_RECORDED,
          after: { keyId: input.keyId },
        });
        return map(row);
      }
      throw new ServiceError('CONFLICT', 'An identity is already recorded for this client');
    });
  }

  async update(input: {
    firmId: UUID;
    clientId: UUID;
    ciphertext: string;
    keyId: string;
    updatedBy: UUID;
    expectedUpdatedAtToken: string;
  }): Promise<TaxpayerIdentityRecord | null> {
    // A token that is not a timestamp can never match; avoid a cast error.
    if (Number.isNaN(Date.parse(input.expectedUpdatedAtToken))) return null;
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<IdentityRow>(
        `UPDATE taxpayer_identities i
            SET identity_ciphertext = $3, key_id = $4, updated_by = $5
           FROM clients c
          WHERE c.id = i.client_id AND c.firm_id = $1 AND i.client_id = $2
            AND i.updated_at = $6::timestamptz
        RETURNING i.client_id, i.identity_ciphertext, i.key_id,
                  i.updated_at::text AS updated_at_token`,
        [
          input.firmId,
          input.clientId,
          input.ciphertext,
          input.keyId,
          input.updatedBy,
          input.expectedUpdatedAtToken,
        ],
      );
      const row = rows[0];
      if (!row) return null;
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.updatedBy,
        entityType: 'taxpayer_identity',
        entityId: input.clientId,
        actionCode: AUDIT_ACTIONS.IDENTITY_UPDATED,
        after: { keyId: input.keyId },
      });
      return map(row);
    });
  }
}

import type { UUID } from '@taxsuite/domain';
import {
  ServiceError,
  type NewTaxpayerProfileRecord,
  type TaxpayerProfileRecord,
  type TaxpayerProfileReplacement,
  type TaxpayerProfileRepository,
} from '@taxsuite/application';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface TaxpayerProfileRow {
  client_id: string;
  taxpayer_category: string | null;
  residential_status_default: string | null;
  citizenship_country: string | null;
  passport_country: string | null;
  representative_assessee: boolean;
  profile_json: Record<string, unknown>;
  verified_at: Date | null;
  verified_by: string | null;
  updated_at_token: string;
}

const PROFILE_COLUMNS = `
  p.client_id, p.taxpayer_category, p.residential_status_default,
  p.citizenship_country, p.passport_country, p.representative_assessee,
  p.profile_json, p.verified_at, p.verified_by,
  p.updated_at::text AS updated_at_token
`;

function mapProfile(row: TaxpayerProfileRow): TaxpayerProfileRecord {
  return {
    clientId: row.client_id,
    taxpayerCategory: row.taxpayer_category,
    residentialStatusDefault: row.residential_status_default,
    citizenshipCountry: row.citizenship_country,
    passportCountry: row.passport_country,
    representativeAssessee: row.representative_assessee,
    profileJson: row.profile_json,
    verifiedAt: row.verified_at ? row.verified_at.toISOString() : null,
    verifiedBy: row.verified_by,
    updatedAtToken: row.updated_at_token,
  };
}

export class PgTaxpayerProfileRepository implements TaxpayerProfileRepository {
  constructor(private readonly pool: Pool) {}

  async find(firmId: UUID, clientId: UUID): Promise<TaxpayerProfileRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<TaxpayerProfileRow>(
        `SELECT ${PROFILE_COLUMNS}
           FROM taxpayer_profiles p
           JOIN clients c ON c.id = p.client_id
          WHERE c.firm_id = $1 AND p.client_id = $2`,
        [firmId, clientId],
      );
      const row = rows[0];
      return row ? mapProfile(row) : null;
    });
  }

  async clientExists(firmId: UUID, clientId: UUID): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        'SELECT 1 FROM clients WHERE firm_id = $1 AND id = $2',
        [firmId, clientId],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async insert(input: NewTaxpayerProfileRecord): Promise<TaxpayerProfileRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<TaxpayerProfileRow>(
        `INSERT INTO taxpayer_profiles (
           client_id, taxpayer_category, residential_status_default,
           citizenship_country, passport_country, representative_assessee, profile_json
         )
         SELECT c.id, $3, $4, $5, $6, $7, $8::jsonb
           FROM clients c
          WHERE c.id = $2 AND c.firm_id = $1
         ON CONFLICT (client_id) DO NOTHING
         RETURNING client_id, taxpayer_category, residential_status_default,
                   citizenship_country, passport_country, representative_assessee,
                   profile_json, verified_at, verified_by,
                   updated_at::text AS updated_at_token`,
        [
          input.firmId,
          input.clientId,
          input.taxpayerCategory,
          input.residentialStatusDefault,
          input.citizenshipCountry,
          input.passportCountry,
          input.representativeAssessee,
          JSON.stringify(input.profileJson),
        ],
      );
      const row = rows[0];
      if (row) return mapProfile(row);

      const { rowCount } = await client.query(
        'SELECT 1 FROM clients WHERE firm_id = $1 AND id = $2',
        [input.firmId, input.clientId],
      );
      if ((rowCount ?? 0) === 0) {
        throw new ServiceError('NOT_FOUND', `Client ${input.clientId} was not found`);
      }
      throw new ServiceError('CONFLICT', 'A taxpayer profile already exists for this client');
    });
  }

  async update(
    firmId: UUID,
    clientId: UUID,
    replacement: TaxpayerProfileReplacement,
    expectedUpdatedAtToken: string,
  ): Promise<TaxpayerProfileRecord | null> {
    // An ETag that is not a timestamp can never match a recorded row; return the
    // same "no match" result as a stale token instead of failing in the cast.
    if (Number.isNaN(Date.parse(expectedUpdatedAtToken))) return null;
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<TaxpayerProfileRow>(
        `UPDATE taxpayer_profiles p
            SET taxpayer_category = $3,
                residential_status_default = $4,
                citizenship_country = $5,
                passport_country = $6,
                representative_assessee = $7,
                profile_json = $8::jsonb,
                updated_at = now()
           FROM clients c
          WHERE c.id = p.client_id
            AND c.firm_id = $1
            AND p.client_id = $2
            AND p.updated_at = $9::timestamptz
          RETURNING p.client_id, p.taxpayer_category, p.residential_status_default,
                    p.citizenship_country, p.passport_country, p.representative_assessee,
                    p.profile_json, p.verified_at, p.verified_by,
                    p.updated_at::text AS updated_at_token`,
        [
          firmId,
          clientId,
          replacement.taxpayerCategory,
          replacement.residentialStatusDefault,
          replacement.citizenshipCountry,
          replacement.passportCountry,
          replacement.representativeAssessee,
          JSON.stringify(replacement.profileJson),
          expectedUpdatedAtToken,
        ],
      );
      const row = rows[0];
      return row ? mapProfile(row) : null;
    });
  }
}

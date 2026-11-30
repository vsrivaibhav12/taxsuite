import type { TaxpayerKind, UUID } from '@taxsuite/domain';
import {
  ServiceError,
  type ClientListQuery,
  type ClientPage,
  type ClientPatchRecord,
  type ClientRecord,
  type ClientRepository,
  type NewClientRecord,
} from '@taxsuite/application';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface ClientRow {
  id: string;
  firm_id: string;
  client_kind: TaxpayerKind;
  display_name: string;
  legal_name: string | null;
  pan_ciphertext: string | null;
  pan_fingerprint: string | null;
  pan_last4: string | null;
  email_ciphertext: string | null;
  mobile_ciphertext: string | null;
  address_json: Record<string, unknown>;
  notes: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  updated_at_token: string;
  sort_name?: string;
}

const CLIENT_COLUMNS = `
  id, firm_id, client_kind, display_name, legal_name,
  pan_ciphertext, pan_fingerprint, pan_last4, email_ciphertext, mobile_ciphertext,
  address_json, notes, is_active, created_at, updated_at, updated_at::text AS updated_at_token
`;

function mapClient(row: ClientRow): ClientRecord {
  return {
    id: row.id,
    firmId: row.firm_id,
    clientKind: row.client_kind,
    displayName: row.display_name,
    legalName: row.legal_name,
    panCiphertext: row.pan_ciphertext,
    panFingerprint: row.pan_fingerprint,
    panLast4: row.pan_last4,
    emailCiphertext: row.email_ciphertext,
    mobileCiphertext: row.mobile_ciphertext,
    address: row.address_json,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    updatedAtToken: row.updated_at_token,
  };
}

function encodeCursor(name: string, id: string): string {
  return Buffer.from(JSON.stringify({ n: name, i: id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { name: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      n?: unknown;
      i?: unknown;
    };
    if (typeof parsed.n !== 'string' || typeof parsed.i !== 'string') throw new Error('shape');
    return { name: parsed.n, id: parsed.i };
  } catch {
    throw new ServiceError('VALIDATION_FAILED', 'Invalid cursor', [
      { path: '/cursor', code: 'INVALID_VALUE', message: 'cursor is not valid' },
    ]);
  }
}

function isPgError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === code;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export class PgClientRepository implements ClientRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: NewClientRecord): Promise<ClientRecord> {
    try {
      return await withTenant(this.pool, input.firmId, async (client) => {
        const { rows } = await client.query<ClientRow>(
          `INSERT INTO clients (
             firm_id, client_kind, display_name, legal_name,
             pan_ciphertext, pan_fingerprint, pan_last4,
             email_ciphertext, mobile_ciphertext, address_json, notes, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           RETURNING ${CLIENT_COLUMNS}`,
          [
            input.firmId,
            input.clientKind,
            input.displayName,
            input.legalName,
            input.pan?.ciphertext ?? null,
            input.pan?.fingerprint ?? null,
            input.pan?.last4 ?? null,
            input.emailCiphertext,
            input.mobileCiphertext,
            JSON.stringify(input.address),
            input.notes,
            input.createdBy,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('Client insert returned no row');
        return mapClient(row);
      });
    } catch (error) {
      if (isPgError(error, '23505')) {
        const constraint = (error as { constraint?: string }).constraint;
        throw new ServiceError(
          'CONFLICT',
          constraint === 'clients_firm_id_pan_fingerprint_key'
            ? 'A client with this PAN already exists in the firm'
            : 'A client with this identity already exists in the firm',
        );
      }
      throw error;
    }
  }

  async findById(firmId: UUID, clientId: UUID): Promise<ClientRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ClientRow>(
        `SELECT ${CLIENT_COLUMNS} FROM clients WHERE firm_id = $1 AND id = $2`,
        [firmId, clientId],
      );
      const row = rows[0];
      return row ? mapClient(row) : null;
    });
  }

  async list(firmId: UUID, query: ClientListQuery): Promise<ClientPage> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const pattern = query.search ? `%${escapeLike(query.search.toLowerCase())}%` : null;

    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ClientRow>(
        `SELECT ${CLIENT_COLUMNS}, lower(display_name) AS sort_name
           FROM clients
          WHERE firm_id = $1
            AND ($2::text IS NULL OR lower(display_name) LIKE $2 ESCAPE '\\')
            AND ($3::text IS NULL OR (lower(display_name), id) > ($3, $4::uuid))
            AND ($6::text IS NULL OR pan_fingerprint = $6)
          ORDER BY lower(display_name), id
          LIMIT $5`,
        [firmId, pattern, cursor?.name ?? null, cursor?.id ?? null, query.limit + 1, query.panFingerprint ?? null],
      );
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      const last = pageRows[pageRows.length - 1];
      return {
        rows: pageRows.map(mapClient),
        nextCursor:
          hasMore && last ? encodeCursor(last.sort_name ?? last.display_name.toLowerCase(), last.id) : null,
      };
    });
  }

  async update(
    firmId: UUID,
    clientId: UUID,
    patch: ClientPatchRecord,
    expectedUpdatedAt: string,
  ): Promise<ClientRecord | null> {
    const assignments: string[] = [];
    const values: unknown[] = [firmId, clientId, expectedUpdatedAt];
    const add = (column: string, value: unknown): void => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (patch.displayName !== undefined) add('display_name', patch.displayName);
    if (patch.legalName !== undefined) add('legal_name', patch.legalName);
    if (patch.emailCiphertext !== undefined) add('email_ciphertext', patch.emailCiphertext);
    if (patch.mobileCiphertext !== undefined) add('mobile_ciphertext', patch.mobileCiphertext);
    if (patch.address !== undefined) add('address_json', JSON.stringify(patch.address));
    if (patch.notes !== undefined) add('notes', patch.notes);
    if (assignments.length === 0) return this.findById(firmId, clientId);

    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ClientRow>(
        `UPDATE clients
            SET ${assignments.join(', ')}, updated_at = now()
          WHERE firm_id = $1 AND id = $2 AND updated_at = $3::timestamptz
          RETURNING ${CLIENT_COLUMNS}`,
        values,
      );
      const row = rows[0];
      return row ? mapClient(row) : null;
    });
  }
}

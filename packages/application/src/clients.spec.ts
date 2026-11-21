import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createFieldProtector, UnconfiguredFieldProtector } from '@taxsuite/security';
import { ClientService } from './clients';
import { ServiceError, type ActorContext } from './errors';
import type {
  ClientListQuery,
  ClientPage,
  ClientPatchRecord,
  ClientRecord,
  ClientRepository,
  NewClientRecord,
} from './clients';

const ACTOR: ActorContext = {
  firmId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
};

class MemoryClients implements ClientRepository {
  readonly rows = new Map<string, ClientRecord>();
  private sequence = 0;

  async create(input: NewClientRecord): Promise<ClientRecord> {
    const pan = input.pan;
    if (pan && [...this.rows.values()].some((row) => row.panFingerprint === pan.fingerprint)) {
      throw new ServiceError('CONFLICT', 'duplicate');
    }
    this.sequence += 1;
    const now = `2026-11-21T10:00:0${this.sequence}.000000+00`;
    const record: ClientRecord = {
      id: `00000000-0000-4000-8000-00000000000${this.sequence}`,
      firmId: input.firmId,
      clientKind: input.clientKind,
      displayName: input.displayName,
      legalName: input.legalName,
      panCiphertext: pan?.ciphertext ?? null,
      panFingerprint: pan?.fingerprint ?? null,
      panLast4: pan?.last4 ?? null,
      emailCiphertext: input.emailCiphertext,
      mobileCiphertext: input.mobileCiphertext,
      address: input.address,
      notes: input.notes,
      isActive: true,
      createdAt: '2026-11-21T10:00:00.000Z',
      updatedAt: '2026-11-21T10:00:00.000Z',
      updatedAtToken: now,
    };
    this.rows.set(record.id, record);
    return record;
  }

  async findById(firmId: string, clientId: string): Promise<ClientRecord | null> {
    const row = this.rows.get(clientId);
    return row && row.firmId === firmId ? row : null;
  }

  async list(firmId: string, query: ClientListQuery): Promise<ClientPage> {
    const rows = [...this.rows.values()]
      .filter((row) => row.firmId === firmId)
      .filter(
        (row) =>
          !query.search || row.displayName.toLowerCase().includes(query.search.toLowerCase()),
      )
      .slice(0, query.limit);
    return { rows, nextCursor: null };
  }

  async update(
    firmId: string,
    clientId: string,
    patch: ClientPatchRecord,
    expectedUpdatedAt: string,
  ): Promise<ClientRecord | null> {
    const row = this.rows.get(clientId);
    if (!row || row.firmId !== firmId || row.updatedAtToken !== expectedUpdatedAt) return null;
    this.sequence += 1;
    const updated: ClientRecord = {
      ...row,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.legalName !== undefined ? { legalName: patch.legalName } : {}),
      ...(patch.emailCiphertext !== undefined ? { emailCiphertext: patch.emailCiphertext } : {}),
      ...(patch.mobileCiphertext !== undefined ? { mobileCiphertext: patch.mobileCiphertext } : {}),
      ...(patch.address !== undefined ? { address: patch.address } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      updatedAtToken: `2026-11-21T10:00:${10 + this.sequence}.000000+00`,
    };
    this.rows.set(clientId, updated);
    return updated;
  }
}

const protector = createFieldProtector({
  encryptionKey: randomBytes(32),
  fingerprintKey: randomBytes(32),
});

describe('ClientService', () => {
  it('stores only protected identifiers and returns masked views', async () => {
    const repository = new MemoryClients();
    const service = new ClientService(repository, protector);
    const view = await service.create(ACTOR, {
      clientKind: 'INDIVIDUAL',
      displayName: 'Ananya Rao',
      pan: 'abcde1234f',
      email: 'Ananya@Example.test',
      mobile: '+91 98765 43210',
      address: { city: 'Hyderabad' },
    });

    const stored = [...repository.rows.values()][0];
    expect(stored?.panCiphertext).not.toContain('ABCDE1234F');
    expect(stored?.panFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.panLast4).toBe('234F');
    expect(view.panMasked).toBe('******234F');
    expect(view.emailMasked).toBe('a***@example.test');
    expect(view.mobileMasked).toBe('***********3210');
    expect(view.isActive).toBe(true);
  });

  it('rejects a malformed PAN before persistence', async () => {
    const service = new ClientService(new MemoryClients(), protector);
    await expect(
      service.create(ACTOR, { clientKind: 'INDIVIDUAL', displayName: 'X', pan: 'BADPAN' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('refuses to store identifiers when protection is unconfigured', async () => {
    const service = new ClientService(new MemoryClients(), new UnconfiguredFieldProtector());
    await expect(
      service.create(ACTOR, { clientKind: 'INDIVIDUAL', displayName: 'X', pan: 'ABCDE1234F' }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  it('detects a stale ETag and accepts the current one', async () => {
    const repository = new MemoryClients();
    const service = new ClientService(repository, protector);
    const created = await service.create(ACTOR, {
      clientKind: 'INDIVIDUAL',
      displayName: 'Ananya Rao',
    });

    await expect(
      service.update(ACTOR, created.id, { displayName: 'Ananya R' }, '"stale"'),
    ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });

    const updated = await service.update(
      ACTOR,
      created.id,
      { displayName: 'Ananya R' },
      `"${created.etag}"`,
    );
    expect(updated.displayName).toBe('Ananya R');
    expect(updated.etag).not.toBe(created.etag);
  });

  it('returns NOT_FOUND for another firm without leaking existence', async () => {
    const service = new ClientService(new MemoryClients(), protector);
    const created = await service.create(ACTOR, {
      clientKind: 'INDIVIDUAL',
      displayName: 'Ananya Rao',
    });
    await expect(
      service.get({ ...ACTOR, firmId: '22222222-2222-4222-8222-222222222222' }, created.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

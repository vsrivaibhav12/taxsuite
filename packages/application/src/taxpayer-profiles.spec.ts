import { describe, expect, it } from 'vitest';
import { ServiceError, type ActorContext } from './errors';
import {
  TaxpayerProfileService,
  type NewTaxpayerProfileRecord,
  type TaxpayerProfileRecord,
  type TaxpayerProfileReplacement,
  type TaxpayerProfileRepository,
} from './taxpayer-profiles';

const ACTOR: ActorContext = {
  firmId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
};
const CLIENT = '00000000-0000-4000-8000-000000000001';
const UNKNOWN_CLIENT = '00000000-0000-4000-8000-0000000000ff';

class MemoryProfiles implements TaxpayerProfileRepository {
  readonly clients = new Set<string>([CLIENT]);
  readonly rows = new Map<string, TaxpayerProfileRecord>();
  private sequence = 0;

  async find(_firmId: string, clientId: string): Promise<TaxpayerProfileRecord | null> {
    const row = this.rows.get(clientId);
    return row && row.updatedAtToken !== null ? { ...row } : null;
  }

  async clientExists(_firmId: string, clientId: string): Promise<boolean> {
    return this.clients.has(clientId);
  }

  async insert(input: NewTaxpayerProfileRecord): Promise<TaxpayerProfileRecord> {
    if (this.rows.has(input.clientId)) {
      throw new ServiceError('CONFLICT', 'A taxpayer profile already exists for this client');
    }
    this.sequence += 1;
    const record: TaxpayerProfileRecord = {
      clientId: input.clientId,
      taxpayerCategory: input.taxpayerCategory,
      residentialStatusDefault: input.residentialStatusDefault,
      citizenshipCountry: input.citizenshipCountry,
      passportCountry: input.passportCountry,
      representativeAssessee: input.representativeAssessee,
      profileJson: input.profileJson,
      verifiedAt: null,
      verifiedBy: null,
      updatedAtToken: `2026-11-22T10:00:0${this.sequence}+00`,
    };
    this.rows.set(input.clientId, record);
    return { ...record };
  }

  async update(
    _firmId: string,
    clientId: string,
    replacement: TaxpayerProfileReplacement,
    expectedUpdatedAtToken: string,
  ): Promise<TaxpayerProfileRecord | null> {
    const row = this.rows.get(clientId);
    if (!row || row.updatedAtToken !== expectedUpdatedAtToken) return null;
    this.sequence += 1;
    const updated: TaxpayerProfileRecord = {
      ...row,
      ...replacement,
      updatedAtToken: `2026-11-22T10:00:1${this.sequence}+00`,
    };
    this.rows.set(clientId, updated);
    return { ...updated };
  }
}

function setup(): { repo: MemoryProfiles; service: TaxpayerProfileService } {
  const repo = new MemoryProfiles();
  return { repo, service: new TaxpayerProfileService(repo) };
}

async function expectServiceError(promise: Promise<unknown>, code: string): Promise<ServiceError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe(code);
    return error as ServiceError;
  }
  throw new Error(`Expected a ${code} ServiceError`);
}

describe('TaxpayerProfileService', () => {
  it('reports an unrecorded profile for an existing client without inventing values', async () => {
    const { service } = setup();
    const view = await service.get(ACTOR, CLIENT);
    expect(view).toMatchObject({
      clientId: CLIENT,
      recorded: false,
      taxpayerCategory: null,
      residentialStatusDefault: null,
      citizenshipCountry: null,
      passportCountry: null,
      representativeAssessee: false,
      profileJson: {},
      verifiedAt: null,
      verifiedBy: null,
      etag: 'unrecorded',
    });
  });

  it('accepts the unrecorded ETag returned by GET for the first write', async () => {
    const { service } = setup();
    const before = await service.get(ACTOR, CLIENT);
    const created = await service.put(
      ACTOR,
      CLIENT,
      { taxpayerCategory: 'INDIVIDUAL' },
      `"${before.etag}"`,
    );
    expect(created.recorded).toBe(true);
    expect(created.etag).not.toBe('unrecorded');
  });

  it('hides a client that belongs to another firm', async () => {
    const { service } = setup();
    await expectServiceError(service.get(ACTOR, UNKNOWN_CLIENT), 'NOT_FOUND');
    await expectServiceError(
      service.put(ACTOR, UNKNOWN_CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, '*'),
      'NOT_FOUND',
    );
  });

  it('creates the profile on the first write with If-Match: *', async () => {
    const { repo, service } = setup();
    const view = await service.put(
      ACTOR,
      CLIENT,
      {
        taxpayerCategory: ' INDIVIDUAL ',
        residentialStatusDefault: 'RESIDENT',
        citizenshipCountry: 'in',
        passportCountry: 'in',
        representativeAssessee: true,
        profileJson: { occupation: 'Salaried', spouse: { name: 'Synthetic Spouse' } },
      },
      '*',
    );
    expect(view.recorded).toBe(true);
    expect(view.taxpayerCategory).toBe('INDIVIDUAL');
    expect(view.citizenshipCountry).toBe('IN');
    expect(view.passportCountry).toBe('IN');
    expect(view.representativeAssessee).toBe(true);
    expect(view.etag).not.toBeNull();
    expect(repo.rows.size).toBe(1);
  });

  it('requires If-Match for the first write and rejects a token when no profile exists', async () => {
    const { service } = setup();
    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, undefined),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, '"2026-11-22T10:00:00+00"'),
      'PRECONDITION_FAILED',
    );
  });

  it('replaces the recorded profile with the current ETag and resets omitted fields', async () => {
    const { service } = setup();
    const created = await service.put(
      ACTOR,
      CLIENT,
      {
        taxpayerCategory: 'INDIVIDUAL',
        residentialStatusDefault: 'RESIDENT',
        citizenshipCountry: 'IN',
        representativeAssessee: true,
        profileJson: { occupation: 'Salaried' },
      },
      '*',
    );
    const replaced = await service.put(
      ACTOR,
      CLIENT,
      { taxpayerCategory: 'HUF', citizenshipCountry: 'us' },
      `"${created.etag}"`,
    );
    expect(replaced.taxpayerCategory).toBe('HUF');
    expect(replaced.citizenshipCountry).toBe('US');
    expect(replaced.residentialStatusDefault).toBeNull();
    expect(replaced.passportCountry).toBeNull();
    expect(replaced.representativeAssessee).toBe(false);
    expect(replaced.profileJson).toEqual({});
    expect(replaced.etag).not.toBe(created.etag);
  });

  it('rejects a stale ETag and a wildcard on an existing profile', async () => {
    const { service } = setup();
    const created = await service.put(ACTOR, CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, '*');
    await service.put(ACTOR, CLIENT, { taxpayerCategory: 'HUF' }, `"${created.etag}"`);

    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'HUF' }, `"${created.etag}"`),
      'PRECONDITION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'HUF' }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'HUF' }, undefined),
      'VALIDATION_FAILED',
    );
  });

  it('turns a racing create into a precondition failure instead of overwriting', async () => {
    const { repo, service } = setup();
    await service.put(ACTOR, CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, '*');

    // The second writer read before the first create landed, so it still sees no profile.
    const lateReader = new TaxpayerProfileService({
      find: async () => null,
      clientExists: async () => true,
      insert: (input) => repo.insert(input),
      update: (firmId, clientId, replacement, token) =>
        repo.update(firmId, clientId, replacement, token),
    });
    await expectServiceError(
      lateReader.put(ACTOR, CLIENT, { taxpayerCategory: 'AOP' }, '*'),
      'PRECONDITION_FAILED',
    );
    expect(repo.rows.get(CLIENT)?.taxpayerCategory).toBe('INDIVIDUAL');
  });

  it('treats the unrecorded ETag as stale once another writer has created the profile', async () => {
    const { service } = setup();
    await service.put(ACTOR, CLIENT, { taxpayerCategory: 'INDIVIDUAL' }, '*');

    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'HUF' }, '"unrecorded"'),
      'PRECONDITION_FAILED',
    );
  });

  it('rejects PAN-shaped values and identifier keys in profileJson', async () => {
    const { service } = setup();
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { note: 'PAN ABCDE1234F' } }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { spousePan: 'ABCDE1234F' } }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { aadhaarNumber: '1234 5678 9012' } }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { passportNo: 'Z1234567' } }, '*'),
      'VALIDATION_FAILED',
    );
  });

  it('bounds profileJson size and nesting', async () => {
    const { service } = setup();
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { note: 'x'.repeat(20_001) } }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { profileJson: { a: { b: { c: { d: { e: true } } } } } }, '*'),
      'VALIDATION_FAILED',
    );
  });

  it('validates country codes and free-text lengths', async () => {
    const { service } = setup();
    await expectServiceError(
      service.put(ACTOR, CLIENT, { citizenshipCountry: 'IND' }, '*'),
      'VALIDATION_FAILED',
    );
    await expectServiceError(
      service.put(ACTOR, CLIENT, { taxpayerCategory: 'x'.repeat(61) }, '*'),
      'VALIDATION_FAILED',
    );
  });
});

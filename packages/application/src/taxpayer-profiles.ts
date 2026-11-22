import type { UUID } from '@taxsuite/domain';
import { ServiceError, type ActorContext } from './errors';

/**
 * A taxpayer profile is client-level reference data that stays stable across
 * tax periods (identity category, default residence, citizenship). It is not a
 * tax fact: period-specific income, deductions, credits and elections live on
 * the case and its income items. Nothing here feeds a computation directly.
 */
export interface TaxpayerProfileRecord {
  clientId: UUID;
  taxpayerCategory: string | null;
  residentialStatusDefault: string | null;
  citizenshipCountry: string | null;
  passportCountry: string | null;
  representativeAssessee: boolean;
  profileJson: Record<string, unknown>;
  verifiedAt: string | null;
  verifiedBy: UUID | null;
  /** Null when no profile has been recorded yet. */
  updatedAtToken: string | null;
}

export interface NewTaxpayerProfileRecord {
  firmId: UUID;
  clientId: UUID;
  taxpayerCategory: string | null;
  residentialStatusDefault: string | null;
  citizenshipCountry: string | null;
  passportCountry: string | null;
  representativeAssessee: boolean;
  profileJson: Record<string, unknown>;
}

export interface TaxpayerProfileReplacement {
  taxpayerCategory: string | null;
  residentialStatusDefault: string | null;
  citizenshipCountry: string | null;
  passportCountry: string | null;
  representativeAssessee: boolean;
  profileJson: Record<string, unknown>;
}

/** Persistence port. Implementations must scope every statement to `firmId`. */
export interface TaxpayerProfileRepository {
  /** Returns null when the client has no profile, including for an unknown client. */
  find(firmId: UUID, clientId: UUID): Promise<TaxpayerProfileRecord | null>;
  clientExists(firmId: UUID, clientId: UUID): Promise<boolean>;
  /**
   * Creates the profile. Rejects with CONFLICT when one already exists, so a
   * racing create cannot silently overwrite the other writer's values.
   */
  insert(input: NewTaxpayerProfileRecord): Promise<TaxpayerProfileRecord>;
  /** Returns null when no row matched the client or the expected token. */
  update(
    firmId: UUID,
    clientId: UUID,
    replacement: TaxpayerProfileReplacement,
    expectedUpdatedAtToken: string,
  ): Promise<TaxpayerProfileRecord | null>;
}

export interface TaxpayerProfileInput {
  taxpayerCategory?: string | null;
  residentialStatusDefault?: string | null;
  citizenshipCountry?: string | null;
  passportCountry?: string | null;
  representativeAssessee?: boolean;
  profileJson?: Record<string, unknown>;
}

export interface TaxpayerProfileView {
  clientId: UUID;
  /** False until the first PUT records a profile for this client. */
  recorded: boolean;
  taxpayerCategory: string | null;
  residentialStatusDefault: string | null;
  citizenshipCountry: string | null;
  passportCountry: string | null;
  representativeAssessee: boolean;
  profileJson: Record<string, unknown>;
  verifiedAt: string | null;
  verifiedBy: UUID | null;
  /** Null until recorded. */
  updatedAt: string | null;
  /** Send back as If-Match; `unrecorded` before the first write. */
  etag: string;
}

/**
 * Strong validator for the empty representation, so a read always returns an
 * If-Match value. A create accepts `*` or this token; an update accepts only
 * the recorded `updated_at` token.
 */
export const TAXPAYER_PROFILE_UNRECORDED_ETAG = 'unrecorded';

const COUNTRY_CODE = /^[A-Z]{2}$/;
const PAN_IN_TEXT = /(?<![A-Z0-9])[A-Z]{5}[0-9]{4}[A-Z](?![A-Z0-9])/;
const SENSITIVE_KEY_WORDS = /aadhaar|aadhar|password|secret|credential|otp|passport/;
const MAX_PROFILE_JSON_LENGTH = 20_000;
const MAX_PROFILE_JSON_DEPTH = 4;

function invalid(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', `Invalid ${path}`, [
    { path, code: 'INVALID_VALUE', message },
  ]);
}

function textOrNull(value: string | null | undefined, path: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  const text = value.trim();
  if (text.length > max) invalid(path, `${path.slice(1)} must be at most ${max} characters`);
  return text.length === 0 ? null : text;
}

function countryOrNull(value: string | null | undefined, path: string): string | null {
  if (value === undefined || value === null) return null;
  const code = value.trim().toUpperCase();
  if (code.length === 0) return null;
  if (!COUNTRY_CODE.test(code)) {
    invalid(path, 'country must be an ISO 3166-1 alpha-2 code');
  }
  return code;
}

function sensitiveKey(key: string): boolean {
  const flat = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return flat.endsWith('pan') || SENSITIVE_KEY_WORDS.test(flat);
}

/**
 * `profile_json` is stored without field-level encryption, so identifiers must
 * never enter it. PAN-shaped strings and identifier-ish keys are rejected
 * instead of being persisted in the clear.
 */
function checkProfileJson(value: Record<string, unknown> | undefined): Record<string, unknown> {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid('/profileJson', 'profileJson must be a JSON object');
  }
  const walk = (node: unknown, path: string, depth: number): void => {
    if (depth > MAX_PROFILE_JSON_DEPTH) {
      invalid(path, `profileJson must not nest deeper than ${MAX_PROFILE_JSON_DEPTH} levels`);
    }
    if (typeof node === 'string') {
      if (PAN_IN_TEXT.test(node.toUpperCase())) {
        invalid(path, 'profileJson must not contain PAN-shaped identifiers');
      }
      return;
    }
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${path}/${index}`, depth + 1));
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.length === 0 || key.length > 60 || sensitiveKey(key)) {
        invalid(path, 'profileJson must not use identifier keys such as PAN or Aadhaar');
      }
      walk(child, `${path}/${key}`, depth + 1);
    }
  };
  walk(value, '/profileJson', 0);
  const encoded = JSON.stringify(value);
  if (encoded.length > MAX_PROFILE_JSON_LENGTH) {
    invalid(
      '/profileJson',
      `profileJson must serialize to at most ${MAX_PROFILE_JSON_LENGTH} characters`,
    );
  }
  return value;
}

function normalizeEtag(value: string): string {
  return value.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
}

function toView(record: TaxpayerProfileRecord): TaxpayerProfileView {
  return {
    clientId: record.clientId,
    recorded: record.updatedAtToken !== null,
    taxpayerCategory: record.taxpayerCategory,
    residentialStatusDefault: record.residentialStatusDefault,
    citizenshipCountry: record.citizenshipCountry,
    passportCountry: record.passportCountry,
    representativeAssessee: record.representativeAssessee,
    profileJson: record.profileJson,
    verifiedAt: record.verifiedAt,
    verifiedBy: record.verifiedBy,
    updatedAt: record.updatedAtToken,
    etag: record.updatedAtToken ?? TAXPAYER_PROFILE_UNRECORDED_ETAG,
  };
}

function unrecorded(clientId: UUID): TaxpayerProfileView {
  return {
    clientId,
    recorded: false,
    taxpayerCategory: null,
    residentialStatusDefault: null,
    citizenshipCountry: null,
    passportCountry: null,
    representativeAssessee: false,
    profileJson: {},
    verifiedAt: null,
    verifiedBy: null,
    updatedAt: null,
    etag: TAXPAYER_PROFILE_UNRECORDED_ETAG,
  };
}

export class TaxpayerProfileService {
  constructor(private readonly repository: TaxpayerProfileRepository) {}

  async get(actor: ActorContext, clientId: UUID): Promise<TaxpayerProfileView> {
    const record = await this.repository.find(actor.firmId, clientId);
    if (record) return toView(record);
    if (!(await this.repository.clientExists(actor.firmId, clientId))) {
      throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
    }
    return unrecorded(clientId);
  }

  /**
   * Full replacement. `verifiedAt`/`verifiedBy` are server-managed and are not
   * writable here, so this endpoint cannot self-certify a profile.
   */
  async put(
    actor: ActorContext,
    clientId: UUID,
    input: TaxpayerProfileInput,
    ifMatch: string | undefined,
  ): Promise<TaxpayerProfileView> {
    const replacement: TaxpayerProfileReplacement = {
      taxpayerCategory: textOrNull(input.taxpayerCategory, '/taxpayerCategory', 60),
      residentialStatusDefault: textOrNull(
        input.residentialStatusDefault,
        '/residentialStatusDefault',
        60,
      ),
      citizenshipCountry: countryOrNull(input.citizenshipCountry, '/citizenshipCountry'),
      passportCountry: countryOrNull(input.passportCountry, '/passportCountry'),
      representativeAssessee: input.representativeAssessee ?? false,
      profileJson: checkProfileJson(input.profileJson),
    };

    const existing = await this.repository.find(actor.firmId, clientId);
    if (!existing) {
      if (!(await this.repository.clientExists(actor.firmId, clientId))) {
        throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
      }
      if (ifMatch === undefined) {
        throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
          {
            path: '/If-Match',
            code: 'REQUIRED',
            message: 'Use * for the first write, or the ETag returned by GET',
          },
        ]);
      }
      const expected = normalizeEtag(ifMatch);
      if (expected !== '*' && expected !== TAXPAYER_PROFILE_UNRECORDED_ETAG) {
        throw new ServiceError(
          'PRECONDITION_FAILED',
          'No taxpayer profile exists for this client; send If-Match: * or the unrecorded ETag to create it',
        );
      }
      try {
        const created = await this.repository.insert({
          firmId: actor.firmId,
          clientId,
          ...replacement,
        });
        return toView(created);
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'CONFLICT') {
          throw new ServiceError(
            'PRECONDITION_FAILED',
            'The taxpayer profile was created by another request; reload and retry',
          );
        }
        throw error;
      }
    }

    if (ifMatch === undefined) {
      throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
        {
          path: '/If-Match',
          code: 'REQUIRED',
          message: 'Send the ETag returned with the taxpayer profile',
        },
      ]);
    }
    const expected = normalizeEtag(ifMatch);
    if (expected.length === 0 || expected === '*') {
      throw new ServiceError('VALIDATION_FAILED', 'If-Match must carry the current ETag', [
        { path: '/If-Match', code: 'INVALID_VALUE', message: 'Send the exact ETag value' },
      ]);
    }
    if (expected === TAXPAYER_PROFILE_UNRECORDED_ETAG) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'The taxpayer profile was created by another request; reload and retry',
      );
    }
    const updated = await this.repository.update(actor.firmId, clientId, replacement, expected);
    if (updated) return toView(updated);
    throw new ServiceError(
      'PRECONDITION_FAILED',
      'The taxpayer profile changed since it was read; reload and retry with the current ETag',
    );
  }
}

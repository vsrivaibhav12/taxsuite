import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export type SensitiveFieldKind = 'PAN' | 'EMAIL' | 'MOBILE';

export interface ProtectedField {
  /** Versioned, authenticated ciphertext. Never logged. */
  ciphertext: string;
  /** Keyed HMAC used for exact-match uniqueness checks. */
  fingerprint: string;
  last4: string;
}

export interface SensitiveFieldProtector {
  readonly keyId: string;
  protect(value: string): ProtectedField;
  reveal(ciphertext: string): string;
  mask(value: string, kind: SensitiveFieldKind): string;
}

export class FieldProtectionError extends Error {
  constructor(
    readonly code: 'UNCONFIGURED' | 'INVALID_KEY' | 'INVALID_CIPHERTEXT',
    message: string,
  ) {
    super(message);
    this.name = 'FieldProtectionError';
  }
}

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const CIPHERTEXT_PATTERN =
  /^v1:([A-Za-z0-9_-]{1,32}):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/;

function decodeKey(value: Buffer | string, name: string): Buffer {
  const key = typeof value === 'string' ? Buffer.from(value, 'base64') : value;
  if (key.length !== 32) {
    throw new FieldProtectionError(
      'INVALID_KEY',
      `${name} must be 32 bytes (base64-encoded in configuration)`,
    );
  }
  return key;
}

function lastFour(value: string): string {
  return value.length <= 4 ? value : value.slice(-4);
}

/**
 * AES-256-GCM for values at rest plus a separate HMAC key for equality
 * fingerprints. Encryption and comparison keys must never be the same value.
 */
export function createFieldProtector(options: {
  encryptionKey: Buffer | string;
  fingerprintKey: Buffer | string;
  keyId?: string;
  /**
   * Keys that no longer encrypt but must still decrypt what they protected,
   * keyed by their key id. Anything protected with a key that is neither the
   * current one nor listed here is unreadable, so a key must stay listed for as
   * long as any ciphertext made with it exists. Frozen return packages are
   * immutable, so their key must stay listed indefinitely.
   */
  retiredEncryptionKeys?: Readonly<Record<string, Buffer | string>>;
}): SensitiveFieldProtector {
  const encryptionKey = decodeKey(options.encryptionKey, 'encryptionKey');
  const fingerprintKey = decodeKey(options.fingerprintKey, 'fingerprintKey');
  if (encryptionKey.equals(fingerprintKey)) {
    throw new FieldProtectionError('INVALID_KEY', 'Encryption and fingerprint keys must differ');
  }
  const keyId = options.keyId ?? 'k1';
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new FieldProtectionError('INVALID_KEY', 'keyId must match [A-Za-z0-9_-]{1,32}');
  }
  const decryptionKeys = new Map<string, Buffer>([[keyId, encryptionKey]]);
  for (const [retiredId, retiredKey] of Object.entries(options.retiredEncryptionKeys ?? {})) {
    if (!KEY_ID_PATTERN.test(retiredId)) {
      throw new FieldProtectionError(
        'INVALID_KEY',
        'Retired key ids must match [A-Za-z0-9_-]{1,32}',
      );
    }
    if (decryptionKeys.has(retiredId)) {
      throw new FieldProtectionError('INVALID_KEY', `Key id ${retiredId} is listed twice`);
    }
    const decoded = decodeKey(retiredKey, `retired key ${retiredId}`);
    if (decoded.equals(fingerprintKey)) {
      throw new FieldProtectionError(
        'INVALID_KEY',
        'A retired key must differ from the fingerprint key',
      );
    }
    decryptionKeys.set(retiredId, decoded);
  }

  return Object.freeze({
    keyId,

    protect(value: string): ProtectedField {
      if (value.length === 0) {
        throw new FieldProtectionError('INVALID_CIPHERTEXT', 'Cannot protect an empty value');
      }
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      const fingerprint = createHmac('sha256', fingerprintKey).update(value, 'utf8').digest('hex');
      return {
        ciphertext: [
          'v1',
          keyId,
          iv.toString('base64url'),
          tag.toString('base64url'),
          ciphertext.toString('base64url'),
        ].join(':'),
        fingerprint,
        last4: lastFour(value),
      };
    },

    reveal(ciphertext: string): string {
      const match = CIPHERTEXT_PATTERN.exec(ciphertext);
      if (!match) {
        throw new FieldProtectionError('INVALID_CIPHERTEXT', 'Ciphertext is not in v1 format');
      }
      const [, storedKeyId, ivPart, tagPart, bodyPart] = match;
      const key = decryptionKeys.get(storedKeyId ?? '');
      if (!key) {
        throw new FieldProtectionError(
          'INVALID_CIPHERTEXT',
          `No configured key can read ciphertext protected with key ${storedKeyId ?? '(unknown)'}`,
        );
      }
      try {
        const decipher = createDecipheriv(
          'aes-256-gcm',
          key,
          Buffer.from(ivPart ?? '', 'base64url'),
        );
        decipher.setAuthTag(Buffer.from(tagPart ?? '', 'base64url'));
        return Buffer.concat([
          decipher.update(Buffer.from(bodyPart ?? '', 'base64url')),
          decipher.final(),
        ]).toString('utf8');
      } catch {
        throw new FieldProtectionError('INVALID_CIPHERTEXT', 'Ciphertext failed authentication');
      }
    },

    mask(value: string, kind: SensitiveFieldKind): string {
      switch (kind) {
        case 'PAN':
          return value.length === 10
            ? `${value.slice(0, 2)}******${value.slice(-2)}`
            : `******${lastFour(value)}`;
        case 'EMAIL': {
          const at = value.lastIndexOf('@');
          if (at <= 0) return `***${lastFour(value)}`;
          return `${value.slice(0, 1)}***@${value.slice(at + 1)}`;
        }
        case 'MOBILE':
          return `${'*'.repeat(Math.max(0, value.length - 4))}${lastFour(value)}`;
      }
    },
  });
}

/**
 * Parses `id:base64key,id2:base64key` (the FIELD_ENCRYPTION_KEYS_RETIRED setting).
 * An empty or missing value means no retired keys.
 */
export function parseRetiredKeyList(value: string | undefined): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const entry of (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf(':');
    const id = separator > 0 ? entry.slice(0, separator) : '';
    const key = separator > 0 ? entry.slice(separator + 1) : '';
    if (!KEY_ID_PATTERN.test(id) || key.length === 0) {
      throw new FieldProtectionError(
        'INVALID_KEY',
        'FIELD_ENCRYPTION_KEYS_RETIRED must look like id:base64key[,id:base64key]',
      );
    }
    if (id in keys) {
      throw new FieldProtectionError('INVALID_KEY', `Retired key id ${id} is listed twice`);
    }
    keys[id] = key;
  }
  return keys;
}

/** Fails closed until the owner supplies keys. No plaintext fallback exists. */
export class UnconfiguredFieldProtector implements SensitiveFieldProtector {
  readonly keyId = 'unconfigured';

  protect(_value: string): ProtectedField {
    throw new FieldProtectionError(
      'UNCONFIGURED',
      'Sensitive-field protection keys are not configured',
    );
  }

  reveal(_ciphertext: string): string {
    throw new FieldProtectionError(
      'UNCONFIGURED',
      'Sensitive-field protection keys are not configured',
    );
  }

  mask(value: string, kind: SensitiveFieldKind): string {
    switch (kind) {
      case 'PAN':
        return value.length === 10 ? `${value.slice(0, 2)}******${value.slice(-2)}` : '**********';
      case 'EMAIL':
        return '***@***';
      case 'MOBILE':
        return '**********';
    }
  }
}

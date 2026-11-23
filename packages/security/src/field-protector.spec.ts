import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  FieldProtectionError,
  UnconfiguredFieldProtector,
  createFieldProtector,
  parseRetiredKeyList,
} from './field-protector';

const keys = () => ({
  encryptionKey: randomBytes(32),
  fingerprintKey: randomBytes(32),
});

describe('sensitive field protection', () => {
  it('round-trips a value and never stores it in the ciphertext', () => {
    const protector = createFieldProtector(keys());
    const protectedField = protector.protect('ABCDE1234F');
    expect(protectedField.ciphertext).toMatch(/^v1:k1:/);
    expect(protectedField.ciphertext).not.toContain('ABCDE1234F');
    expect(protectedField.last4).toBe('234F');
    expect(protector.reveal(protectedField.ciphertext)).toBe('ABCDE1234F');
  });

  it('produces stable fingerprints and random IVs for the same value', () => {
    const protector = createFieldProtector(keys());
    const first = protector.protect('ABCDE1234F');
    const second = protector.protect('ABCDE1234F');
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('rejects tampered ciphertext', () => {
    const protector = createFieldProtector(keys());
    const { ciphertext } = protector.protect('ABCDE1234F');
    const parts = ciphertext.split(':');
    const tampered = [...parts.slice(0, 4), `${parts[4] ?? ''}AA`].join(':');
    expect(() => protector.reveal(tampered)).toThrow(FieldProtectionError);
  });

  it('refuses ciphertext from a different key', () => {
    const first = createFieldProtector({ ...keys(), keyId: 'k1' });
    const second = createFieldProtector({ ...keys(), keyId: 'k2' });
    const { ciphertext } = first.protect('ABCDE1234F');
    expect(() => second.reveal(ciphertext)).toThrow(/protected with key k1/);
  });

  it('requires 32-byte distinct keys', () => {
    const key = randomBytes(16);
    expect(() =>
      createFieldProtector({ encryptionKey: key, fingerprintKey: randomBytes(32) }),
    ).toThrow(/32 bytes/);
    const shared = randomBytes(32);
    expect(() => createFieldProtector({ encryptionKey: shared, fingerprintKey: shared })).toThrow(
      /must differ/,
    );
  });

  it('masks identifiers without exposing the full value', () => {
    const protector = createFieldProtector(keys());
    expect(protector.mask('ABCDE1234F', 'PAN')).toBe('AB******4F');
    expect(protector.mask('preparer@example.test', 'EMAIL')).toBe('p***@example.test');
    expect(protector.mask('9876543210', 'MOBILE')).toBe('******3210');
  });

  it('reads ciphertext made with a retired key and writes with the current one', () => {
    const fingerprintKey = randomBytes(32);
    const oldKey = randomBytes(32);
    const old = createFieldProtector({ encryptionKey: oldKey, fingerprintKey, keyId: 'k1' });
    const stored = old.protect('Ravi Sharma').ciphertext;

    const rotated = createFieldProtector({
      encryptionKey: randomBytes(32),
      fingerprintKey,
      keyId: 'k2',
      retiredEncryptionKeys: { k1: oldKey },
    });
    expect(rotated.reveal(stored)).toBe('Ravi Sharma');
    expect(rotated.protect('x').ciphertext.startsWith('v1:k2:')).toBe(true);
  });

  it('refuses ciphertext whose key is neither current nor retired', () => {
    const fingerprintKey = randomBytes(32);
    const old = createFieldProtector({
      encryptionKey: randomBytes(32),
      fingerprintKey,
      keyId: 'k1',
    });
    const stored = old.protect('secret').ciphertext;
    const rotated = createFieldProtector({
      encryptionKey: randomBytes(32),
      fingerprintKey,
      keyId: 'k2',
    });
    expect(() => rotated.reveal(stored)).toThrow(/No configured key can read/);
  });

  it('rejects a retired key that repeats the current id or reuses the fingerprint key', () => {
    const fingerprintKey = randomBytes(32);
    expect(() =>
      createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey,
        keyId: 'k1',
        retiredEncryptionKeys: { k1: randomBytes(32) },
      }),
    ).toThrow(/listed twice/);
    expect(() =>
      createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey,
        keyId: 'k2',
        retiredEncryptionKeys: { k1: fingerprintKey },
      }),
    ).toThrow(/differ from the fingerprint key/);
    expect(() =>
      createFieldProtector({
        encryptionKey: randomBytes(32),
        fingerprintKey,
        keyId: 'k2',
        retiredEncryptionKeys: { k1: randomBytes(16) },
      }),
    ).toThrow(/32 bytes/);
  });

  it('parses the retired key setting and rejects a malformed one', () => {
    const a = randomBytes(32).toString('base64');
    const b = randomBytes(32).toString('base64');
    expect(parseRetiredKeyList(undefined)).toEqual({});
    expect(parseRetiredKeyList('')).toEqual({});
    expect(parseRetiredKeyList(`k0:${a}, k1:${b}`)).toEqual({ k0: a, k1: b });
    expect(() => parseRetiredKeyList('nokey')).toThrow(/id:base64key/);
    expect(() => parseRetiredKeyList(`k0:${a},k0:${b}`)).toThrow(/listed twice/);
  });

  it('fails closed when keys are not configured', () => {
    const protector = new UnconfiguredFieldProtector();
    expect(() => protector.protect('ABCDE1234F')).toThrow(/not configured/);
    expect(() => protector.reveal('v1:k1:a:b:c')).toThrow(/not configured/);
    expect(protector.mask('ABCDE1234F', 'PAN')).toBe('AB******4F');
  });
});

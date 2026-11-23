import { describe, expect, it } from 'vitest';
import { createFieldProtector } from '@taxsuite/security';
import { checkImportIdentity } from './import-identity';

const protector = createFieldProtector({
  encryptionKey: Buffer.alloc(32, 7),
  fingerprintKey: Buffer.alloc(32, 9),
});
const CLIENT_PAN = 'ABCDE1234F'; // synthetic
const fingerprint = protector.protect(CLIENT_PAN).fingerprint;

describe('import identity association', () => {
  it('matches the same PAN regardless of case and spacing', () => {
    expect(checkImportIdentity(protector, fingerprint, CLIENT_PAN)).toBe('MATCH');
    expect(checkImportIdentity(protector, fingerprint, ' abcde1234f ')).toBe('MATCH');
  });
  it('reports a different PAN as a mismatch', () => {
    expect(checkImportIdentity(protector, fingerprint, 'ABCDE1234G')).toBe('MISMATCH');
  });
  it('distinguishes absent, malformed and unregistered identifiers', () => {
    expect(checkImportIdentity(protector, fingerprint, undefined)).toBe('NOT_PROVIDED');
    expect(checkImportIdentity(protector, fingerprint, '')).toBe('NOT_PROVIDED');
    expect(checkImportIdentity(protector, fingerprint, 'XXXXX')).toBe('MALFORMED');
    expect(checkImportIdentity(protector, null, CLIENT_PAN)).toBe('CLIENT_HAS_NO_PAN');
  });
  it('returns only a status, never the identifier or fingerprint', () => {
    const outcome = checkImportIdentity(protector, fingerprint, CLIENT_PAN);
    expect(outcome).not.toContain(CLIENT_PAN);
    expect(outcome).not.toContain(fingerprint);
  });
});

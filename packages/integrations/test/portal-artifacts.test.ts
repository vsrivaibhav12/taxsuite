import { createCipheriv, pbkdf2Sync } from 'node:crypto';
import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import {
  PortalArtifactError,
  decryptAisJson,
  extractForm26asText,
  safePortalFilename,
  validatePortalDownload,
  verifyAisIdentity,
  verifyForm26asIdentity,
  verifyPrefillIdentity,
} from '../src/portal-artifacts';

const identity = {
  pan: 'ABCDE1234F',
  dateOfBirth: '1985-04-12',
  assessmentYear: '2026-27',
  financialYear: '2025-26',
};

function encryptedAis(root: unknown): Buffer {
  const iv = Buffer.alloc(16, 7);
  const salt = Buffer.alloc(16, 11);
  const key = pbkdf2Sync('abcde1234fGQ39%*g12041985', salt, 1000, 32, 'sha256');
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(root), 'utf8'), cipher.final()]);
  return Buffer.concat([
    Buffer.from(iv.toString('hex'), 'ascii'),
    Buffer.from(salt.toString('hex'), 'ascii'),
    Buffer.from(ciphertext.toString('base64'), 'utf8'),
  ]);
}

function aisRoot() {
  return {
    metadata: { loggedInPan: identity.pan },
    header: { columnLabel: ['Financial Year '], columnData: [identity.financialYear] },
    partB: { sections: [] },
  };
}

describe('portal artifact validation and transformation', () => {
  it('validates encrypted AIS JSON and decrypts it with the case identity', () => {
    const encrypted = encryptedAis(aisRoot());
    expect(() =>
      validatePortalDownload({ kind: 'AIS_JSON', filename: 'ais.json', bytes: encrypted }),
    ).not.toThrow();
    const decrypted = decryptAisJson(encrypted, identity);
    expect(() => verifyAisIdentity(decrypted, identity)).not.toThrow();
    expect(JSON.parse(decrypted.toString('utf8')).metadata.loggedInPan).toBe(identity.pan);
  });

  it('rejects an AIS file for another taxpayer without exposing the PAN in the error', () => {
    const encrypted = encryptedAis({
      ...aisRoot(),
      metadata: { loggedInPan: 'ZZZZZ9999Z' },
    });
    const decrypted = decryptAisJson(encrypted, identity);
    expect(() => verifyAisIdentity(decrypted, identity)).toThrowError(PortalArtifactError);
    try {
      verifyAisIdentity(decrypted, identity);
    } catch (error) {
      expect((error as Error).message).not.toContain('ZZZZZ9999Z');
      expect((error as PortalArtifactError).code).toBe('WRONG_CLIENT');
    }
  });

  it('verifies prefill identity and period', () => {
    const bytes = Buffer.from(
      JSON.stringify({ pan: identity.pan, assessmentYear: '2026-27', profile: {} }),
    );
    expect(() => verifyPrefillIdentity(bytes, identity)).not.toThrow();
    expect(() =>
      verifyPrefillIdentity(
        Buffer.from(JSON.stringify({ pan: identity.pan, assessmentYear: '2025-26' })),
        identity,
      ),
    ).toThrowError(/different assessment year/);
  });

  it('reads a 26AS text statement and safely extracts a single-entry ZIP', () => {
    const text = Buffer.from(
      `Permanent Account Number (PAN)^${identity.pan}\nAssessment Year^${identity.assessmentYear}\nPART-I ^ Details\n^ Sr. No. ^ Section\n^ 1 ^ 192`,
    );
    expect(() => verifyForm26asIdentity(text, identity)).not.toThrow();
    const zip = new AdmZip();
    zip.addFile('statement.txt', text);
    const extracted = extractForm26asText(zip.toBuffer(), identity);
    expect(extracted.toString('utf8')).toBe(text.toString('utf8'));
  });

  it('rejects unsafe ZIP shapes and wrong file signatures', () => {
    const zip = new AdmZip();
    zip.addFile('one.txt', Buffer.from('one'));
    zip.addFile('two.txt', Buffer.from('two'));
    expect(() => extractForm26asText(zip.toBuffer(), identity)).toThrowError(
      /exactly one statement/,
    );
    expect(() =>
      validatePortalDownload({
        kind: 'AIS_PDF',
        filename: 'ais.pdf',
        bytes: Buffer.from('not pdf'),
      }),
    ).toThrowError(/not a PDF/);
  });

  it('removes taxpayer-shaped identifiers and path separators from filenames', () => {
    const name = safePortalFilename('AIS_JSON', `../${identity.pan}-AIS.json`, '2026-27');
    expect(name).not.toContain(identity.pan);
    expect(name).not.toContain('/');
    expect(name).not.toContain('..');
  });
});

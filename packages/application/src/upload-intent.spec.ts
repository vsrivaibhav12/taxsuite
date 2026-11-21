import { describe, expect, it } from 'vitest';
import {
  UploadIntentError,
  assertIntentActive,
  buildObjectKey,
  createUploadIntent,
  verifyUploadedObject,
} from './upload-intent';

const FIRM = '11111111-1111-4111-8111-111111111111';
const CASE = '22222222-2222-4222-8222-222222222222';
const DOC = '33333333-3333-4333-8333-333333333333';
const SHA = 'a'.repeat(64);

function request(overrides: Record<string, unknown> = {}) {
  return {
    firmId: FIRM,
    caseId: CASE,
    documentId: DOC,
    documentType: 'FORM_16',
    originalFilename: 'form16.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1024,
    requestedAt: '2026-11-15T10:00:00Z',
    ...overrides,
  };
}

describe('upload intent', () => {
  it('builds a server-controlled key from identifiers and MIME type', () => {
    const intent = createUploadIntent(request());

    expect(intent.objectKey).toBe(`documents/${FIRM}/${CASE}/${DOC}.pdf`);
    expect(intent.expiresAt).toBe('2026-11-15T10:15:00.000Z');
    expect(intent.maxBytes).toBe(25 * 1024 * 1024);
    expect(Object.isFrozen(intent)).toBe(true);
  });

  it('never lets the filename influence the storage path', () => {
    const intent = createUploadIntent(
      request({ originalFilename: '../../etc/passwd.exe', mimeType: 'image/png' }),
    );

    expect(intent.objectKey.endsWith(`${DOC}.png`)).toBe(true);
    expect(intent.objectKey).not.toContain('..');
    expect(intent.originalFilename).toBe('passwd.exe');
  });

  it('rejects unsupported MIME types', () => {
    expect(() => createUploadIntent(request({ mimeType: 'application/x-msdownload' }))).toThrow(
      UploadIntentError,
    );
  });

  it('rejects invalid sizes', () => {
    expect(() => createUploadIntent(request({ fileSizeBytes: 0 }))).toThrow(/positive integer/);
    expect(() => createUploadIntent(request({ fileSizeBytes: 26 * 1024 * 1024 }))).toThrow(
      /limited to/,
    );
  });

  it('rejects malformed identifiers, document types, timestamps and TTLs', () => {
    expect(() => createUploadIntent(request({ firmId: 'not-a-uuid' }))).toThrow(/UUID/);
    expect(() => createUploadIntent(request({ documentType: 'form 16' }))).toThrow(/snake/);
    expect(() => createUploadIntent(request({ requestedAt: '15-11-2026' }))).toThrow(/ISO-8601/);
    expect(() => createUploadIntent(request({ ttlSeconds: 5 }))).toThrow(/ttlSeconds/);
  });

  it('rejects filenames that reduce to nothing usable', () => {
    expect(() => createUploadIntent(request({ originalFilename: '   ' }))).toThrow(
      /plain file name/,
    );
    expect(() => createUploadIntent(request({ originalFilename: 'dir/' }))).toThrow(
      /plain file name/,
    );
  });

  it('expires the intent at the boundary instant', () => {
    const intent = createUploadIntent(request());
    expect(() => assertIntentActive(intent, '2026-11-15T10:14:59Z')).not.toThrow();
    expect(() => assertIntentActive(intent, '2026-11-15T10:15:00Z')).toThrow(/expired/);
  });

  it('requires a different MIME type to use a different key', () => {
    expect(
      buildObjectKey({ firmId: FIRM, caseId: CASE, documentId: DOC, mimeType: 'text/csv' }),
    ).toBe(`documents/${FIRM}/${CASE}/${DOC}.csv`);
  });
});

describe('uploaded object verification', () => {
  const intent = createUploadIntent(request());
  const at = '2026-11-15T10:05:00Z';

  it('accepts a matching object and returns its hash and size', () => {
    expect(
      verifyUploadedObject(
        intent,
        { sizeBytes: 900, mimeType: 'application/pdf', sha256: SHA },
        at,
      ),
    ).toEqual({ sha256: SHA, sizeBytes: 900 });
  });

  it('rejects a MIME mismatch', () => {
    expect(() =>
      verifyUploadedObject(intent, { sizeBytes: 900, mimeType: 'text/csv', sha256: SHA }, at),
    ).toThrow(/expected application\/pdf/);
  });

  it('rejects oversized, empty and malformed objects', () => {
    expect(() =>
      verifyUploadedObject(
        intent,
        { sizeBytes: intent.maxBytes + 1, mimeType: 'application/pdf', sha256: SHA },
        at,
      ),
    ).toThrow(/limit is/);
    expect(() =>
      verifyUploadedObject(intent, { sizeBytes: 0, mimeType: 'application/pdf', sha256: SHA }, at),
    ).toThrow(/positive/);
    expect(() =>
      verifyUploadedObject(
        intent,
        { sizeBytes: 10, mimeType: 'application/pdf', sha256: 'xyz' },
        at,
      ),
    ).toThrow(/sha256/);
  });

  it('refuses uploads after expiry', () => {
    expect(() =>
      verifyUploadedObject(
        intent,
        { sizeBytes: 10, mimeType: 'application/pdf', sha256: SHA },
        '2026-11-15T10:20:00Z',
      ),
    ).toThrow(/expired/);
  });
});

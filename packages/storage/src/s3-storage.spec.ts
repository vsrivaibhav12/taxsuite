import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { S3StorageAdapter } from './s3-storage';

const sha256 = (value: Buffer): string => createHash('sha256').update(value).digest('hex');

function adapter(calls: Array<{ url: string; init: RequestInit }>) {
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  return new S3StorageAdapter(
    {
      endpoint: 'http://127.0.0.1:9000',
      region: 'us-east-1',
      bucket: 'taxsuite-documents',
      accessKeyId: 'minio',
      secretAccessKey: 'minio-secret',
      fetch: fetchImpl,
    },
    () => new Date('2026-11-21T10:00:00.000Z'),
  );
}

describe('S3StorageAdapter', () => {
  it('signs a path-style PUT with a deterministic SigV4 header', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const body = Buffer.from('bytes');
    await adapter(calls).putObject({
      key: 'documents/f/c/d.json',
      body,
      contentType: 'application/json',
      sha256: sha256(body),
    });

    const call = calls[0];
    expect(call?.url).toBe('http://127.0.0.1:9000/taxsuite-documents/documents/f/c/d.json');
    const headers = call?.init.headers as Record<string, string>;
    expect(headers['x-amz-content-sha256']).toBe(sha256(body));
    expect(headers['x-amz-date']).toBe('20261121T100000Z');
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=minio\/20261121\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it('returns null when HEAD reports a missing object', async () => {
    const fetchImpl = (async () => new Response(null, { status: 404 })) as typeof fetch;
    const storage = new S3StorageAdapter({
      endpoint: 'http://127.0.0.1:9000',
      region: 'us-east-1',
      bucket: 'taxsuite-documents',
      accessKeyId: 'minio',
      secretAccessKey: 'minio-secret',
      fetch: fetchImpl,
    });
    expect(await storage.headObject('documents/f/c/d.json')).toBeNull();
  });

  it('rejects a mismatched body hash before signing', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    await expect(
      adapter(calls).putObject({
        key: 'documents/f/c/d.json',
        body: Buffer.from('bytes'),
        contentType: 'application/json',
        sha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(/does not match/);
    expect(calls).toHaveLength(0);
  });
});

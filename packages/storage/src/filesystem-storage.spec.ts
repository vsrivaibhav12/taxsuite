import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FilesystemStorageAdapter } from './filesystem-storage';

const dirs: string[] = [];

async function adapter(): Promise<{ storage: FilesystemStorageAdapter; root: string }> {
  const root = await mkdtemp(path.join(tmpdir(), 'taxsuite-storage-'));
  dirs.push(root);
  return { storage: new FilesystemStorageAdapter(root), root };
}

const sha256 = (value: Buffer): string => createHash('sha256').update(value).digest('hex');

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('FilesystemStorageAdapter', () => {
  const key =
    'documents/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.json';

  it('stores, heads, reads and deletes an object with hash verification', async () => {
    const { storage, root } = await adapter();
    const body = Buffer.from('{"synthetic":true}', 'utf8');
    await storage.putObject({ key, body, contentType: 'application/json', sha256: sha256(body) });

    expect(await storage.headObject(key)).toEqual({
      key,
      sizeBytes: body.length,
      contentType: 'application/json',
    });
    const read = await storage.getObject(key);
    expect(read.body.equals(body)).toBe(true);
    expect(read.contentType).toBe('application/json');
    expect((await stat(path.join(root, ...key.split('/')))).isFile()).toBe(true);

    await storage.deleteObject(key);
    expect(await storage.headObject(key)).toBeNull();
  });

  it('rejects a body whose hash does not match', async () => {
    const { storage } = await adapter();
    await expect(
      storage.putObject({
        key,
        body: Buffer.from('bytes'),
        contentType: 'application/json',
        sha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(/does not match/);
  });

  it('detects tampering on read', async () => {
    const { storage, root } = await adapter();
    const body = Buffer.from('{"synthetic":true}', 'utf8');
    await storage.putObject({ key, body, contentType: 'application/json', sha256: sha256(body) });

    const filePath = path.join(root, ...key.split('/'));
    const metadata = JSON.parse(await readFile(`${filePath}.meta.json`, 'utf8')) as {
      sha256: string;
    };
    expect(metadata.sha256).toBe(sha256(body));
    await (await import('node:fs/promises')).writeFile(filePath, 'tampered');

    await expect(storage.getObject(key)).rejects.toThrow(/no longer matches/);
  });

  it('refuses keys that escape the sandbox', async () => {
    const { storage } = await adapter();
    for (const bad of [
      '../escape',
      'documents/../../escape',
      '/absolute',
      'documents\\x',
      'C:/x',
    ]) {
      await expect(storage.headObject(bad)).rejects.toThrow();
    }
  });
});

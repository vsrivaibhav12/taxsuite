import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ObjectStorage, PutObjectInput, StoredObjectHead } from '@taxsuite/application';

const SHA256 = /^[0-9a-f]{64}$/;

interface ObjectMetadata {
  sha256: string;
  contentType: string;
  sizeBytes: number;
}

/**
 * Development adapter that stores document bytes under a sandboxed directory.
 * Objects are addressed by server-generated keys only; a key that escapes the
 * root, or carries a drive/backslash, is rejected before any filesystem call.
 */
export class FilesystemStorageAdapter implements ObjectStorage {
  private readonly root: string;

  constructor(rootDirectory: string) {
    if (!rootDirectory.trim()) throw new Error('A storage root directory is required');
    this.root = path.resolve(rootDirectory);
  }

  private resolveKey(key: string): string {
    if (!key || key.length > 512 || key.includes('\u0000')) {
      throw new Error('Object key is not valid');
    }
    if (key.includes('\\') || key.includes(':') || key.startsWith('/')) {
      throw new Error('Object key must be a relative POSIX path');
    }
    const segments = key.split('/');
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      throw new Error('Object key must not contain empty, dot or parent segments');
    }
    const resolved = path.resolve(this.root, ...segments);
    if (!resolved.startsWith(this.root + path.sep)) {
      throw new Error('Object key escapes the storage root');
    }
    return resolved;
  }

  private metadataPath(filePath: string): string {
    return `${filePath}.meta.json`;
  }

  async putObject(input: PutObjectInput): Promise<void> {
    if (!SHA256.test(input.sha256)) throw new Error('putObject requires a lowercase SHA-256');
    const actual = createHash('sha256').update(input.body).digest('hex');
    if (actual !== input.sha256) {
      throw new Error('putObject body does not match the declared SHA-256');
    }
    const filePath = this.resolveKey(input.key);
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, input.body, { mode: 0o600 });
    await rename(temporary, filePath);
    const metadata: ObjectMetadata = {
      sha256: actual,
      contentType: input.contentType,
      sizeBytes: input.body.length,
    };
    await writeFile(this.metadataPath(filePath), JSON.stringify(metadata), { mode: 0o600 });
  }

  private async readMetadata(filePath: string): Promise<ObjectMetadata | null> {
    try {
      return JSON.parse(await readFile(this.metadataPath(filePath), 'utf8')) as ObjectMetadata;
    } catch {
      return null;
    }
  }

  async getObject(key: string): Promise<{ body: Buffer; sizeBytes: number; contentType?: string }> {
    const filePath = this.resolveKey(key);
    const body = await readFile(filePath);
    const metadata = await this.readMetadata(filePath);
    if (metadata) {
      const actual = createHash('sha256').update(body).digest('hex');
      if (actual !== metadata.sha256) {
        throw new Error(`Stored object ${key} no longer matches its recorded hash`);
      }
      return { body, sizeBytes: body.length, contentType: metadata.contentType };
    }
    return { body, sizeBytes: body.length };
  }

  async headObject(key: string): Promise<StoredObjectHead | null> {
    const filePath = this.resolveKey(key);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return null;
      const metadata = await this.readMetadata(filePath);
      return {
        key,
        sizeBytes: info.size,
        ...(metadata ? { contentType: metadata.contentType } : {}),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = this.resolveKey(key);
    await rm(filePath, { force: true });
    await rm(this.metadataPath(filePath), { force: true });
  }
}

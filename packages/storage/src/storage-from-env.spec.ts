import { describe, expect, it } from 'vitest';
import { FilesystemStorageAdapter } from './filesystem-storage';
import { S3StorageAdapter } from './s3-storage';
import { objectStorageFromEnv } from './storage-from-env';

describe('objectStorageFromEnv', () => {
  it('defaults to filesystem storage', () => {
    expect(objectStorageFromEnv({})).toBeInstanceOf(FilesystemStorageAdapter);
  });

  it('builds S3 storage only when every required variable is set', () => {
    const s3 = {
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_BUCKET: 'taxsuite-documents',
      S3_ACCESS_KEY_ID: 'synthetic-access-key',
      S3_SECRET_ACCESS_KEY: 'synthetic-secret-key',
    };
    expect(objectStorageFromEnv(s3)).toBeInstanceOf(S3StorageAdapter);
    expect(() => objectStorageFromEnv({ ...s3, S3_BUCKET: '' })).toThrow(/S3_BUCKET/);
  });

  it('rejects an unknown driver instead of falling back', () => {
    expect(() => objectStorageFromEnv({ STORAGE_DRIVER: 'ftp' })).toThrow(
      /Unsupported STORAGE_DRIVER "ftp"/,
    );
  });
});

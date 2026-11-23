import { ServiceError, type ObjectStorage } from '@taxsuite/application';
import { FilesystemStorageAdapter } from './filesystem-storage';
import { S3StorageAdapter } from './s3-storage';

/**
 * Single storage selection shared by the API and the worker, so both processes
 * always resolve the same driver, bucket and root from the same variables.
 * Misconfiguration fails closed with SERVICE_UNAVAILABLE.
 */
export function objectStorageFromEnv(env: NodeJS.ProcessEnv = process.env): ObjectStorage {
  const driver = env.STORAGE_DRIVER ?? 'filesystem';
  if (driver === 's3') {
    const endpoint = env.S3_ENDPOINT;
    const bucket = env.S3_BUCKET;
    const accessKeyId = env.S3_ACCESS_KEY_ID;
    const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'S3 storage requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY',
      );
    }
    return new S3StorageAdapter({
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
      region: env.S3_REGION ?? 'us-east-1',
      forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
      ...(env.S3_SESSION_TOKEN ? { sessionToken: env.S3_SESSION_TOKEN } : {}),
    });
  }
  if (driver !== 'filesystem') {
    throw new ServiceError('SERVICE_UNAVAILABLE', `Unsupported STORAGE_DRIVER "${driver}"`);
  }
  return new FilesystemStorageAdapter(env.STORAGE_ROOT ?? './var/document-store');
}

/**
 * Object-storage port. Tax data and document bytes never live in PostgreSQL;
 * only metadata and hashes do. The adapter may be MinIO/S3 or, in development,
 * a sandboxed filesystem directory.
 */
export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  sha256: string;
}

export interface StoredObjectHead {
  key: string;
  sizeBytes: number;
  contentType?: string;
}

export interface ObjectStorage {
  putObject(input: PutObjectInput): Promise<void>;
  getObject(key: string): Promise<{ body: Buffer; sizeBytes: number; contentType?: string }>;
  headObject(key: string): Promise<StoredObjectHead | null>;
  deleteObject(key: string): Promise<void>;
}

import type { UUID } from '@taxsuite/domain';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const DOCUMENT_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;
const MAX_FILENAME_LENGTH = 200;
const DEFAULT_TTL_SECONDS = 900;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 3600;

const MIB = 1024 * 1024;

interface AcceptedType {
  readonly extension: string;
  readonly maxBytes: number;
}

/** Client-declared MIME types the upload boundary accepts, with server-side limits. */
const ACCEPTED_TYPES: Readonly<Record<string, AcceptedType>> = Object.freeze({
  'application/pdf': { extension: 'pdf', maxBytes: 25 * MIB },
  'image/png': { extension: 'png', maxBytes: 10 * MIB },
  'image/jpeg': { extension: 'jpg', maxBytes: 10 * MIB },
  'text/csv': { extension: 'csv', maxBytes: 25 * MIB },
  'text/plain': { extension: 'txt', maxBytes: 25 * MIB },
  'application/zip': { extension: 'zip', maxBytes: 25 * MIB },
  'application/octet-stream': { extension: 'bin', maxBytes: 25 * MIB },
  'application/json': { extension: 'json', maxBytes: 10 * MIB },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    extension: 'xlsx',
    maxBytes: 25 * MIB,
  },
});

export interface UploadIntentRequest {
  firmId: UUID;
  caseId: UUID;
  /** Server-generated identifier; clients never choose storage paths. */
  documentId: UUID;
  documentType: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  requestedAt: string;
  ttlSeconds?: number;
}

export interface UploadIntent {
  documentId: UUID;
  objectKey: string;
  originalFilename: string;
  documentType: string;
  mimeType: string;
  maxBytes: number;
  expiresAt: string;
}

export interface UploadedObject {
  sizeBytes: number;
  mimeType: string;
  sha256: string;
}

export class UploadIntentError extends Error {
  constructor(
    readonly code:
      | 'INVALID_IDENTIFIER'
      | 'INVALID_DOCUMENT_TYPE'
      | 'INVALID_FILENAME'
      | 'UNSUPPORTED_MIME_TYPE'
      | 'INVALID_SIZE'
      | 'FILE_TOO_LARGE'
      | 'INVALID_TIMESTAMP'
      | 'INVALID_TTL'
      | 'INTENT_EXPIRED'
      | 'MIME_MISMATCH'
      | 'INVALID_SHA256',
    message: string,
  ) {
    super(message);
    this.name = 'UploadIntentError';
  }
}

function assertUuid(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new UploadIntentError('INVALID_IDENTIFIER', `${field} must be a UUID`);
  }
}

function parseInstant(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value)) {
    throw new UploadIntentError(
      'INVALID_TIMESTAMP',
      `${field} must be an ISO-8601 UTC timestamp (YYYY-MM-DDTHH:mm:ssZ)`,
    );
  }
  return parsed;
}

function sanitiseFilename(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? '';
  const cleaned = [...base]
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.length > MAX_FILENAME_LENGTH) {
    throw new UploadIntentError(
      'INVALID_FILENAME',
      'originalFilename must be a plain file name of 1-200 visible characters',
    );
  }
  return cleaned;
}

/**
 * Builds a server-controlled object key. The caller supplies only validated
 * identifiers, and the extension comes from the accepted MIME type, so a
 * filename can never influence the storage path.
 */
export function buildObjectKey(input: {
  firmId: UUID;
  caseId: UUID;
  documentId: UUID;
  mimeType: string;
}): string {
  assertUuid(input.firmId, 'firmId');
  assertUuid(input.caseId, 'caseId');
  assertUuid(input.documentId, 'documentId');
  const accepted = ACCEPTED_TYPES[input.mimeType];
  if (!accepted) {
    throw new UploadIntentError(
      'UNSUPPORTED_MIME_TYPE',
      `MIME type ${input.mimeType || '(empty)'} is not accepted`,
    );
  }
  return `documents/${input.firmId}/${input.caseId}/${input.documentId}.${accepted.extension}`;
}

export function createUploadIntent(request: UploadIntentRequest): UploadIntent {
  assertUuid(request.firmId, 'firmId');
  assertUuid(request.caseId, 'caseId');
  assertUuid(request.documentId, 'documentId');

  if (!DOCUMENT_TYPE_PATTERN.test(request.documentType)) {
    throw new UploadIntentError(
      'INVALID_DOCUMENT_TYPE',
      'documentType must be upper snake case, 2-40 characters (e.g. FORM_16)',
    );
  }

  const accepted = ACCEPTED_TYPES[request.mimeType];
  if (!accepted) {
    throw new UploadIntentError(
      'UNSUPPORTED_MIME_TYPE',
      `MIME type ${request.mimeType || '(empty)'} is not accepted`,
    );
  }

  if (!Number.isSafeInteger(request.fileSizeBytes) || request.fileSizeBytes <= 0) {
    throw new UploadIntentError('INVALID_SIZE', 'fileSizeBytes must be a positive integer');
  }
  if (request.fileSizeBytes > accepted.maxBytes) {
    throw new UploadIntentError(
      'FILE_TOO_LARGE',
      `${request.mimeType} uploads are limited to ${accepted.maxBytes} bytes`,
    );
  }

  const ttlSeconds = request.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds < MIN_TTL_SECONDS ||
    ttlSeconds > MAX_TTL_SECONDS
  ) {
    throw new UploadIntentError(
      'INVALID_TTL',
      `ttlSeconds must be an integer between ${MIN_TTL_SECONDS} and ${MAX_TTL_SECONDS}`,
    );
  }

  const requestedAtMs = parseInstant(request.requestedAt, 'requestedAt');

  return Object.freeze({
    documentId: request.documentId,
    objectKey: buildObjectKey(request),
    originalFilename: sanitiseFilename(request.originalFilename),
    documentType: request.documentType,
    mimeType: request.mimeType,
    maxBytes: accepted.maxBytes,
    expiresAt: new Date(requestedAtMs + ttlSeconds * 1000).toISOString(),
  });
}

export function assertIntentActive(intent: UploadIntent, at: string): void {
  if (parseInstant(at, 'at') >= Date.parse(intent.expiresAt)) {
    throw new UploadIntentError(
      'INTENT_EXPIRED',
      `Upload intent for document ${intent.documentId} expired at ${intent.expiresAt}`,
    );
  }
}

/**
 * Confirms that the object the client actually uploaded matches the intent.
 * The reported MIME type is still client-supplied; the ingestion run must
 * re-sniff content before extraction.
 */
export function verifyUploadedObject(
  intent: UploadIntent,
  object: UploadedObject,
  at: string,
): { sha256: string; sizeBytes: number } {
  assertIntentActive(intent, at);

  if (object.mimeType !== intent.mimeType) {
    throw new UploadIntentError(
      'MIME_MISMATCH',
      `Uploaded object is ${object.mimeType}, expected ${intent.mimeType}`,
    );
  }
  if (!Number.isSafeInteger(object.sizeBytes) || object.sizeBytes <= 0) {
    throw new UploadIntentError('INVALID_SIZE', 'Uploaded object size must be positive');
  }
  if (object.sizeBytes > intent.maxBytes) {
    throw new UploadIntentError(
      'FILE_TOO_LARGE',
      `Uploaded object is ${object.sizeBytes} bytes, limit is ${intent.maxBytes}`,
    );
  }
  if (!SHA256_PATTERN.test(object.sha256)) {
    throw new UploadIntentError('INVALID_SHA256', 'sha256 must be 64 lowercase hex characters');
  }

  return Object.freeze({ sha256: object.sha256, sizeBytes: object.sizeBytes });
}

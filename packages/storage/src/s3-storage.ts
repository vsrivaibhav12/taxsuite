import { createHash, createHmac } from 'node:crypto';
import type { ObjectStorage, PutObjectInput, StoredObjectHead } from '@taxsuite/application';

const SHA256 = /^[0-9a-f]{64}$/;

export interface S3StorageOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** MinIO uses path-style addressing; AWS virtual-host style is opt-in. */
  forcePathStyle?: boolean;
  fetch?: typeof fetch;
}

interface SignedRequest {
  url: string;
  headers: Record<string, string>;
}

function sha256Hex(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

/** RFC 3986 encoding: S3 canonical paths preserve '/', everything else is encoded. */
function encodeSegment(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalPath(bucket: string, key: string, pathStyle: boolean): string {
  const keyPath = key.split('/').map(encodeSegment).join('/');
  return pathStyle ? `/${encodeSegment(bucket)}/${keyPath}` : `/${keyPath}`;
}

function amzDates(now: Date): { long: string; short: string } {
  const long = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { long, short: long.slice(0, 8) };
}

/**
 * Minimal signed S3 client for the operations document storage needs. It does
 * not implement multipart uploads, listing, retries or credential refresh.
 */
export class S3StorageAdapter implements ObjectStorage {
  private readonly endpoint: URL;
  private readonly pathStyle: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(
    private readonly options: S3StorageOptions,
    now: () => Date = () => new Date(),
  ) {
    this.endpoint = new URL(options.endpoint);
    this.pathStyle = options.forcePathStyle ?? true;
    this.fetchImpl = options.fetch ?? fetch;
    this.now = now;
    if (!options.region || !options.bucket || !options.accessKeyId || !options.secretAccessKey) {
      throw new Error('S3 storage requires region, bucket and credentials');
    }
  }

  private sign(
    method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
    key: string,
    payloadHash: string,
    contentType?: string,
  ): SignedRequest {
    const { long, short } = amzDates(this.now());
    const host =
      this.pathStyle || this.endpoint.port === ''
        ? this.endpoint.host
        : `${this.endpoint.hostname}:${this.endpoint.port}`;
    const pathname = canonicalPath(this.options.bucket, key, this.pathStyle);

    const headers: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': long,
    };
    if (this.options.sessionToken) headers['x-amz-security-token'] = this.options.sessionToken;
    if (contentType) headers['content-type'] = contentType;

    const signedHeaderNames = Object.keys(headers).sort();
    const canonicalHeaders = signedHeaderNames
      .map((name) => `${name}:${headers[name]?.trim().replace(/\s+/g, ' ')}\n`)
      .join('');
    const signedHeaders = signedHeaderNames.join(';');
    const canonicalRequest = [
      method,
      pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const scope = `${short}/${this.options.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', long, scope, sha256Hex(canonicalRequest)].join('\n');

    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${this.options.secretAccessKey}`, short), this.options.region), 's3'),
      'aws4_request',
    );
    const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

    const outbound: Record<string, string> = { ...headers };
    delete outbound.host;
    outbound.authorization =
      `AWS4-HMAC-SHA256 Credential=${this.options.accessKeyId}/${scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    return {
      url: `${this.endpoint.protocol}//${host}${pathname}`,
      headers: outbound,
    };
  }

  private async send(
    method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
    key: string,
    options: { body?: Buffer; contentType?: string } = {},
  ): Promise<Response> {
    const payloadHash = options.body ? sha256Hex(options.body) : sha256Hex('');
    const signed = this.sign(method, key, payloadHash, options.contentType);
    return this.fetchImpl(signed.url, {
      method,
      headers: signed.headers,
      ...(options.body ? { body: options.body } : {}),
    });
  }

  private async fail(response: Response, operation: string, key: string): Promise<never> {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `S3 ${operation} ${key} failed with ${response.status} ${response.statusText}` +
        (detail ? `: ${detail.slice(0, 300)}` : ''),
    );
  }

  async putObject(input: PutObjectInput): Promise<void> {
    if (!SHA256.test(input.sha256)) throw new Error('putObject requires a lowercase SHA-256');
    if (sha256Hex(input.body) !== input.sha256) {
      throw new Error('putObject body does not match the declared SHA-256');
    }
    const response = await this.send('PUT', input.key, {
      body: input.body,
      contentType: input.contentType,
    });
    if (!response.ok) await this.fail(response, 'PUT', input.key);
  }

  async getObject(key: string): Promise<{ body: Buffer; sizeBytes: number; contentType?: string }> {
    const response = await this.send('GET', key);
    if (!response.ok) await this.fail(response, 'GET', key);
    const body = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('content-type') ?? undefined;
    return { body, sizeBytes: body.length, ...(contentType ? { contentType } : {}) };
  }

  async headObject(key: string): Promise<StoredObjectHead | null> {
    const response = await this.send('HEAD', key);
    if (response.status === 404) return null;
    if (!response.ok) await this.fail(response, 'HEAD', key);
    const length = Number(response.headers.get('content-length') ?? '0');
    const contentType = response.headers.get('content-type') ?? undefined;
    return {
      key,
      sizeBytes: Number.isFinite(length) ? length : 0,
      ...(contentType ? { contentType } : {}),
    };
  }

  async deleteObject(key: string): Promise<void> {
    const response = await this.send('DELETE', key);
    if (!response.ok && response.status !== 404) {
      await this.fail(response, 'DELETE', key);
    }
  }
}

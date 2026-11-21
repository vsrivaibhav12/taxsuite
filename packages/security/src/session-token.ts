import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function createOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex of a high-entropy token; the raw token is never persisted. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function constantTimeEqualHex(left: string, right: string): boolean {
  if (!/^[0-9a-f]+$/.test(left) || !/^[0-9a-f]+$/.test(right)) return false;
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PkcePair {
  verifier: string;
  challenge: string;
}

/** RFC 7636 S256: 43-character verifier, base64url SHA-256 challenge. */
export function createPkcePair(): PkcePair {
  const verifier = createOpaqueToken(32);
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge };
}

export function createOidcState(bytes = 32): { state: string; nonce: string } {
  return { state: createOpaqueToken(bytes), nonce: createOpaqueToken(bytes) };
}

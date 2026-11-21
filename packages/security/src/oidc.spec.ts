import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { OidcClient, OidcError } from './oidc';

const ISSUER = 'https://idp.example.test/realms/taxsuite';
const CLIENT_ID = 'taxsuite-api';
const REDIRECT_URI = 'https://taxsuite.internal/api/v1/auth/callback';
const NONCE = 'nonce-value-0001';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const DISCOVERY = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
  token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
  jwks_uri: `${ISSUER}/protocol/openid-connect/certs`,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createHarness() {
  const calls: string[] = [];
  const tokenRequests: string[] = [];
  const fetchImpl = vi.fn(async (input: unknown, init?: { body?: unknown }) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : String(input);
    calls.push(url);
    if (url === `${ISSUER}/.well-known/openid-configuration`) return jsonResponse(DISCOVERY);
    if (url === DISCOVERY.token_endpoint) {
      tokenRequests.push(init?.body ? String(init.body) : '');
      return jsonResponse({ id_token: 'signed-token', access_token: 'access', expires_in: 300 });
    }
    throw new Error(`unexpected request ${url}`);
  });
  const client = new OidcClient({
    issuer: ISSUER,
    clientId: CLIENT_ID,
    clientSecret: 'secret',
    redirectUri: REDIRECT_URI,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { client, calls, tokenRequests };
}

async function signIdToken(
  claims: Record<string, unknown> = {},
  audience = CLIENT_ID,
): Promise<string> {
  const { SignJWT } = await import('jose');
  return new SignJWT({ nonce: NONCE, amr: ['pwd', 'otp'], ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(ISSUER)
    .setAudience(audience)
    .setSubject('subject-1')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

describe('OidcClient', () => {
  it('caches the discovery document', async () => {
    const { client, calls } = createHarness();
    const first = await client.discover();
    const second = await client.discover();
    expect(first).toEqual(second);
    expect(calls.filter((url) => url.endsWith('/.well-known/openid-configuration'))).toHaveLength(
      1,
    );
    expect(first.issuer).toBe(ISSUER);
  });

  it('builds an authorization URL with PKCE S256 and state', async () => {
    const { client } = createHarness();
    const url = new URL(
      await client.authorizationUrl({
        state: 'state-1',
        nonce: NONCE,
        codeChallenge: 'challenge-1',
      }),
    );
    expect(url.origin + url.pathname).toBe(DISCOVERY.authorization_endpoint);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('nonce')).toBe(NONCE);
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('exchanges the code with PKCE and the client secret', async () => {
    const { client, tokenRequests } = createHarness();
    const tokens = await client.exchangeCode('auth-code', 'verifier-1');
    expect(tokens.idToken).toBe('signed-token');
    expect(tokens.expiresIn).toBe(300);

    const body = new URLSearchParams(tokenRequests[0] ?? '');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('auth-code');
    expect(body.get('code_verifier')).toBe('verifier-1');
    expect(body.get('client_id')).toBe(CLIENT_ID);
    expect(body.get('client_secret')).toBe('secret');
  });

  it('verifies the ID token and derives MFA from AMR', async () => {
    const { client } = createHarness();
    const identity = await client.verifyIdToken(await signIdToken(), NONCE, publicKey);
    expect(identity.subject).toBe('subject-1');
    expect(identity.issuer).toBe(ISSUER);
    expect(identity.mfaSatisfied).toBe(true);
  });

  it('treats a password-only token as single-factor', async () => {
    const { client } = createHarness();
    const identity = await client.verifyIdToken(
      await signIdToken({ amr: ['pwd'] }),
      NONCE,
      publicKey,
    );
    expect(identity.mfaSatisfied).toBe(false);
  });

  it('rejects a mismatched nonce', async () => {
    const { client } = createHarness();
    await expect(
      client.verifyIdToken(await signIdToken(), 'other-nonce', publicKey),
    ).rejects.toMatchObject({ code: 'NONCE_MISMATCH' });
  });

  it('rejects a token issued for another audience', async () => {
    const { client } = createHarness();
    const error = await client
      .verifyIdToken(await signIdToken({}, 'someone-else'), NONCE, publicKey)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OidcError);
    expect((error as OidcError).code).toBe('INVALID_ID_TOKEN');
  });
});

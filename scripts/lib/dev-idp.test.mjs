import assert from 'node:assert/strict';
import { createHash, randomBytes, verify as verifySignature } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createDevIdp } from './dev-idp.mjs';

const CLIENT_ID = 'taxsuite-web';
const REDIRECT_URI = 'http://127.0.0.1:3100/api/v1/auth/callback';

function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  };
}

async function startIdp(options = {}) {
  const idp = createDevIdp({ port: 0, clientId: CLIENT_ID, ...options });
  const { issuer } = await idp.listen();
  return { idp, issuer };
}

function authorizeUrl(issuer, { state, nonce, challenge }) {
  const url = new URL(`${issuer}/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url;
}

async function chooseAccount(issuer, state, account) {
  return fetch(`${issuer}/authorize/decision`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ state, account }),
  });
}

async function exchange(issuer, code, verifier) {
  return fetch(`${issuer}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
}

function decodePayload(idToken) {
  return JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
}

test('refuses to construct in production', () => {
  assert.throws(
    () => createDevIdp({ env: { NODE_ENV: 'production' }, port: 0 }),
    /NODE_ENV=production/,
  );
});

test('publishes discovery metadata and a single RS256 signing key', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const discovery = await (await fetch(`${issuer}/.well-known/openid-configuration`)).json();
    assert.equal(discovery.issuer, issuer);
    assert.equal(discovery.authorization_endpoint, `${issuer}/authorize`);
    assert.equal(discovery.token_endpoint, `${issuer}/token`);
    assert.deepEqual(discovery.code_challenge_methods_supported, ['S256']);

    const jwks = await (await fetch(`${issuer}/jwks`)).json();
    assert.equal(jwks.keys.length, 1);
    assert.equal(jwks.keys[0].alg, 'RS256');
    assert.equal(jwks.keys[0].use, 'sig');
    assert.equal(typeof jwks.keys[0].kid, 'string');
  } finally {
    await idp.close();
  }
});

test('issues a verifiable ID token with issuer, audience, nonce and expiry', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');

    const authorize = await fetch(authorizeUrl(issuer, { state, nonce, challenge }));
    assert.equal(authorize.status, 200);
    assert.match(await authorize.text(), /Dev Reviewer/);

    const decision = await chooseAccount(issuer, state, 'dev-reviewer');
    assert.equal(decision.status, 302);
    const location = new URL(decision.headers.get('location'));
    assert.equal(location.searchParams.get('state'), state);
    const code = location.searchParams.get('code');
    assert.ok(code);

    const tokenResponse = await exchange(issuer, code, verifier);
    assert.equal(tokenResponse.status, 200);
    const body = await tokenResponse.json();
    assert.equal(typeof body.id_token, 'string');

    const [header, payload, signature] = body.id_token.split('.');
    const valid = verifySignature(
      'RSA-SHA256',
      Buffer.from(`${header}.${payload}`),
      idp.exporter(),
      Buffer.from(signature, 'base64url'),
    );
    assert.equal(valid, true);

    const claims = decodePayload(body.id_token);
    assert.equal(claims.iss, issuer);
    assert.equal(claims.aud, CLIENT_ID);
    assert.equal(claims.sub, 'dev-reviewer');
    assert.equal(claims.nonce, nonce);
    assert.deepEqual(claims.amr, ['pwd', 'otp']);
    assert.ok(claims.exp > claims.iat);
    assert.equal(typeof claims.auth_time, 'number');
  } finally {
    await idp.close();
  }
});

test('permits the allowlisted callback origin in the picker form-action policy', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { challenge } = pkcePair();
    const response = await fetch(
      authorizeUrl(issuer, {
        state: randomBytes(16).toString('base64url'),
        nonce: randomBytes(32).toString('base64url'),
        challenge,
      }),
    );
    assert.equal(response.status, 200);
    // Chrome applies form-action to the redirect target, so a policy that only
    // allows 'self' blocks every browser sign-in.
    const policy = response.headers.get('content-security-policy') ?? '';
    assert.match(policy, /form-action 'self' /);
    assert.match(policy, /http:\/\/127\.0\.0\.1:3100/);
  } finally {
    await idp.close();
  }
});

test('denied sign-in redirects with access_denied and no code', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    await fetch(authorizeUrl(issuer, { state, nonce, challenge }));

    const decision = await chooseAccount(issuer, state, '__deny__');
    assert.equal(decision.status, 302);
    const location = new URL(decision.headers.get('location'));
    assert.equal(location.searchParams.get('error'), 'access_denied');
    assert.equal(location.searchParams.get('code'), null);

    const token = await exchange(issuer, 'unused', verifier);
    assert.equal(token.status, 400);
  } finally {
    await idp.close();
  }
});

test('rejects redirect URIs outside the allowlist without redirecting', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { challenge } = pkcePair();
    const url = authorizeUrl(issuer, {
      state: randomBytes(16).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'),
      challenge,
    });
    url.searchParams.set('redirect_uri', 'https://attacker.example/callback');

    const response = await fetch(url, { redirect: 'manual' });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('location'), null);
    assert.match(await response.text(), /not allowlisted/);
  } finally {
    await idp.close();
  }
});

test('rejects plain PKCE and duplicate states', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const plain = authorizeUrl(issuer, { state, nonce, challenge });
    plain.searchParams.set('code_challenge_method', 'plain');
    assert.equal((await fetch(plain)).status, 400);

    assert.equal((await fetch(authorizeUrl(issuer, { state, nonce, challenge }))).status, 200);
    assert.equal((await fetch(authorizeUrl(issuer, { state, nonce, challenge }))).status, 400);
  } finally {
    await idp.close();
  }
});

test('fails PKCE until the correct verifier is used, then consumes the code', async () => {
  const { idp, issuer } = await startIdp();
  try {
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    await fetch(authorizeUrl(issuer, { state, nonce, challenge }));
    const decision = await chooseAccount(issuer, state, 'dev-preparer');
    const code = new URL(decision.headers.get('location')).searchParams.get('code');
    assert.ok(code);

    const wrong = await exchange(issuer, code, pkcePair().verifier);
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.json()).error, 'invalid_grant');

    const correct = await exchange(issuer, code, verifier);
    assert.equal(correct.status, 200);

    const replay = await exchange(issuer, code, verifier);
    assert.equal(replay.status, 400);
    assert.equal((await replay.json()).error, 'invalid_grant');
  } finally {
    await idp.close();
  }
});

test('expires authorization codes', async () => {
  const { idp, issuer } = await startIdp({ codeTtlMs: 5 });
  try {
    const { verifier, challenge } = pkcePair();
    const state = randomBytes(16).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    await fetch(authorizeUrl(issuer, { state, nonce, challenge }));
    const decision = await chooseAccount(issuer, state, 'dev-preparer');
    const code = new URL(decision.headers.get('location')).searchParams.get('code');
    await delay(20);
    const response = await exchange(issuer, code, verifier);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'invalid_grant');
  } finally {
    await idp.close();
  }
});

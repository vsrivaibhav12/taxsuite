import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
  timingSafeEqual,
} from 'node:crypto';
import { createServer } from 'node:http';

/**
 * Loopback-only OpenID provider for local development.
 *
 * It exists so the production authorization-code flow (PKCE, state/nonce,
 * ID-token verification, server-side sessions) can be exercised in a browser
 * without Keycloak. It is not a production component: construction throws when
 * NODE_ENV=production, and the CLI additionally requires DEV_IDP_ENABLED=true.
 */

export const DEFAULT_DEV_ACCOUNTS = Object.freeze([
  {
    key: 'dev-preparer',
    subject: 'dev-preparer',
    email: 'dev-preparer@dev.taxsuite.test',
    name: 'Dev Preparer',
    role: 'TAX_PREPARER',
    amr: ['pwd', 'otp'],
  },
  {
    key: 'dev-reviewer',
    subject: 'dev-reviewer',
    email: 'dev-reviewer@dev.taxsuite.test',
    name: 'Dev Reviewer',
    role: 'REVIEWER',
    amr: ['pwd', 'otp'],
  },
  {
    key: 'dev-reviewer-no-mfa',
    subject: 'dev-reviewer-no-mfa',
    email: 'dev-reviewer-no-mfa@dev.taxsuite.test',
    name: 'Dev Reviewer (no MFA)',
    role: 'REVIEWER',
    amr: ['pwd'],
  },
  {
    key: 'dev-partner',
    subject: 'dev-partner',
    email: 'dev-partner@dev.taxsuite.test',
    name: 'Dev Partner',
    role: 'PARTNER',
    amr: ['pwd', 'otp'],
  },
  {
    key: 'dev-admin',
    subject: 'dev-admin',
    email: 'dev-admin@dev.taxsuite.test',
    name: 'Dev Administrator',
    role: 'ADMIN',
    amr: ['pwd', 'otp'],
  },
  {
    key: 'dev-auditor',
    subject: 'dev-auditor',
    email: 'dev-auditor@dev.taxsuite.test',
    name: 'Dev Auditor',
    role: 'AUDITOR',
    amr: ['pwd', 'otp'],
  },
]);

export const DEFAULT_DEV_REDIRECT_URIS = Object.freeze([
  'http://127.0.0.1:3000/api/v1/auth/callback',
  'http://127.0.0.1:3100/api/v1/auth/callback',
]);

const PKCE_VALUE = /^[A-Za-z0-9\-._~]{43,128}$/;
const MAX_PENDING = 500;
const MAX_CODES = 500;

export function assertDevEnvironment(env = process.env) {
  if (env.NODE_ENV === 'production') {
    throw new Error('The development OIDC provider cannot start with NODE_ENV=production');
  }
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function challengeFor(verifier) {
  return createHash('sha256').update(verifier).digest('base64url');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function json(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(payload);
}

function html(response, status, body, formAction = "'self'") {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}`,
  });
  response.end(body);
}

async function readForm(request) {
  if (
    !String(request.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')
  ) {
    throw new Error('Expected application/x-www-form-urlencoded');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new Error('Request body is too large');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function addBounded(map, key, value, limit) {
  if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

export function createDevIdp(options = {}) {
  const env = options.env ?? process.env;
  assertDevEnvironment(env);

  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4000;
  const clientId = options.clientId ?? 'taxsuite-web';
  const redirectUris = [...(options.redirectUris ?? DEFAULT_DEV_REDIRECT_URIS)];
  // Chrome applies form-action to the redirect target of a form POST, so the
  // allowlisted client callbacks must be permitted alongside the provider itself.
  const formAction = ["'self'", ...new Set(redirectUris.map((uri) => new URL(uri).origin))].join(
    ' ',
  );
  const sendHtml = (response, status, body) => html(response, status, body, formAction);
  const accounts = [...(options.accounts ?? DEFAULT_DEV_ACCOUNTS)];
  const codeTtlMs = options.codeTtlMs ?? 60_000;
  const pendingTtlMs = options.pendingTtlMs ?? 600_000;
  const tokenTtlSeconds = options.tokenTtlSeconds ?? 300;
  const now = options.now ?? Date.now;

  let issuer = options.issuer ? options.issuer.replace(/\/+$/, '') : null;
  const pending = new Map();
  const codes = new Map();
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = randomUUID();
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };

  function currentIssuer() {
    if (!issuer) throw new Error('The development OIDC issuer is not known before listen()');
    return issuer;
  }

  function issueIdToken(account, nonce) {
    const issuedAt = Math.floor(now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT', kid };
    const payload = {
      iss: currentIssuer(),
      aud: clientId,
      sub: account.subject,
      email: account.email,
      name: account.name,
      nonce,
      amr: account.amr,
      auth_time: issuedAt,
      iat: issuedAt,
      exp: issuedAt + tokenTtlSeconds,
      jti: randomUUID(),
    };
    const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
    const signature = sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
    return `${signingInput}.${base64url(signature)}`;
  }

  function sweep() {
    const at = now();
    for (const [key, value] of pending) if (value.expiresAt <= at) pending.delete(key);
    for (const [key, value] of codes) if (value.expiresAt <= at) codes.delete(key);
  }

  function discovery() {
    const base = currentIssuer();
    return {
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      jwks_uri: `${base}/jwks`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    };
  }

  function authorizePage(request) {
    const base = currentIssuer();
    const params = new URL(request.url ?? '/', base).searchParams;
    const redirectUri = params.get('redirect_uri') ?? '';
    const state = params.get('state') ?? '';
    const client = params.get('client_id') ?? '';
    const challenge = params.get('code_challenge') ?? '';

    if (params.get('response_type') !== 'code') return { error: 'response_type must be code' };
    if (client !== clientId) return { error: 'Unknown client_id' };
    if (!redirectUris.includes(redirectUri)) return { error: 'redirect_uri is not allowlisted' };
    if (params.get('code_challenge_method') !== 'S256') {
      return { error: 'code_challenge_method must be S256' };
    }
    if (!PKCE_VALUE.test(challenge)) return { error: 'code_challenge is invalid' };
    if (!PKCE_VALUE.test(params.get('nonce') ?? '')) return { error: 'nonce is invalid' };
    if (!state || state.length > 512) return { error: 'state is invalid' };
    const scope = params.get('scope') ?? '';
    if (!scope.split(/\s+/).includes('openid')) return { error: 'scope must include openid' };
    if (pending.has(state)) return { error: 'state was already used' };

    sweep();
    addBounded(
      pending,
      state,
      {
        redirectUri,
        nonce: params.get('nonce') ?? '',
        codeChallenge: challenge,
        expiresAt: now() + pendingTtlMs,
      },
      MAX_PENDING,
    );
    return { state, redirectUri };
  }

  function renderAuthorize(state) {
    const buttons = accounts
      .map(
        (account) =>
          `<button name="account" value="${escapeHtml(account.key)}" type="submit">` +
          `Sign in as ${escapeHtml(account.name)} <span>${escapeHtml(account.role)}</span></button>`,
      )
      .join('');
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SVMD TaxSuite development sign-in</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:4rem auto;padding:0 1rem}
button{display:block;width:100%;margin:.4rem 0;padding:.6rem;text-align:left;font:inherit;cursor:pointer}
span{color:#555;font-size:.85em}small{color:#8a4b08}</style></head>
<body><h1>Development sign-in</h1>
<small>Local development only. Synthetic identities; never use client data.</small>
<form method="post" action="/authorize/decision">
<input type="hidden" name="state" value="${escapeHtml(state)}">
${buttons}
<button name="account" value="__deny__" type="submit">Deny sign-in</button>
</form></body></html>`;
  }

  async function handle(request, response) {
    const base = currentIssuer();
    const url = new URL(request.url ?? '/', base);
    const route = `${request.method ?? 'GET'} ${url.pathname}`;

    if (route === 'GET /.well-known/openid-configuration') return json(response, 200, discovery());
    if (route === 'GET /jwks') return json(response, 200, { keys: [publicJwk] });
    if (route === 'GET /healthz') return json(response, 200, { status: 'ok' });

    if (route === 'GET /authorize') {
      const result = authorizePage(request);
      if ('error' in result) return sendHtml(response, 400, `<p>${escapeHtml(result.error)}</p>`);
      return sendHtml(response, 200, renderAuthorize(result.state));
    }

    if (route === 'POST /authorize/decision') {
      let form;
      try {
        form = await readForm(request);
      } catch (error) {
        return sendHtml(response, 400, `<p>${escapeHtml(error.message)}</p>`);
      }
      const state = form.get('state') ?? '';
      const accountKey = form.get('account') ?? '';
      const requestPending = pending.get(state);
      if (!requestPending || requestPending.expiresAt <= now()) {
        pending.delete(state);
        return sendHtml(
          response,
          400,
          '<p>This sign-in request has expired. Return to the application.</p>',
        );
      }
      pending.delete(state);

      const redirect = new URL(requestPending.redirectUri);
      redirect.searchParams.set('state', state);
      if (accountKey === '__deny__') {
        redirect.searchParams.set('error', 'access_denied');
        response.writeHead(302, { location: redirect.toString(), 'cache-control': 'no-store' });
        return response.end();
      }
      const account = accounts.find((candidate) => candidate.key === accountKey);
      if (!account) return sendHtml(response, 400, '<p>Unknown development account.</p>');

      sweep();
      const code = randomBytes(24).toString('base64url');
      addBounded(
        codes,
        code,
        {
          subject: account.subject,
          nonce: requestPending.nonce,
          codeChallenge: requestPending.codeChallenge,
          redirectUri: requestPending.redirectUri,
          expiresAt: now() + codeTtlMs,
        },
        MAX_CODES,
      );
      redirect.searchParams.set('code', code);
      response.writeHead(302, { location: redirect.toString(), 'cache-control': 'no-store' });
      return response.end();
    }

    if (route === 'POST /token') {
      let form;
      try {
        form = await readForm(request);
      } catch (error) {
        return json(response, 400, { error: 'invalid_request', error_description: error.message });
      }
      if (form.get('grant_type') !== 'authorization_code') {
        return json(response, 400, { error: 'unsupported_grant_type' });
      }
      const code = form.get('code') ?? '';
      const entry = codes.get(code);
      if (!entry || entry.expiresAt <= now()) {
        codes.delete(code);
        return json(response, 400, { error: 'invalid_grant' });
      }
      if (form.get('client_id') !== clientId || form.get('redirect_uri') !== entry.redirectUri) {
        return json(response, 400, { error: 'invalid_grant' });
      }
      const verifier = form.get('code_verifier') ?? '';
      if (!PKCE_VALUE.test(verifier) || !safeEqual(challengeFor(verifier), entry.codeChallenge)) {
        return json(response, 400, {
          error: 'invalid_grant',
          error_description: 'PKCE verification failed',
        });
      }
      const account = accounts.find((candidate) => candidate.subject === entry.subject);
      if (!account) {
        codes.delete(code);
        return json(response, 400, { error: 'invalid_grant' });
      }
      codes.delete(code);
      return json(response, 200, {
        token_type: 'Bearer',
        expires_in: tokenTtlSeconds,
        id_token: issueIdToken(account, entry.nonce),
      });
    }

    return sendHtml(response, 404, '<p>Not found</p>');
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (!response.headersSent) {
        json(response, 500, { error: 'server_error', error_description: error.message });
      } else {
        response.end();
      }
    });
  });

  return {
    accounts,
    clientId,
    redirectUris,
    async listen() {
      if (!server.listening) {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(port, host, resolve);
        });
      }
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('The IdP has no TCP address');
      issuer ??= `http://${host}:${address.port}`;
      return { issuer: currentIssuer(), url: new URL(currentIssuer()) };
    },
    exporter() {
      return publicKey.export({ format: 'pem', type: 'spki' }).toString();
    },
    async close() {
      if (!server.listening) return;
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

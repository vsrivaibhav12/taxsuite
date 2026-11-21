import type { JWTPayload, JWTVerifyGetKey, KeyInput } from 'jose' with {
  'resolution-mode': 'import',
};

// The dynamic-import type is required to load the ESM-only jose package from CommonJS.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
type JoseModule = typeof import('jose', { with: { 'resolution-mode': 'import' } });

let joseModule: Promise<JoseModule> | undefined;

/** jose is ESM-only; this package is CommonJS, so load it dynamically once. */
function loadJose(): Promise<JoseModule> {
  joseModule ??= import('jose');
  return joseModule;
}

export interface OidcSettings {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  scopes?: readonly string[];
  /** AMR/ACR values that prove a second factor. Keycloak emits `otp`/`webauthn`. */
  mfaAmrValues?: readonly string[];
  clockToleranceSeconds?: number;
  fetchImpl?: typeof fetch;
}

export interface OidcDiscovery {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
}

export interface OidcTokens {
  idToken: string;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
}

export interface OidcIdentity {
  issuer: string;
  subject: string;
  email?: string;
  name?: string;
  mfaSatisfied: boolean;
  claims: JWTPayload;
}

export type OidcErrorCode =
  | 'DISCOVERY_FAILED'
  | 'TOKEN_EXCHANGE_FAILED'
  | 'INVALID_ID_TOKEN'
  | 'NONCE_MISMATCH'
  | 'NOT_CONFIGURED';

export class OidcError extends Error {
  constructor(
    readonly code: OidcErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OidcError';
  }
}

const DISCOVERY_TTL_MS = 60 * 60 * 1000;

function normaliseIssuer(issuer: string): string {
  return issuer.replace(/\/+$/, '');
}

/**
 * Provider-independent OIDC authorization-code client with PKCE. The caller
 * supplies state/nonce/verifier so login attempts can be stored and checked
 * server-side; this class never persists anything.
 */
export class OidcClient {
  private discovery?: { value: OidcDiscovery; fetchedAt: number };
  private jwks?: JWTVerifyGetKey;
  private readonly settings: Required<
    Pick<
      OidcSettings,
      'issuer' | 'clientId' | 'redirectUri' | 'scopes' | 'mfaAmrValues' | 'clockToleranceSeconds'
    >
  > &
    Pick<OidcSettings, 'clientSecret' | 'fetchImpl'>;

  constructor(settings: OidcSettings) {
    this.settings = {
      ...settings,
      issuer: normaliseIssuer(settings.issuer),
      scopes: settings.scopes ?? ['openid', 'profile', 'email'],
      mfaAmrValues: settings.mfaAmrValues ?? ['otp', 'webauthn', 'mfa'],
      clockToleranceSeconds: settings.clockToleranceSeconds ?? 30,
    };
  }

  private fetch(): typeof fetch {
    return this.settings.fetchImpl ?? fetch;
  }

  async discover(): Promise<OidcDiscovery> {
    const now = Date.now();
    if (this.discovery && now - this.discovery.fetchedAt < DISCOVERY_TTL_MS) {
      return this.discovery.value;
    }
    let response: Response;
    try {
      response = await this.fetch()(`${this.settings.issuer}/.well-known/openid-configuration`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
    } catch (error) {
      throw new OidcError(
        'DISCOVERY_FAILED',
        `OIDC discovery failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      throw new OidcError('DISCOVERY_FAILED', `OIDC discovery returned HTTP ${response.status}`);
    }
    const body = (await response.json()) as Record<string, unknown>;
    const issuer = typeof body.issuer === 'string' ? normaliseIssuer(body.issuer) : '';
    const authorizationEndpoint = body.authorization_endpoint;
    const tokenEndpoint = body.token_endpoint;
    const jwksUri = body.jwks_uri;
    if (
      issuer !== this.settings.issuer ||
      typeof authorizationEndpoint !== 'string' ||
      typeof tokenEndpoint !== 'string' ||
      typeof jwksUri !== 'string'
    ) {
      throw new OidcError(
        'DISCOVERY_FAILED',
        'OIDC discovery document is incomplete or issuer-mismatched',
      );
    }
    const value: OidcDiscovery = { issuer, authorizationEndpoint, tokenEndpoint, jwksUri };
    this.discovery = { value, fetchedAt: now };
    return value;
  }

  async authorizationUrl(input: {
    state: string;
    nonce: string;
    codeChallenge: string;
    prompt?: string;
  }): Promise<string> {
    const discovery = await this.discover();
    const url = new URL(discovery.authorizationEndpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.settings.clientId);
    url.searchParams.set('redirect_uri', this.settings.redirectUri);
    url.searchParams.set('scope', this.settings.scopes.join(' '));
    url.searchParams.set('state', input.state);
    url.searchParams.set('nonce', input.nonce);
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    if (input.prompt) url.searchParams.set('prompt', input.prompt);
    return url.toString();
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<OidcTokens> {
    const discovery = await this.discover();
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.settings.redirectUri,
      client_id: this.settings.clientId,
      code_verifier: codeVerifier,
    });
    if (this.settings.clientSecret) body.set('client_secret', this.settings.clientSecret);

    let response: Response;
    try {
      response = await this.fetch()(discovery.tokenEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
    } catch (error) {
      throw new OidcError(
        'TOKEN_EXCHANGE_FAILED',
        `OIDC token exchange failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      throw new OidcError(
        'TOKEN_EXCHANGE_FAILED',
        `OIDC token endpoint returned HTTP ${response.status}`,
      );
    }
    const tokens = (await response.json()) as Record<string, unknown>;
    if (typeof tokens.id_token !== 'string') {
      throw new OidcError('TOKEN_EXCHANGE_FAILED', 'OIDC token response has no id_token');
    }
    return {
      idToken: tokens.id_token,
      ...(typeof tokens.access_token === 'string' ? { accessToken: tokens.access_token } : {}),
      ...(typeof tokens.refresh_token === 'string' ? { refreshToken: tokens.refresh_token } : {}),
      ...(typeof tokens.expires_in === 'number' ? { expiresIn: tokens.expires_in } : {}),
    };
  }

  /**
   * Verifies signature, issuer, audience, expiry and nonce. Pass `verificationKey`
   * in tests (or offline verification); otherwise the discovered JWKS is used.
   */
  async verifyIdToken(
    idToken: string,
    expectedNonce: string,
    verificationKey?: KeyInput,
  ): Promise<OidcIdentity> {
    const { createRemoteJWKSet, jwtVerify } = await loadJose();
    let key: KeyInput | JWTVerifyGetKey | undefined = verificationKey;
    if (!key) {
      const discovery = await this.discover();
      this.jwks ??= createRemoteJWKSet(new URL(discovery.jwksUri));
      key = this.jwks;
    }
    if (!key) throw new OidcError('INVALID_ID_TOKEN', 'No verification key is available');

    let payload: JWTPayload;
    try {
      const result = await jwtVerify(idToken, key, {
        issuer: this.settings.issuer,
        audience: this.settings.clientId,
        clockTolerance: this.settings.clockToleranceSeconds,
      });
      payload = result.payload;
    } catch (error) {
      throw new OidcError(
        'INVALID_ID_TOKEN',
        `ID token verification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (payload.nonce !== expectedNonce) {
      throw new OidcError('NONCE_MISMATCH', 'ID token nonce does not match the login attempt');
    }
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new OidcError('INVALID_ID_TOKEN', 'ID token has no subject');
    }

    return {
      issuer: this.settings.issuer,
      subject: payload.sub,
      ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
      ...(typeof payload.name === 'string' ? { name: payload.name } : {}),
      mfaSatisfied: this.mfaFromClaims(payload),
      claims: payload,
    };
  }

  private mfaFromClaims(payload: JWTPayload): boolean {
    const allowed = this.settings.mfaAmrValues.map((value) => value.toLowerCase());
    const amr = payload.amr;
    if (Array.isArray(amr) && amr.some((value) => allowed.includes(String(value).toLowerCase()))) {
      return true;
    }
    const acr = payload.acr;
    return typeof acr === 'string' && allowed.includes(acr.toLowerCase());
  }
}

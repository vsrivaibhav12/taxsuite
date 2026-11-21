import { ServiceError, type EstablishedSession, type SessionService } from '@taxsuite/application';
import {
  OidcError,
  createOidcState,
  createPkcePair,
  type OidcClient,
  type OidcIdentity,
} from '@taxsuite/security';
import type { LoginAttemptStore } from './login-attempts.js';

export interface LoginRedirect {
  url: string;
  state: string;
}

export interface CompletedLogin extends EstablishedSession {
  redirectTo: string;
  expiresIn: number;
}

function safeReturnTo(value: string | undefined): string {
  if (!value) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}

/**
 * Authorization-code flow orchestration. Provider-specific details live in
 * OidcClient; this class owns attempt lifetime, identity binding and the
 * server-side session. Unknown subjects are never auto-provisioned.
 */
export class AuthService {
  constructor(
    private readonly oidc: OidcClient | null,
    private readonly sessions: SessionService,
    private readonly attempts: LoginAttemptStore,
    private readonly realm: string,
  ) {}

  get configured(): boolean {
    return this.oidc !== null;
  }

  async startLogin(input: { returnTo?: string }): Promise<LoginRedirect> {
    const oidc = this.requireClient();
    const { state, nonce } = createOidcState();
    const pkce = createPkcePair();
    await this.attempts.put({
      state,
      nonce,
      codeVerifier: pkce.verifier,
      returnTo: safeReturnTo(input.returnTo),
    });
    const url = await oidc.authorizationUrl({ state, nonce, codeChallenge: pkce.challenge });
    return { url, state };
  }

  async completeLogin(input: { code: string; state: string }): Promise<CompletedLogin> {
    const oidc = this.requireClient();
    const attempt = await this.attempts.consume(input.state);
    if (!attempt) {
      throw new ServiceError('UNAUTHENTICATED', 'The login attempt is missing or has expired');
    }

    let identity: OidcIdentity;
    try {
      const tokens = await oidc.exchangeCode(input.code, attempt.codeVerifier);
      identity = await oidc.verifyIdToken(tokens.idToken, attempt.nonce);
    } catch (error) {
      if (error instanceof OidcError) {
        if (error.code === 'DISCOVERY_FAILED' || error.code === 'TOKEN_EXCHANGE_FAILED') {
          throw new ServiceError('SERVICE_UNAVAILABLE', 'The identity provider is unavailable');
        }
        throw new ServiceError('UNAUTHENTICATED', 'Sign-in could not be verified');
      }
      throw error;
    }

    const established = await this.sessions.establish({
      realm: this.realm,
      subject: identity.subject,
      mfaSatisfied: identity.mfaSatisfied,
    });

    return {
      ...established,
      redirectTo: attempt.returnTo,
      expiresIn: this.sessions.ttlSeconds,
    };
  }

  async logout(token: string | undefined): Promise<boolean> {
    return this.sessions.revoke(token ?? '');
  }

  private requireClient(): OidcClient {
    if (!this.oidc) {
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'Single sign-on is not configured; set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_REDIRECT_URI',
      );
    }
    return this.oidc;
  }
}

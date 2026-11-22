import type { SessionPolicy } from '@taxsuite/application';
import type { OidcSettings } from '@taxsuite/security';

export interface AuthSettings {
  sessionCookieName: string;
  csrfCookieName: string;
  csrfHeaderName: string;
  loginStateCookieName: string;
  secureCookies: boolean;
  allowBearerToken: boolean;
  /** Where a provider-denied login is sent; unset keeps the API's JSON error. */
  loginUrl?: string;
}

function loginUrlEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('LOGIN_PAGE_URL must be an absolute http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('LOGIN_PAGE_URL must be an absolute http(s) URL');
  }
  return parsed.toString();
}

function booleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function intEnv(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

export function loadAuthSettings(): AuthSettings {
  const loginUrl = loginUrlEnv(process.env.LOGIN_PAGE_URL);
  return {
    sessionCookieName: process.env.SESSION_COOKIE_NAME ?? 'taxsuite_session',
    csrfCookieName: process.env.CSRF_COOKIE_NAME ?? 'taxsuite_csrf',
    csrfHeaderName: (process.env.CSRF_HEADER_NAME ?? 'x-csrf-token').toLowerCase(),
    loginStateCookieName: process.env.LOGIN_STATE_COOKIE_NAME ?? 'taxsuite_login',
    // Office-hosted deployments terminate HTTPS; plain HTTP is only for local dev.
    secureCookies: booleanEnv(process.env.SESSION_COOKIE_SECURE, process.env.NODE_ENV === 'production'),
    allowBearerToken: booleanEnv(process.env.SESSION_ALLOW_BEARER, true),
    ...(loginUrl ? { loginUrl } : {}),
  };
}

export function sessionPolicyFromEnv(): SessionPolicy {
  return {
    ttlMinutes: intEnv(process.env.SESSION_TTL_MINUTES, 480, 'SESSION_TTL_MINUTES'),
    idleMinutes: intEnv(process.env.SESSION_IDLE_MINUTES, 30, 'SESSION_IDLE_MINUTES'),
  };
}

export function oidcSettingsFromEnv(): OidcSettings | null {
  const issuer = process.env.OIDC_ISSUER;
  const clientId = process.env.OIDC_CLIENT_ID;
  const redirectUri = process.env.OIDC_REDIRECT_URI;
  if (!issuer || !clientId || !redirectUri) return null;
  const scopes = process.env.OIDC_SCOPES?.split(/\s+/).filter(Boolean);
  const mfaAmrValues = process.env.OIDC_MFA_AMR?.split(',').map((value) => value.trim()).filter(Boolean);
  return {
    issuer,
    clientId,
    redirectUri,
    ...(process.env.OIDC_CLIENT_SECRET ? { clientSecret: process.env.OIDC_CLIENT_SECRET } : {}),
    ...(scopes && scopes.length > 0 ? { scopes } : {}),
    ...(mfaAmrValues && mfaAmrValues.length > 0 ? { mfaAmrValues } : {}),
  };
}

/** Realm recorded with the identity binding; Keycloak realm name by default. */
export function oidcRealmFromEnv(): string {
  return process.env.OIDC_REALM ?? process.env.OIDC_ISSUER ?? 'default';
}

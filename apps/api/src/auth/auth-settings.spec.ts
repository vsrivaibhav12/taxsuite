import { describe, expect, it } from 'vitest';
import { assertProductionAuthSettings } from './auth-settings.js';

const GOOD = {
  NODE_ENV: 'production',
  OIDC_ISSUER: 'https://sso.example.org/realms/firm',
  OIDC_CLIENT_ID: 'taxsuite',
  OIDC_REDIRECT_URI: 'https://tax.example.org/api/v1/auth/callback',
} as NodeJS.ProcessEnv;

describe('assertProductionAuthSettings', () => {
  it('ignores non-production environments', () => {
    expect(() => assertProductionAuthSettings({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertProductionAuthSettings({} as NodeJS.ProcessEnv)).not.toThrow();
  });

  it('accepts a complete https OIDC configuration', () => {
    expect(() => assertProductionAuthSettings(GOOD)).not.toThrow();
  });

  it('refuses a production boot without OIDC configuration', () => {
    expect(() => assertProductionAuthSettings({ NODE_ENV: 'production' })).toThrow(
      /OIDC_ISSUER must be set.*OIDC_CLIENT_ID must be set.*OIDC_REDIRECT_URI must be set/,
    );
  });

  it('refuses plain-http OIDC endpoints and insecure cookies', () => {
    expect(() =>
      assertProductionAuthSettings({
        ...GOOD,
        OIDC_ISSUER: 'http://127.0.0.1:9000',
        SESSION_COOKIE_SECURE: 'false',
      }),
    ).toThrow(/OIDC_ISSUER must use https.*SESSION_COOKIE_SECURE must not be disabled/);
  });
});

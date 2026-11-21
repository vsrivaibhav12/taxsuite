import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SessionService } from '@taxsuite/application';
import { OidcClient } from '@taxsuite/security';
import type { Pool } from 'pg';
import { apiRuntime } from '../runtime.js';
import { PG_POOL } from '../persistence/persistence.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import {
  loadAuthSettings,
  oidcRealmFromEnv,
  oidcSettingsFromEnv,
  type AuthSettings,
} from './auth-settings.js';
import { AUTH_SETTINGS, OIDC_CLIENT } from './auth.tokens.js';
import { CookieSessionResolver } from './cookie-session.resolver.js';
import { PgLoginAttemptStore, type LoginAttemptStore } from './login-attempts.js';
import { PermissionsGuard } from './permissions.guard.js';
import { SESSION_RESOLVER, SessionGuard } from './session.guard.js';
import { UnconfiguredSessionResolver, type SessionResolver } from './session.js';

function resolveOidcClient(): OidcClient | null {
  const override = apiRuntime().oidcClient;
  if (override) return override;
  const settings = oidcSettingsFromEnv();
  return settings ? new OidcClient(settings) : null;
}

function authConfigured(): boolean {
  return Boolean(apiRuntime().oidcClient ?? oidcSettingsFromEnv());
}

@Module({
  controllers: [AuthController],
  providers: [
    { provide: AUTH_SETTINGS, useFactory: loadAuthSettings },
    { provide: OIDC_CLIENT, useFactory: resolveOidcClient },
    {
      provide: 'LOGIN_ATTEMPT_STORE',
      useFactory: (pool: Pool): LoginAttemptStore => new PgLoginAttemptStore(pool),
      inject: [PG_POOL],
    },
    {
      provide: AuthService,
      useFactory: (oidc: OidcClient | null, sessions: SessionService, attempts: LoginAttemptStore) =>
        new AuthService(oidc, sessions, attempts, apiRuntime().oidcRealm ?? oidcRealmFromEnv()),
      inject: [OIDC_CLIENT, SessionService, 'LOGIN_ATTEMPT_STORE'],
    },
    {
      provide: SESSION_RESOLVER,
      useFactory: (sessions: SessionService, settings: AuthSettings): SessionResolver => {
        const override = apiRuntime().sessionResolver;
        if (override) return override;
        if (!authConfigured()) return new UnconfiguredSessionResolver();
        return new CookieSessionResolver(sessions, {
          sessionCookieName: settings.sessionCookieName,
          csrfHeaderName: settings.csrfHeaderName,
          allowBearerToken: settings.allowBearerToken,
        });
      },
      inject: [SessionService, AUTH_SETTINGS],
    },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AuthModule {}

import { Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from '@nestjs/common';
import { ServiceError } from '@taxsuite/application';
import { requiresMfa } from '@taxsuite/security';
import type { Request, Response } from 'express';
// Constructor metadata requires the runtime class; a type-only import breaks Nest DI.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AuthService } from './auth.service.js';
import { parseCookies } from './cookies.js';
import { AUTH_SETTINGS } from './auth.tokens.js';
import type { AuthSettings } from './auth-settings.js';
import { CurrentSession, Public, AllowPendingMfa } from './decorators.js';
import type { ServerSession } from './session.js';

const LOGIN_STATE_TTL_SECONDS = 600;

interface CookieOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite: 'lax';
  path: string;
  maxAge?: number;
}

function cookieOptions(settings: AuthSettings, httpOnly: boolean): CookieOptions {
  return {
    httpOnly,
    secure: settings.secureCookies,
    sameSite: 'lax',
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  @Public()
  @Get('login')
  async login(@Query('returnTo') returnTo: string | undefined, @Res() response: Response): Promise<void> {
    const { url, state } = await this.auth.startLogin({ returnTo });
    response.cookie(this.settings.loginStateCookieName, state, {
      ...cookieOptions(this.settings, true),
      maxAge: LOGIN_STATE_TTL_SECONDS * 1000,
    });
    response.redirect(302, url);
  }

  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    if (error) {
      if (this.settings.loginUrl) {
        const target = new URL(this.settings.loginUrl);
        target.searchParams.set('error', error);
        response.clearCookie(this.settings.loginStateCookieName, cookieOptions(this.settings, true));
        response.redirect(302, target.toString());
        return;
      }
      throw new ServiceError('UNAUTHENTICATED', 'Sign-in was rejected by the identity provider');
    }
    if (!code || !state) {
      throw new ServiceError('VALIDATION_FAILED', 'The authorization code and state are required');
    }

    const stateCookie = parseCookies(request.headers.cookie)[this.settings.loginStateCookieName];
    if (!stateCookie || stateCookie !== state) {
      throw new ServiceError('UNAUTHENTICATED', 'The login state cookie is missing or does not match');
    }

    const result = await this.auth.completeLogin({ code, state });
    const sessionOptions = cookieOptions(this.settings, true);
    response.cookie(this.settings.sessionCookieName, result.token, {
      ...sessionOptions,
      maxAge: result.expiresIn * 1000,
    });
    // The CSRF token is deliberately readable by the web client for double-submit.
    response.cookie(this.settings.csrfCookieName, result.csrfToken, {
      ...cookieOptions(this.settings, false),
      maxAge: result.expiresIn * 1000,
    });
    response.clearCookie(this.settings.loginStateCookieName, sessionOptions);
    response.redirect(302, result.redirectTo);
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ revoked: boolean }> {
    const token = parseCookies(request.headers.cookie)[this.settings.sessionCookieName];
    const revoked = await this.auth.logout(token);
    response.clearCookie(this.settings.sessionCookieName, cookieOptions(this.settings, true));
    response.clearCookie(this.settings.csrfCookieName, cookieOptions(this.settings, false));
    return { revoked };
  }

  @Get('me')
  @AllowPendingMfa()
  me(@CurrentSession() session: ServerSession): Record<string, unknown> {
    return {
      sessionId: session.sessionId,
      userId: session.userId,
      firmId: session.firmId,
      roles: session.roles,
      mfaSatisfied: session.mfaSatisfied,
      mfaRequired: requiresMfa(session.roles),
      expiresAt: session.expiresAt,
    };
  }
}

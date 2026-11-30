import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import helmet from 'helmet';
import { assertRestrictedDatabaseRole } from '@taxsuite/database';
import { AppModule } from './app.module.js';
import { correlationMiddleware } from './common/correlation.middleware.js';
import { ProblemDetailsFilter } from './common/problem-details.filter.js';
import { createRateLimit } from './common/rate-limit.js';
import { configureApiRuntime, type ApiRuntimeOverrides } from './runtime.js';

function rateLimitMultiplier(): number {
  if (process.env.NODE_ENV === 'test') return 100;
  // Local browser runs probe the session on every navigation; the default
  // budget is meant for humans, so the harness scales it without disabling it.
  const override = Number(process.env.RATE_LIMIT_MULTIPLIER ?? '');
  return Number.isInteger(override) && override > 0 ? override : 1;
}

/**
 * Builds the HTTP application without listening, so contract tests exercise the
 * same middleware, prefix and error handling as the running server.
 */
export async function createApp(
  overrides: ApiRuntimeOverrides = {},
): Promise<NestExpressApplication> {
  configureApiRuntime(overrides);
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.disable('x-powered-by');
  app.use(
    helmet({
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  const multiplier = rateLimitMultiplier();
  app.use(
    '/api/v1/auth',
    createRateLimit({ name: 'auth', windowMs: 60_000, max: 30 * multiplier }),
  );
  app.use(
    '/api/v1/document-uploads',
    createRateLimit({ name: 'upload', windowMs: 60_000, max: 20 * multiplier }),
  );
  // Captured portal files can be 26 MB each, so they get the same tight limit as uploads.
  app.use(
    '/api/v1/tax-cases/:caseId/portal-captures',
    createRateLimit({ name: 'portal-captures', windowMs: 60_000, max: 20 * multiplier }),
  );
  app.use(
    '/api/v1/documents',
    createRateLimit({ name: 'documents', windowMs: 60_000, max: 120 * multiplier }),
  );
  app.use(
    '/api/v1/jobs',
    createRateLimit({ name: 'jobs', windowMs: 60_000, max: 60 * multiplier }),
  );

  app.setGlobalPrefix('api/v1');
  app.use(correlationMiddleware);
  // A books import carries a whole trial balance (up to 5 MB of text); every other JSON body keeps
  // the default 100 kB limit. The first parser to read a body wins, so this must come first.
  app.use('/api/v1/tax-cases/:caseId/books/imports', express.json({ limit: '6mb' }));
  // A forwarded notice (.eml or PDF, base64 inside JSON) is read in memory and never stored.
  app.use('/api/v1/intimations', express.json({ limit: '8mb' }));
  // Portal files captured by the browser extension arrive as raw bytes, whatever their type.
  app.use(
    '/api/v1/tax-cases/:caseId/portal-captures',
    express.raw({ type: () => true, limit: '26mb' }),
  );
  // Browsers send merge-patch bodies, which the default JSON parser ignores.
  app.useBodyParser('json', { type: ['application/json', 'application/merge-patch+json'] });
  // The upload target streams opaque bytes; JSON parsing would corrupt them.
  app.use('/api/v1/document-uploads', express.raw({ type: () => true, limit: '25mb' }));
  app.useGlobalFilters(new ProblemDetailsFilter());

  if (overrides.pool) {
    await assertRestrictedDatabaseRole(overrides.pool, 'TaxSuite API');
  }

  return app;
}

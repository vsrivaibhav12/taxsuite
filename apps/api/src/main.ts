import { Logger } from '@nestjs/common';
import { assertRestrictedDatabaseRole } from '@taxsuite/database';
import type { Pool } from 'pg';
import { assertProductionAuthSettings } from './auth/auth-settings.js';
import { createApp } from './bootstrap.js';
import { loadEnv } from './config/env.js';
import { PG_POOL } from './persistence/persistence.module.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  assertProductionAuthSettings();
  const app = await createApp();
  await assertRestrictedDatabaseRole(app.get<Pool>(PG_POOL), 'TaxSuite API');
  app.enableShutdownHooks();

  await app.listen(env.API_PORT, env.API_HOST);
  new Logger('Bootstrap').log(`API listening on http://${env.API_HOST}:${env.API_PORT}/api/v1`);
}

bootstrap().catch((error: unknown) => {
  new Logger('Bootstrap').error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

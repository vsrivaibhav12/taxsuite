#!/usr/bin/env node
/**
 * Local verification workflow: start PostgreSQL, migrate with the administration
 * account, create the restricted runtime roles, then run every gate with the
 * restricted application/worker identities and CI=true (no silent DB skips).
 *
 *   pnpm verify
 *
 * Override the connection strings with DATABASE_MIGRATION_URL,
 * DATABASE_APP_URL and DATABASE_WORKER_URL. GitHub Actions is optional; this
 * script is the local equivalent of the CI workflow.
 */
import { spawn, spawnSync } from 'node:child_process';
import pg from 'pg';

const OWNER = process.env.DATABASE_MIGRATION_URL;
const APP =
  process.env.DATABASE_APP_URL ??
  'postgresql://taxsuite_app:taxsuite_app_dev_password@127.0.0.1:55432/taxsuite';
const WORKER =
  process.env.DATABASE_WORKER_URL ??
  'postgresql://taxsuite_worker:taxsuite_worker_dev_password@127.0.0.1:55432/taxsuite';
const DEV_OWNER = 'postgresql://taxsuite:taxsuite_dev_password@127.0.0.1:55432/taxsuite';

const migrationUrl = OWNER ?? DEV_OWNER;

function run(command, extraEnv = {}) {
  const result = spawnSync(command, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    console.error(`\nVerification failed: ${command}`);
    process.exit(result.status ?? 1);
  }
}

async function canConnect(connectionString) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 1000 });
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    await client.end().catch(() => {});
    return false;
  }
}

async function waitForDatabase(connectionString) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await canConnect(connectionString)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('PostgreSQL did not become reachable within 30 seconds');
}

async function main() {
  console.log(
    `Migration account: ${new globalThis.URL(migrationUrl).username}@${
      new globalThis.URL(migrationUrl).host
    }`,
  );
  console.log(`Application account: ${new globalThis.URL(APP).username}`);
  console.log(`Worker account: ${new globalThis.URL(WORKER).username}`);

  if (!(await canConnect(migrationUrl))) {
    console.log('Starting embedded PostgreSQL for local verification...');
    const child = spawn(process.execPath, ['scripts/dev-db.mjs', 'up'], {
      detached: true,
      stdio: 'ignore',
      env: process.env,
    });
    child.unref();
  }
  await waitForDatabase(migrationUrl);

  run('pnpm db:migrate', { DATABASE_MIGRATION_URL: migrationUrl });
  run('node scripts/db-bootstrap.mjs', { DATABASE_MIGRATION_URL: migrationUrl });

  const runtimeEnv = {
    CI: 'true',
    DATABASE_MIGRATION_URL: migrationUrl,
    DATABASE_APP_URL: APP,
    DATABASE_WORKER_URL: WORKER,
  };
  delete runtimeEnv.SKIP_DB_INTEGRATION_TESTS;

  run('pnpm format:check', runtimeEnv);
  run('pnpm lint', runtimeEnv);
  run('pnpm validate:rules', runtimeEnv);
  run('pnpm validate:fixtures', runtimeEnv);
  run('pnpm validate:openapi', runtimeEnv);
  run('pnpm typecheck', runtimeEnv);
  run('pnpm build', runtimeEnv);
  run('pnpm test', runtimeEnv);

  console.log('\nVerification passed: restricted-role migrations, gates and integration tests.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

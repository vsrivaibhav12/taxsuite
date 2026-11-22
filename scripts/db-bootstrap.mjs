#!/usr/bin/env node
/**
 * Creates the restricted runtime roles used by the API and worker.
 * Run after migrations, with the database administration/migration connection.
 *
 *   DATABASE_MIGRATION_URL=postgresql://owner:... node scripts/db-bootstrap.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { assertSupportedNode } from './lib/node-support.mjs';
assertSupportedNode();

const adminUrl = process.env.DATABASE_MIGRATION_URL;
if (!adminUrl) {
  console.error(
    'DATABASE_MIGRATION_URL is required. Runtime connection strings are not used for role administration.',
  );
  process.exit(1);
}

const appPassword = process.env.DATABASE_APP_PASSWORD ?? 'taxsuite_app_dev_password';
const workerPassword = process.env.DATABASE_WORKER_PASSWORD ?? 'taxsuite_worker_dev_password';

const client = new pg.Client({ connectionString: adminUrl });
try {
  await client.connect();
  await client.query(`SELECT set_config('taxsuite.taxsuite_app_password', $1, false)`, [
    appPassword,
  ]);
  await client.query(`SELECT set_config('taxsuite.taxsuite_worker_password', $1, false)`, [
    workerPassword,
  ]);
  const sql = await readFile(path.resolve(process.cwd(), 'scripts', 'db-app-role.sql'), 'utf8');
  await client.query(sql);
  const { rows } = await client.query('SELECT current_database() AS database');
  const database = rows[0]?.database ?? 'taxsuite';
  const parsed = new globalThis.URL(adminUrl);
  const host = parsed.hostname;
  const port = parsed.port || '5432';
  console.log('Restricted roles taxsuite_app and taxsuite_worker are ready.');
  console.log(
    `DATABASE_APP_URL=postgresql://taxsuite_app:${encodeURIComponent(appPassword)}@${host}:${port}/${database}`,
  );
  console.log(
    `DATABASE_WORKER_URL=postgresql://taxsuite_worker:${encodeURIComponent(workerPassword)}@${host}:${port}/${database}`,
  );
} finally {
  await client.end().catch(() => {});
}

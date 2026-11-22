#!/usr/bin/env node
/**
 * Developer PostgreSQL for environments without Docker.
 *
 * Uses the PostgreSQL 16 binaries shipped by the embedded-postgres dev
 * dependency. The Compose stack remains the standard local environment; this
 * harness exists so migrations and constraint tests can be executed for real
 * on machines where Docker is unavailable.
 *
 * Commands: up | down | reset | status | url
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { assertSupportedNode } from './lib/node-support.mjs';
assertSupportedNode();

const DATA_DIR = path.resolve(process.cwd(), '.dev', 'pgdata');
const PORT = Number(process.env.DEV_PG_PORT ?? 55432);
const USER = process.env.DEV_PG_USER ?? 'taxsuite';
const PASSWORD = process.env.DEV_PG_PASSWORD ?? 'taxsuite_dev_password';
const DATABASE = process.env.DEV_PG_DATABASE ?? 'taxsuite';
const CONNECTION_STRING = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}`;

const instance = () =>
  new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: USER,
    password: PASSWORD,
    port: PORT,
    persistent: true,
    autoRehydrateSymlinks: true,
    onLog: () => {},
    onError: (message) => console.error('[postgres]', String(message).slice(0, 400)),
  });

const initialised = () => existsSync(path.join(DATA_DIR, 'PG_VERSION'));

async function isReady() {
  const pg = instance();
  const client = pg.getPgClient();
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function ensureDatabase(pg) {
  try {
    await pg.createDatabase(DATABASE);
  } catch (error) {
    if (error?.code !== '42P04') throw error; // duplicate_database
  }
}

async function pgCtlPath() {
  const requireFromEmbedded = createRequire(import.meta.resolve('embedded-postgres'));
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  const binaries = await import(
    pathToFileURL(requireFromEmbedded.resolve(`@embedded-postgres/${platform}-${process.arch}`))
      .href
  );
  return binaries.pg_ctl;
}

/**
 * `EmbeddedPostgres.stop()` only controls a server this process started. A
 * cluster left running by an earlier `db:dev:up` must be stopped through
 * pg_ctl, otherwise Windows keeps the data directory locked and reset fails.
 */
async function stopCluster() {
  if (!(await isReady())) return false;
  const { status, stderr } = spawnSync(
    await pgCtlPath(),
    ['stop', '-D', DATA_DIR, '-m', 'fast', '-w', '-t', '20'],
    { encoding: 'utf8' },
  );
  if (status !== 0) {
    throw new Error(`pg_ctl stop failed: ${(stderr ?? '').trim() || `exit ${status}`}`);
  }
  return true;
}

async function waitForShutdown(attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!(await isReady())) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function removeClusterDir(attempts = 5) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await rm(DATA_DIR, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

async function up() {
  const pg = instance();
  if (!initialised()) {
    console.log(`Initialising PostgreSQL cluster at ${DATA_DIR}`);
    await pg.initialise();
  }
  if (!(await isReady())) {
    console.log(`Starting PostgreSQL on port ${PORT}`);
    await pg.start();
  }
  await ensureDatabase(pg);
  if (!(await isReady())) throw new Error('PostgreSQL did not become ready');
  console.log('DATABASE_MIGRATION_URL=' + CONNECTION_STRING);
  console.log('READY');

  const shutdown = async () => {
    console.log('Stopping PostgreSQL');
    await pg.stop().catch(() => {});
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  // The embedded server runs as a child process; stay alive while it is needed.
  await new Promise(() => {});
}

async function down() {
  if (!initialised()) {
    console.log('No cluster at ' + DATA_DIR);
    return;
  }
  if (!(await stopCluster())) {
    console.log('PostgreSQL is not running');
    return;
  }
  if (!(await waitForShutdown())) {
    throw new Error('PostgreSQL did not stop within 10 seconds');
  }
  console.log('PostgreSQL stopped');
}

async function reset() {
  if (initialised() && (await stopCluster()) && !(await waitForShutdown())) {
    throw new Error('PostgreSQL did not stop; refusing to delete the data directory');
  }
  await removeClusterDir();
  console.log('Cluster data removed: ' + DATA_DIR);
  console.log('Run "pnpm db:dev:up" to initialise a fresh cluster.');
}

async function status() {
  console.log((await isReady()) ? 'running on port ' + PORT : 'not running');
}

const command = process.argv[2] ?? 'status';

try {
  if (command === 'up') await up();
  else if (command === 'down') await down();
  else if (command === 'reset') await reset();
  else if (command === 'status') await status();
  else if (command === 'url') console.log(CONNECTION_STRING);
  else {
    console.error('Usage: node scripts/dev-db.mjs up|down|reset|status|url');
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

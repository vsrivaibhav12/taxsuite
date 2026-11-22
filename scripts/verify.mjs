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

/** Every workspace package with a test suite must report a summary line. */
const REQUIRED_TEST_PACKAGES = [
  'api',
  'application',
  'database',
  'document-ingestion',
  'qa-fixtures',
  'security',
  'storage',
  'tax-engine',
  'tax-rules',
  'validation',
  'worker',
];
const MIN_TOTAL_TESTS = 300;
const MIN_DATABASE_TESTS = 15;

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

/**
 * Runs a command while capturing its output. Turbo may only replay cached test
 * results when a task allows caching, so test evidence is parsed from output
 * that was produced by this invocation.
 */
function runCaptured(command, extraEnv = {}) {
  const result = spawnSync(command, {
    shell: true,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  process.stdout.write(output);
  if (result.status !== 0) {
    console.error(`\nVerification failed: ${command}`);
    process.exit(result.status ?? 1);
  }
  return stripAnsi(output);
}

function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function assertTestEvidence(output) {
  const summaries = new Map();
  const cacheHits = [];
  let executedTestTasks = 0;
  let tasksSummary = null;

  for (const line of output.split('\n')) {
    if (/:test:/.test(line) && /cache hit/i.test(line)) cacheHits.push(line.trim());
    if (/:test:/.test(line) && /(cache bypass|force executing|executing)/.test(line)) {
      executedTestTasks += 1;
    }
    const tests = line.match(
      /@taxsuite\/([a-z-]+):test:\s+Tests\s+(\d+) passed(?:\s+\|\s+(\d+) skipped)?/,
    );
    if (tests) {
      summaries.set(tests[1], {
        passed: Number(tests[2]),
        skipped: tests[3] === undefined ? 0 : Number(tests[3]),
      });
    }
    const tasks = line.match(/Tasks:\s+(\d+) successful,\s+(\d+) total/);
    if (tasks) tasksSummary = { successful: Number(tasks[1]), total: Number(tasks[2]) };
  }

  const problems = [];
  for (const pkg of REQUIRED_TEST_PACKAGES) {
    if (!summaries.has(pkg)) {
      problems.push(`@taxsuite/${pkg}: no executed test summary was found`);
    }
  }
  const database = summaries.get('database');
  if (database && (database.skipped > 0 || database.passed < MIN_DATABASE_TESTS)) {
    problems.push(
      `@taxsuite/database: expected at least ${MIN_DATABASE_TESTS} executed tests and no skips, got ${database.passed} passed / ${database.skipped} skipped`,
    );
  }
  const totalPassed = [...summaries.values()].reduce((sum, item) => sum + item.passed, 0);
  const totalSkipped = [...summaries.values()].reduce((sum, item) => sum + item.skipped, 0);
  if (totalPassed < MIN_TOTAL_TESTS) {
    problems.push(`only ${totalPassed} tests executed; expected at least ${MIN_TOTAL_TESTS}`);
  }
  if (cacheHits.length > 0) {
    problems.push(`test results came from Turbo cache: ${cacheHits[0]}`);
  }
  if (executedTestTasks === 0) {
    problems.push('no test task reported fresh execution');
  }
  if (!tasksSummary) {
    problems.push('no Turbo task summary was found');
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`Verification evidence: ${problem}`);
    process.exit(1);
  }

  console.log('\nVerification test evidence:');
  for (const pkg of REQUIRED_TEST_PACKAGES) {
    const summary = summaries.get(pkg);
    console.log(`  @taxsuite/${pkg}: ${summary.passed} passed, ${summary.skipped} skipped`);
  }
  console.log(`  total: ${totalPassed} passed, ${totalSkipped} skipped`);
  console.log(
    `  turbo: ${tasksSummary.successful}/${tasksSummary.total} tasks successful, ${executedTestTasks} test task(s) freshly executed`,
  );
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
    // The guard must stay active: an inherited skip flag may not reduce coverage.
    SKIP_DB_INTEGRATION_TESTS: 'false',
  };

  run('pnpm format:check', runtimeEnv);
  run('pnpm lint', runtimeEnv);
  run('pnpm validate:rules', runtimeEnv);
  run('pnpm validate:fixtures', runtimeEnv);
  run('pnpm validate:openapi', runtimeEnv);
  run('pnpm check:api-client', runtimeEnv);
  run('pnpm check:backlog', runtimeEnv);
  run('pnpm typecheck', runtimeEnv);
  run('pnpm build', runtimeEnv);

  // --force plus cache:false on the test task means every suite, including the
  // database suites, executes against the database prepared above.
  const testOutput = runCaptured('pnpm test --force', runtimeEnv);
  assertTestEvidence(testOutput);

  console.log('\nVerification passed: restricted-role migrations, gates and integration tests.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * P4 browser verification stack.
 *
 *   pnpm test:e2e            # full run: database, seed, builds, services, browser
 *   pnpm test:e2e -- --grep auth
 *
 * Starts the embedded PostgreSQL harness, creates a disposable database for
 * this run only, migrates and seeds that database, builds the API and web
 * application, starts the development IdP plus the built API and built web app,
 * creates per-role browser storage states and synthetic workflow records, runs
 * Playwright, and always tears the services and the run database down. The
 * shared development database is never written to. Browser traces and failure
 * screenshots stay in the ignored test-results/ directory; storage states stay
 * in .dev/.
 */
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { request } from '@playwright/test';
import { assertSupportedNode } from './lib/node-support.mjs';
assertSupportedNode();

const ROOT = process.cwd();
const WEB_URL = process.env.E2E_WEB_URL ?? 'http://127.0.0.1:3000';
const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:3001';
const IDP_URL = process.env.E2E_IDP_URL ?? 'http://127.0.0.1:4000';

const MIGRATION_URL =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://taxsuite:taxsuite_dev_password@127.0.0.1:55432/taxsuite';
const APP_URL =
  process.env.DATABASE_APP_URL ??
  'postgresql://taxsuite_app:taxsuite_app_dev_password@127.0.0.1:55432/taxsuite';
const WORKER_URL =
  process.env.DATABASE_WORKER_URL ??
  'postgresql://taxsuite_worker:taxsuite_worker_dev_password@127.0.0.1:55432/taxsuite';

/** Every run gets its own database; nothing outside this prefix is ever dropped. */
const RUN_DATABASE_PREFIX = 'taxsuite_e2e_';
const RUN_DATABASE = `${RUN_DATABASE_PREFIX}${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
const RUN_PATTERN = new RegExp(`^${RUN_DATABASE_PREFIX}[a-z0-9_]+$`);

let runMigrationUrl = null;
let runAppUrl = null;
let runWorkerUrl = null;

const E2E_DIR = path.join(ROOT, '.dev', 'e2e');
const LOG_DIR = path.join(E2E_DIR, 'logs');
const STORAGE_DIR = path.join(E2E_DIR, 'storage-state');
const STORAGE_ROOT = path.join(E2E_DIR, 'document-store');
const STATE_FILE = path.join(E2E_DIR, 'state.json');
// The tracked docs/evidence/p4 set is only rewritten on EVIDENCE_REFRESH=1; a normal run writes
// its curated screenshots to the ignored test-results/ directory so verify leaves the tree clean.
const EVIDENCE_DIR =
  process.env.E2E_EVIDENCE_DIR ??
  (process.env.EVIDENCE_REFRESH === '1'
    ? path.join(ROOT, 'docs', 'evidence', 'p4')
    : path.join(ROOT, 'test-results', 'evidence-preview'));

const ROLES = [
  'dev-preparer',
  'dev-reviewer',
  'dev-reviewer-no-mfa',
  'dev-partner',
  'dev-admin',
  'dev-auditor',
];

const PERIOD_CODE = 'FY2025-26';
const ENGINEERING_RELEASE = 'ENGINE-TEST-NON-STATUTORY';
const SAFE_METHODS = new Set(['GET', 'HEAD']);

const fieldKeys = {
  FIELD_ENCRYPTION_KEY: process.env.FIELD_ENCRYPTION_KEY ?? randomBytes(32).toString('base64'),
  FIELD_FINGERPRINT_KEY: process.env.FIELD_FINGERPRINT_KEY ?? randomBytes(32).toString('base64'),
};

const started = [];
let apiFailure = null;

function log(message) {
  console.log(`e2e: ${message}`);
}

function fail(message) {
  throw new Error(message);
}

function stackEnv() {
  return {
    ...process.env,
    NODE_ENV: 'development',
    DATABASE_MIGRATION_URL: runMigrationUrl ?? MIGRATION_URL,
    DATABASE_APP_URL: runAppUrl ?? APP_URL,
    DATABASE_WORKER_URL: runWorkerUrl ?? WORKER_URL,
    // Synthetic placeholder for the local test stack only; never a real department-issued software ID.
    TAXSUITE_SW_CREATED_BY: 'SW00000000',
    DEV_IDP_ENABLED: 'true',
    DEV_IDP_PORT: '4000',
    DEV_IDP_ISSUER: IDP_URL,
    DEV_IDP_CLIENT_ID: 'taxsuite-web',
    DEV_IDP_REDIRECT_URIS: `${WEB_URL}/api/v1/auth/callback`,
    OIDC_ISSUER: IDP_URL,
    OIDC_CLIENT_ID: 'taxsuite-web',
    OIDC_REDIRECT_URI: `${WEB_URL}/api/v1/auth/callback`,
    OIDC_REALM: IDP_URL,
    LOGIN_PAGE_URL: `${WEB_URL}/sign-in`,
    SESSION_COOKIE_SECURE: 'false',
    RATE_LIMIT_MULTIPLIER: '10',
    SCANNER_DRIVER: 'signature',
    STORAGE_ROOT,
    API_HOST: '127.0.0.1',
    API_PORT: '3001',
    API_BASE_URL: API_URL,
    DEV_SEED_ALLOW: 'true',
    ...fieldKeys,
  };
}

function run(command, env = stackEnv()) {
  log(`$ ${command}`);
  const result = spawnSync(command, { cwd: ROOT, shell: true, stdio: 'inherit', env });
  if (result.status !== 0) fail(`command failed: ${command}`);
}

/** Next.js builds reject a non-standard NODE_ENV; keep that variable unset there. */
function buildEnv() {
  const env = stackEnv();
  delete env.NODE_ENV;
  return env;
}

function portInUse(port) {
  return (
    spawnSync(process.execPath, [
      '-e',
      `require('net').connect(${port},'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))`,
    ]).status === 0
  );
}

function assertPortFree(port) {
  if (portInUse(port)) {
    fail(
      `port ${port} is already in use; stop the other stack first (pnpm dev:auth:down) before running E2E`,
    );
  }
}

function startService(name, args, cwd, markerPort, env = stackEnv()) {
  assertPortFree(markerPort);
  mkdirSync(LOG_DIR, { recursive: true });
  const logPath = path.join(LOG_DIR, `${name}.log`);
  writeFileSync(logPath, '');
  const logFd = openSync(logPath, 'a');
  const child = spawn(process.execPath, args, {
    cwd,
    shell: false,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
    env,
  });
  child.unref();
  started.push({ name, pid: child.pid, logPath });
  log(`started ${name} (pid ${child.pid})`);
}

function logTail(logPath, lines = 25) {
  try {
    return readFileSync(logPath, 'utf8').trim().split(/\r?\n/).slice(-lines).join('\n');
  } catch {
    return '(no log)';
  }
}

async function waitForHttp(url, timeoutMs = 60_000, acceptAnyStatus = false) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (acceptAnyStatus || response.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  fail(`service did not become ready at ${url}`);
}

function stopServices() {
  for (const { name, pid, logPath } of started.reverse()) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Already gone.
        }
      }
    }
    log(`stopped ${name}${existsSync(logPath) ? '' : ' (log missing)'}`);
  }
  started.length = 0;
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

function withDatabase(connectionString, database) {
  const url = new globalThis.URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

function quoteIdentifier(name) {
  if (!RUN_PATTERN.test(name)) fail(`refusing to use database name "${name}"`);
  return `"${name}"`;
}

async function createRunDatabase() {
  const client = new pg.Client({ connectionString: MIGRATION_URL });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE ${quoteIdentifier(RUN_DATABASE)}`);
  } finally {
    await client.end().catch(() => {});
  }
  runMigrationUrl = withDatabase(MIGRATION_URL, RUN_DATABASE);
  runAppUrl = withDatabase(APP_URL, RUN_DATABASE);
  runWorkerUrl = withDatabase(WORKER_URL, RUN_DATABASE);
  log(`created run database ${RUN_DATABASE}`);
}

/**
 * Drops only the database this run created. A crashed earlier run leaves its
 * database behind; that is reported, never swept up automatically.
 */
async function dropRunDatabase() {
  if (!runMigrationUrl) return;
  const client = new pg.Client({ connectionString: MIGRATION_URL });
  try {
    await client.connect();
    await client.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [RUN_DATABASE],
    );
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(RUN_DATABASE)}`);
    log(`dropped run database ${RUN_DATABASE}`);
  } finally {
    await client.end().catch(() => {});
  }
}

async function waitForDatabase(connectionString) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await canConnect(connectionString)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  fail('PostgreSQL did not become reachable within 30 seconds');
}

function pdfKit() {
  const requireFromApi = createRequire(path.join(ROOT, 'apps', 'api', 'package.json'));
  return requireFromApi('pdfkit');
}

/** Deterministic synthetic Form 16 text layout; no client data, stable values. */
async function buildForm16Pdf() {
  const PDFDocument = pdfKit();
  const document = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks = [];
  document.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve) =>
    document.on('end', () => resolve(Buffer.concat(chunks))),
  );

  document.font('Helvetica-Bold').fontSize(16).text('FORM 16', 50, 50);
  document
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART A - DETAILS OF DEDUCTOR AND EMPLOYEE', 50, 90);
  document.font('Helvetica').fontSize(10);
  const partA = [
    'Assessment Year: 2026-27',
    'Name and address of the Employer',
    'Example Analytics Pvt Ltd',
    'TAN of the Deductor: HYDE01234B',
    'Name and address of the Employee',
    'Synthetic Employee',
    'PAN of the Employee: SYNTH-PAN-0001',
  ];
  let y = 120;
  for (const line of partA) {
    document.text(line, 50, y);
    y += 20;
  }

  document.addPage();
  document
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART B - DETAILS OF SALARY PAID AND TAX DEDUCTED', 50, 50);
  document.font('Helvetica').fontSize(10);
  const partB = [
    '1. Gross Salary 1,500,000.00',
    '2. Allowances exempt under section 10 0.00',
    '3. Perquisites 0.00',
    '4. Income chargeable under the head Salaries 1,500,000.00',
    '5. Total tax deducted 100,000.00',
    'Name of the Deductor: Example Analytics Pvt Ltd',
  ];
  let lineY = 90;
  for (const line of partB) {
    document.text(line, 50, lineY);
    lineY += 20;
  }

  document.end();
  return finished;
}

async function main() {
  if (process.env.NODE_ENV === 'production') fail('refusing to run E2E with NODE_ENV=production');
  mkdirSync(LOG_DIR, { recursive: true });
  mkdirSync(STORAGE_DIR, { recursive: true });
  mkdirSync(STORAGE_ROOT, { recursive: true });
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  if (!(await canConnect(MIGRATION_URL))) {
    log('starting embedded PostgreSQL');
    const child = spawn(process.execPath, ['scripts/dev-db.mjs', 'up'], {
      cwd: ROOT,
      detached: true,
      stdio: 'ignore',
      env: stackEnv(),
    });
    child.unref();
  }
  await waitForDatabase(MIGRATION_URL);

  await createRunDatabase();

  run('pnpm db:migrate');
  run('node scripts/db-bootstrap.mjs');
  run('node scripts/dev-seed.mjs');

  if (process.env.E2E_SKIP_BUILD !== '1') {
    run('pnpm --filter @taxsuite/api... build', buildEnv());
    run('pnpm --filter @taxsuite/web... build', buildEnv());
  }

  const requireFromWeb = createRequire(path.join(ROOT, 'apps', 'web', 'package.json'));
  const nextBin = requireFromWeb.resolve('next/dist/bin/next');

  startService('idp', [path.join(ROOT, 'scripts', 'dev-idp.mjs')], ROOT, 4000);
  startService('api', [path.join(ROOT, 'apps', 'api', 'dist', 'main.js')], ROOT, 3001);
  startService(
    'web',
    [nextBin, 'start', '-p', '3000'],
    path.join(ROOT, 'apps', 'web'),
    3000,
    buildEnv(),
  );

  try {
    await waitForHttp(`${IDP_URL}/healthz`);
    await waitForHttp(`${API_URL}/api/v1/health`);
    await waitForHttp(`${WEB_URL}/`);
  } catch (error) {
    for (const { name, logPath } of started) {
      console.error(`\n--- ${name} log tail ---\n${logTail(logPath)}`);
    }
    throw error;
  }

  log('services ready; creating role sessions and workflow records');

  const sessions = new Map();
  try {
    for (const role of ROLES) {
      const session = await signIn(role);
      sessions.set(role, session);
      writeFileSync(
        path.join(STORAGE_DIR, `${role}.json`),
        `${JSON.stringify(await session.ctx.storageState(), null, 2)}\n`,
      );
    }

    const pdf = await buildForm16Pdf();
    // The journey spec uploads this same synthetic Form 16 through the API as part of its case.
    const form16Path = path.join(E2E_DIR, 'synthetic-form16.pdf');
    writeFileSync(form16Path, pdf);
    const state = await prepareWorkflows(sessions, pdf);
    state.fixtures = { form16Path };
    writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
    log(`wrote ${STATE_FILE}`);
  } finally {
    for (const session of sessions.values()) await session.ctx.dispose().catch(() => {});
  }

  const extraArgs = process.argv.slice(2);
  const playwrightCommand = ['pnpm exec playwright test', ...extraArgs].join(' ');
  const result = spawnSync(playwrightCommand, {
    cwd: ROOT,
    shell: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      E2E_STATE_FILE: STATE_FILE,
      E2E_WEB_URL: WEB_URL,
      E2E_EVIDENCE_DIR: EVIDENCE_DIR,
    },
  });
  apiFailure = result.status === 0 ? null : `Playwright exited with ${result.status}`;
  if (apiFailure) console.error(`e2e: ${apiFailure}`);
  process.exitCode = result.status ?? 1;
}

async function signIn(accountKey) {
  const ctx = await request.newContext({ baseURL: WEB_URL, maxRedirects: 0, timeout: 30_000 });
  const login = await ctx.get('/api/v1/auth/login?returnTo=/');
  if (login.status() !== 302) fail(`login for ${accountKey} returned ${login.status()}`);
  const authorize = new URL(login.headers().location);
  const state = authorize.searchParams.get('state');
  if (!state) fail(`login for ${accountKey} produced no state`);

  // The IdP registers the pending request when it renders its picker.
  const picker = await ctx.get(authorize.toString());
  if (picker.status() !== 200) {
    fail(`authorize page for ${accountKey} returned ${picker.status()}: ${await picker.text()}`);
  }

  const decision = await ctx.post(`${IDP_URL}/authorize/decision`, {
    form: { state, account: accountKey },
  });
  if (decision.status() !== 302) {
    fail(`decision for ${accountKey} returned ${decision.status()}: ${await decision.text()}`);
  }

  const callback = await ctx.get(decision.headers().location);
  if (callback.status() !== 302) fail(`callback for ${accountKey} returned ${callback.status()}`);

  const cookies = (await ctx.storageState()).cookies;
  const csrf = cookies.find((cookie) => cookie.name === 'taxsuite_csrf')?.value;
  const session = cookies.find((cookie) => cookie.name === 'taxsuite_session')?.value;
  if (!csrf || !session) fail(`sign-in for ${accountKey} did not set session cookies`);
  return { ctx, csrf };
}

async function api(session, method, url, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (!SAFE_METHODS.has(method)) headers['x-csrf-token'] = session.csrf;
  const init = { method, headers };
  if (options.raw !== undefined) {
    init.data = options.raw;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.data = JSON.stringify(options.body);
  }
  const response = await session.ctx.fetch(url, init);
  const text = await response.text();
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Keep the raw text for diagnostics.
  }
  return { status: response.status(), headers: response.headers(), body };
}

function expectStatus(response, expected, label) {
  if (response.status !== expected) {
    const detail =
      typeof response.body === 'string' ? response.body : JSON.stringify(response.body);
    fail(`${label}: expected ${expected}, got ${response.status} — ${detail?.slice(0, 500)}`);
  }
  return response.body;
}

async function createCase(session, label) {
  const client = expectStatus(
    await api(session, 'POST', '/api/v1/clients', {
      body: { clientKind: 'INDIVIDUAL', displayName: label },
    }),
    201,
    `create client ${label}`,
  );
  const taxCase = expectStatus(
    await api(session, 'POST', '/api/v1/tax-cases', {
      body: { clientId: client.id, periodCode: PERIOD_CODE, purpose: 'ORIGINAL' },
    }),
    201,
    `create case ${label}`,
  );
  return taxCase.id;
}

/**
 * A case holding only hand-entered schedules, so the import scenarios can show
 * agreement, differences and unmatched records without other fixtures in the way.
 * The client is named like the synthetic prefill so that comparison matches.
 */
async function prepareImportsCase(preparer) {
  const caseId = await createCase(preparer, 'Synthetic Taxpayer');
  const add = async (path, body, label) =>
    expectStatus(
      await api(preparer, 'POST', `/api/v1/tax-cases/${caseId}/${path}`, { body }),
      201,
      label,
    );
  await add(
    'income-items',
    {
      headCode: 'SALARY',
      sourceName: 'Synthetic Employer Pvt Ltd',
      grossAmount: '1500000.00',
      exemptAmount: '0.00',
      details: { employerName: 'Synthetic Employer Pvt Ltd' },
    },
    'imports salary',
  );
  await add(
    'income-items',
    {
      headCode: 'OTHER_SOURCES',
      subheadCode: 'BANK_INTEREST',
      sourceName: 'Synthetic Savings Bank',
      grossAmount: '12500.00',
      exemptAmount: '0.00',
      details: { sourceCategory: 'SAVINGS_ACCOUNT_INTEREST' },
    },
    'imports savings',
  );
  const fd = await add(
    'income-items',
    {
      headCode: 'OTHER_SOURCES',
      subheadCode: 'FIXED_DEPOSIT_INTEREST',
      sourceName: 'Synthetic FD Bank',
      grossAmount: '31000.00',
      exemptAmount: '0.00',
      details: { sourceCategory: 'FIXED_DEPOSIT_INTEREST' },
    },
    'imports fixed deposit',
  );
  await add(
    'tax-credits',
    { creditType: 'TDS', deductorOrBank: 'Synthetic Employer Pvt Ltd', amountClaimed: '100000.00' },
    'imports tds',
  );
  await add(
    'tax-credits',
    { creditType: 'TDS', deductorOrBank: 'Unknown Payer', amountClaimed: '777.00' },
    'imports stray tds',
  );
  return { caseId, fixedDepositItemId: fd.id };
}

async function uploadForm16(session, caseId, pdf) {
  const intent = expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/documents/upload-intents`, {
      body: {
        filename: 'form16-e2e.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        documentType: 'FORM_16',
      },
    }),
    201,
    'upload intent',
  );
  const upload = expectStatus(
    await api(session, 'PUT', intent.uploadUrl, {
      raw: pdf,
      headers: { 'content-type': 'application/octet-stream' },
    }),
    200,
    'upload bytes',
  );
  const registered = expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/documents`, {
      headers: { 'idempotency-key': `e2e-register-${randomBytes(6).toString('hex')}` },
      body: {
        documentType: 'FORM_16',
        filename: 'form16-e2e.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        uploadToken: intent.uploadToken,
        sha256: upload.sha256,
      },
    }),
    202,
    'register document',
  );
  if (registered.job?.status !== 'SUCCEEDED') {
    fail(`extraction job did not succeed: ${JSON.stringify(registered.job)}`);
  }
  const extraction = expectStatus(
    await api(session, 'GET', `/api/v1/documents/${intent.documentId}/extraction`),
    200,
    'read extraction',
  );
  const run = extraction.runs?.[0];
  if (!run || run.status !== 'SUCCEEDED') {
    fail(`expected a SUCCEEDED extraction, got ${run?.status}: ${JSON.stringify(run?.warnings)}`);
  }
  const facts = new Map(run.facts.map((fact) => [fact.factCode, fact]));
  for (const code of ['TDS_DEDUCTED', 'SALARY_TAXABLE', 'EMPLOYER_TAN', 'EMPLOYEE_NAME']) {
    if (!facts.has(code)) fail(`extraction is missing ${code}`);
  }
  return { documentId: intent.documentId, facts };
}

async function reviewFact(session, documentId, factId, body) {
  return expectStatus(
    await api(session, 'POST', `/api/v1/documents/${documentId}/extracted-facts/${factId}/review`, {
      body,
    }),
    201,
    `review fact ${factId}`,
  );
}

async function confirmInputs(session, caseId, documentId, creditAmount = '100000.00') {
  expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/income-items`, {
      body: {
        headCode: 'SALARY',
        sourceName: 'Example Analytics Pvt Ltd',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        sourceDocumentId: documentId,
        sourceReference: 'Form 16 Part B',
      },
    }),
    201,
    'income item',
  );
  expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/tax-credits`, {
      body: {
        creditType: 'TDS',
        deductorOrBank: 'Example Analytics Pvt Ltd',
        amountClaimed: creditAmount,
        sourceDocumentId: documentId,
      },
    }),
    201,
    'tax credit',
  );
  expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/elections`, {
      body: { electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' },
    }),
    201,
    'regime election',
  );
  for (const [factCode, value] of [
    ['ITR_DUE_DATE', '2026-07-31'],
    ['ITR_FILING_DATE', '2026-07-31'],
  ]) {
    const fact = expectStatus(
      await api(session, 'POST', `/api/v1/tax-cases/${caseId}/facts`, {
        body: { factCode, value, valueType: 'DATE' },
      }),
      201,
      `fact ${factCode}`,
    );
    expectStatus(
      await api(session, 'POST', `/api/v1/tax-cases/${caseId}/facts/${fact.id}/confirm`),
      201,
      `confirm fact ${factCode}`,
    );
  }

  const requirements = expectStatus(
    await api(session, 'GET', `/api/v1/tax-cases/${caseId}/input-snapshot-requirements`),
    200,
    'snapshot requirements',
  );
  if (requirements.status !== 'COMPLETE') {
    fail(
      `snapshot requirements are ${requirements.status}: ${JSON.stringify(requirements.blockers)}`,
    );
  }
  const snapshot = expectStatus(
    await api(session, 'POST', `/api/v1/tax-cases/${caseId}/input-snapshots`),
    201,
    'create snapshot',
  );
  return snapshot.id;
}

async function prepareFinalComputation(preparer, pdf, label) {
  const caseId = await createCase(preparer, label);
  const document = await uploadForm16(preparer, caseId, pdf);
  await reviewFact(preparer, document.documentId, document.facts.get('TDS_DEDUCTED').id, {
    decision: 'ACCEPT',
    note: 'Synthetic Form 16 Part B agrees with the tax credit',
  });
  await reviewFact(preparer, document.documentId, document.facts.get('SALARY_TAXABLE').id, {
    decision: 'ACCEPT',
    note: 'Synthetic Form 16 Part B salary figure',
  });
  const snapshotId = await confirmInputs(preparer, caseId, document.documentId);

  let etag = '"1"';
  for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
    const transition = await api(preparer, 'PATCH', `/api/v1/tax-cases/${caseId}`, {
      body: { status },
      headers: { 'if-match': etag },
    });
    expectStatus(transition, 200, `case transition ${status}`);
    etag = transition.headers.etag;
  }

  const first = expectStatus(
    await api(preparer, 'POST', `/api/v1/tax-cases/${caseId}/calculations`, {
      body: { ruleReleaseCode: ENGINEERING_RELEASE, snapshotId, mode: 'FINAL' },
    }),
    201,
    'first computation run',
  );
  const second = expectStatus(
    await api(preparer, 'POST', `/api/v1/tax-cases/${caseId}/calculations`, {
      body: {
        ruleReleaseCode: ENGINEERING_RELEASE,
        snapshotId,
        mode: 'FINAL',
        forceNewRun: true,
      },
    }),
    201,
    'second computation run',
  );
  return { caseId, snapshotId, supersededRunId: first.id, activeRunId: second.id };
}

async function prepareSelfApproval(partner, pdf, label) {
  const caseId = await createCase(partner, label);
  const document = await uploadForm16(partner, caseId, pdf);
  await reviewFact(partner, document.documentId, document.facts.get('TDS_DEDUCTED').id, {
    decision: 'ACCEPT',
    note: 'Partner-prepared synthetic Form 16',
  });
  await reviewFact(partner, document.documentId, document.facts.get('SALARY_TAXABLE').id, {
    decision: 'ACCEPT',
    note: 'Partner-prepared synthetic Form 16',
  });
  const snapshotId = await confirmInputs(partner, caseId, document.documentId);
  const run = expectStatus(
    await api(partner, 'POST', `/api/v1/tax-cases/${caseId}/calculations`, {
      body: { ruleReleaseCode: ENGINEERING_RELEASE, snapshotId, mode: 'PREVIEW' },
    }),
    201,
    'partner preview run',
  );
  return { caseId, runId: run.id };
}

/**
 * One case that exercises every readiness distinction the workspace renders:
 * an unresolved reconciliation difference (warning), a reviewer rejection
 * (genuine blocker) and preparation work that has not started. The tax credit
 * is deliberately 500.00 short of the Form 16 TDS figure.
 */
async function prepareReadinessCase(preparer, reviewer, pdf, label) {
  const caseId = await createCase(preparer, label);
  const document = await uploadForm16(preparer, caseId, pdf);
  await reviewFact(preparer, document.documentId, document.facts.get('TDS_DEDUCTED').id, {
    decision: 'ACCEPT',
    note: 'Synthetic Form 16 Part B tax deducted',
  });
  await reviewFact(preparer, document.documentId, document.facts.get('SALARY_TAXABLE').id, {
    decision: 'ACCEPT',
    note: 'Synthetic Form 16 Part B salary',
  });
  const snapshotId = await confirmInputs(preparer, caseId, document.documentId, '99500.00');
  const run = expectStatus(
    await api(preparer, 'POST', `/api/v1/tax-cases/${caseId}/calculations`, {
      body: { ruleReleaseCode: ENGINEERING_RELEASE, snapshotId, mode: 'PREVIEW' },
    }),
    201,
    'readiness preview run',
  );
  const reconciliation = expectStatus(
    await api(preparer, 'POST', `/api/v1/tax-cases/${caseId}/reconciliations`, {
      body: {
        reconciliationType: 'FORM16_TDS_VS_TAX_CREDITS',
        sourceA: 'FORM_16',
        sourceB: 'TAX_CREDITS',
      },
    }),
    201,
    'readiness reconciliation',
  );
  if (reconciliation.items?.some((item) => item.matchStatus !== 'MATCHED') !== true) {
    fail('readiness reconciliation produced no difference to exercise the warning path');
  }
  const rejection = expectStatus(
    await api(reviewer, 'POST', `/api/v1/tax-cases/${caseId}/calculations/${run.id}/approvals`, {
      body: {
        decision: 'REJECTED',
        note: 'Synthetic rejection: Form 16 TDS and the claimed credit disagree',
      },
    }),
    201,
    'readiness rejection',
  );
  return { caseId, runId: run.id, rejectionId: rejection.id, reconciliationId: reconciliation.id };
}

async function prepareWorkflows(sessions, pdf) {
  const preparer = sessions.get('dev-preparer');
  const reviewer = sessions.get('dev-reviewer');
  const partner = sessions.get('dev-partner');

  const documentCaseId = await createCase(preparer, 'E2E Document Review Client');
  const document = await uploadForm16(preparer, documentCaseId, pdf);

  const computation = await prepareFinalComputation(preparer, pdf, 'E2E Computation Review Client');
  const selfApproval = await prepareSelfApproval(partner, pdf, 'E2E Partner Run Client');
  const readiness = await prepareReadinessCase(
    preparer,
    reviewer,
    pdf,
    'E2E Readiness Review Client',
  );
  const imports = await prepareImportsCase(preparer);
  const pipeline = await prepareImportsCase(preparer);

  return {
    generatedAt: new Date().toISOString(),
    webUrl: WEB_URL,
    databaseName: RUN_DATABASE,
    storageStateDir: STORAGE_DIR,
    document: {
      caseId: documentCaseId,
      documentId: document.documentId,
      filename: 'form16-e2e.pdf',
      facts: Object.fromEntries(
        [...document.facts.keys()].map((code) => [code, document.facts.get(code).id]),
      ),
    },
    computation,
    selfApproval,
    readiness,
    imports,
    pipeline,
  };
}

try {
  await main();
} catch (error) {
  console.error(`e2e: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (process.env.E2E_KEEP_STACK === '1') {
    log('E2E_KEEP_STACK=1: leaving services running');
  } else {
    stopServices();
  }
  if (process.env.E2E_KEEP_DATABASE === '1') {
    log(`E2E_KEEP_DATABASE=1: leaving ${RUN_DATABASE} in place`);
  } else if (runMigrationUrl && process.env.E2E_KEEP_STACK !== '1') {
    await dropRunDatabase().catch((error) => {
      log(`run database ${RUN_DATABASE} was not dropped: ${error.message}`);
    });
  }
  if (apiFailure) process.exitCode = 1;
}

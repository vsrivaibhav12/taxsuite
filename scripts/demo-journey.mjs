#!/usr/bin/env node
/**
 * Synthetic end-to-end demo case for a running development stack.
 *
 *   pnpm dev:auth                          # start the stack first
 *   pnpm demo:journey                      # stop after the preparer's work
 *   pnpm demo:journey -- --through-review  # also record the reviewer's decisions
 *
 * Goes through the real API with real sessions (development IdP, CSRF, RBAC); there is
 * no shortcut around any guard. It creates one synthetic client and case, uploads a
 * synthetic Form 16, accepts the extracted facts, enters the schedules, records the
 * dates and regime, takes an input snapshot and creates an engineering preview.
 *
 * Everything here is synthetic and NOT A TAX RESULT: only the engineering release
 * ENGINE-TEST-NON-STATUTORY exists, and the review package is never exportable while
 * Gates A/B/C are open. The script never submits, e-verifies or exports anything (R11, R14).
 */
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { request } from '@playwright/test';

const ROOT = process.cwd();
const WEB_URL = process.env.DEMO_WEB_URL ?? 'http://127.0.0.1:3000';
const IDP_URL = process.env.DEMO_IDP_URL ?? 'http://127.0.0.1:4000';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const RELEASE = 'ENGINE-TEST-NON-STATUTORY';
const SAFE = new Set(['GET', 'HEAD']);
const throughReview = process.argv.includes('--through-review');

function fail(message) {
  console.error(`demo-journey: ${message}`);
  process.exit(1);
}
function step(message) {
  console.log(`demo-journey: ${message}`);
}

for (const url of [WEB_URL, IDP_URL]) {
  if (!LOOPBACK.has(new URL(url).hostname)) fail(`refusing non-loopback host ${url}`);
}

async function signIn(accountKey) {
  const ctx = await request.newContext({ baseURL: WEB_URL, maxRedirects: 0, timeout: 30_000 });
  const login = await ctx.get('/api/v1/auth/login?returnTo=/').catch(() => null);
  if (!login || login.status() !== 302) {
    fail('the stack is not reachable. Start it with: pnpm dev:auth');
  }
  const authorize = new URL(login.headers().location);
  const state = authorize.searchParams.get('state');
  if (!state) fail('login produced no state');
  const picker = await ctx.get(authorize.toString());
  if (picker.status() !== 200) fail(`authorize page returned ${picker.status()}`);
  const decision = await ctx.post(`${IDP_URL}/authorize/decision`, {
    form: { state, account: accountKey },
  });
  if (decision.status() !== 302) fail(`IdP decision returned ${decision.status()}`);
  const callback = await ctx.get(decision.headers().location);
  if (callback.status() !== 302) fail(`callback returned ${callback.status()}`);
  const cookies = (await ctx.storageState()).cookies;
  const csrf = cookies.find((c) => c.name === 'taxsuite_csrf')?.value;
  if (!csrf || !cookies.some((c) => c.name === 'taxsuite_session')) fail('no session cookies');
  return { ctx, csrf };
}

async function api(session, method, url, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (!SAFE.has(method)) headers['x-csrf-token'] = session.csrf;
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
    /* keep text */
  }
  return { status: response.status(), headers: response.headers(), body };
}

function ok(response, expected, label) {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(response.status)) {
    const detail =
      typeof response.body === 'string' ? response.body : JSON.stringify(response.body);
    fail(
      `${label}: expected ${allowed.join('/')}, got ${response.status} — ${detail?.slice(0, 400)}`,
    );
  }
  return response.body;
}

/** Deterministic synthetic Form 16 layout (the same text layout the parser's tests use). */
async function buildForm16Pdf() {
  const requireFromApi = createRequire(path.join(ROOT, 'apps', 'api', 'package.json'));
  const PDFDocument = requireFromApi('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const finished = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.font('Helvetica-Bold').fontSize(16).text('FORM 16', 50, 50);
  doc.fontSize(11).text('PART A - DETAILS OF DEDUCTOR AND EMPLOYEE', 50, 90);
  doc.font('Helvetica').fontSize(10);
  let y = 120;
  for (const line of [
    'Assessment Year: 2026-27',
    'Name and address of the Employer',
    'Example Analytics Pvt Ltd',
    'TAN of the Deductor: HYDE01234B',
    'Name and address of the Employee',
    'Synthetic Employee',
    'PAN of the Employee: SYNTH-PAN-0001',
  ]) {
    doc.text(line, 50, y);
    y += 20;
  }
  doc.addPage();
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART B - DETAILS OF SALARY PAID AND TAX DEDUCTED', 50, 50);
  doc.font('Helvetica').fontSize(10);
  y = 90;
  for (const line of [
    '1. Gross Salary 1,500,000.00',
    '2. Allowances exempt under section 10 0.00',
    '3. Perquisites 0.00',
    '4. Income chargeable under the head Salaries 1,500,000.00',
    '5. Total tax deducted 100,000.00',
    'Name of the Deductor: Example Analytics Pvt Ltd',
  ]) {
    doc.text(line, 50, y);
    y += 20;
  }
  doc.end();
  return finished;
}

async function main() {
  const label = `Demo Journey ${randomBytes(3).toString('hex').toUpperCase()}`;
  const preparer = await signIn('dev-preparer');

  step(`creating synthetic client "${label}" and an FY2025-26 case`);
  const client = ok(
    await api(preparer, 'POST', '/api/v1/clients', {
      body: { clientKind: 'INDIVIDUAL', displayName: label },
    }),
    201,
    'create client',
  );
  const taxCase = ok(
    await api(preparer, 'POST', '/api/v1/tax-cases', {
      body: { clientId: client.id, periodCode: 'FY2025-26', purpose: 'ORIGINAL' },
    }),
    201,
    'create case',
  );
  const caseId = taxCase.id;
  const base = `/api/v1/tax-cases/${caseId}`;

  step('uploading a synthetic Form 16 and extracting facts');
  const pdf = await buildForm16Pdf();
  const intent = ok(
    await api(preparer, 'POST', `${base}/documents/upload-intents`, {
      body: {
        filename: 'demo-form16.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        documentType: 'FORM_16',
      },
    }),
    201,
    'upload intent',
  );
  const upload = ok(
    await api(preparer, 'PUT', intent.uploadUrl, {
      raw: pdf,
      headers: { 'content-type': 'application/octet-stream' },
    }),
    200,
    'upload bytes',
  );
  const registered = ok(
    await api(preparer, 'POST', `${base}/documents`, {
      headers: { 'idempotency-key': `demo-${randomBytes(6).toString('hex')}` },
      body: {
        documentType: 'FORM_16',
        filename: 'demo-form16.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        uploadToken: intent.uploadToken,
        sha256: upload.sha256,
      },
    }),
    202,
    'register document',
  );
  if (registered.job?.status !== 'SUCCEEDED') fail(`extraction: ${JSON.stringify(registered.job)}`);
  const extraction = ok(
    await api(preparer, 'GET', `/api/v1/documents/${intent.documentId}/extraction`),
    200,
    'read extraction',
  );
  const facts = new Map(extraction.runs[0].facts.map((f) => [f.factCode, f]));

  step('preparer confirms the material extracted facts (R12)');
  for (const code of ['TDS_DEDUCTED', 'SALARY_TAXABLE']) {
    ok(
      await api(
        preparer,
        'POST',
        `/api/v1/documents/${intent.documentId}/extracted-facts/${facts.get(code).id}/review`,
        { body: { decision: 'ACCEPT', note: `Checked ${code} against the synthetic Form 16` } },
      ),
      201,
      `review ${code}`,
    );
  }

  step('entering salary, TDS credit, regime and dates');
  ok(
    await api(preparer, 'POST', `${base}/income-items`, {
      body: {
        headCode: 'SALARY',
        sourceName: 'Example Analytics Pvt Ltd',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        sourceDocumentId: intent.documentId,
        sourceReference: 'Form 16 Part B',
      },
    }),
    201,
    'salary',
  );
  ok(
    await api(preparer, 'POST', `${base}/tax-credits`, {
      body: {
        creditType: 'TDS',
        deductorOrBank: 'Example Analytics Pvt Ltd',
        amountClaimed: '100000.00',
        sourceDocumentId: intent.documentId,
      },
    }),
    201,
    'tds credit',
  );
  ok(
    await api(preparer, 'POST', `${base}/elections`, {
      body: { electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' },
    }),
    201,
    'regime',
  );
  for (const [factCode, value] of [
    ['ITR_DUE_DATE', '2026-07-31'],
    ['ITR_FILING_DATE', '2026-07-31'],
  ]) {
    const fact = ok(
      await api(preparer, 'POST', `${base}/facts`, {
        body: { factCode, value, valueType: 'DATE' },
      }),
      201,
      factCode,
    );
    ok(await api(preparer, 'POST', `${base}/facts/${fact.id}/confirm`), 201, `confirm ${factCode}`);
  }

  const requirements = ok(
    await api(preparer, 'GET', `${base}/input-snapshot-requirements`),
    200,
    'requirements',
  );
  if (requirements.status !== 'COMPLETE') {
    fail(`snapshot requirements ${requirements.status}: ${JSON.stringify(requirements.blockers)}`);
  }
  const snapshot = ok(await api(preparer, 'POST', `${base}/input-snapshots`), 201, 'snapshot');

  step('moving the case to READY_FOR_REVIEW and creating the engineering preview');
  let etag = taxCase.etag ?? (await api(preparer, 'GET', base)).headers.etag;
  for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
    const response = await api(preparer, 'PATCH', base, {
      body: { status },
      headers: { 'if-match': etag },
    });
    ok(response, 200, `transition ${status}`);
    etag = response.headers.etag;
  }
  const run = ok(
    await api(preparer, 'POST', `${base}/calculations`, {
      body: { ruleReleaseCode: RELEASE, snapshotId: snapshot.id, mode: 'PREVIEW' },
    }),
    201,
    'calculation run',
  );

  const urls = {
    case: `${WEB_URL}/cases/${caseId}`,
    run: `${WEB_URL}/cases/${caseId}/calculations/${run.id}`,
    draft: `${WEB_URL}/cases/${caseId}/calculations/${run.id}/return-draft`,
    identity: `${WEB_URL}/clients/${client.id}/taxpayer-identity`,
  };

  if (throughReview) {
    step('reviewer records the engineering acknowledgement of the run');
    const reviewer = await signIn('dev-reviewer');
    ok(
      await api(reviewer, 'POST', `${base}/calculations/${run.id}/approvals`, {
        body: { decision: 'APPROVED', note: 'Engineering acknowledgement of the demo run' },
      }),
      201,
      'run approval',
    );
    step('preparer freezes the ITR-1 draft; reviewer acknowledges its exact payload hash');
    const pkg = ok(
      await api(preparer, 'POST', `${base}/calculations/${run.id}/return-packages`),
      [200, 201],
      'freeze package',
    );
    ok(
      await api(reviewer, 'POST', `${base}/return-packages/${pkg.id}/reviews`, {
        body: {
          decision: 'APPROVED',
          note: 'Read the exact payload and mapping',
          payloadSha256: pkg.payloadSha256,
        },
      }),
      201,
      'package review',
    );
    urls.package = `${WEB_URL}/cases/${caseId}/return-packages/${pkg.id}`;
  }

  console.log('\nDemo case ready (synthetic data; NOT A TAX RESULT).');
  console.log(`  client   ${label}`);
  for (const [name, url] of Object.entries(urls)) console.log(`  ${name.padEnd(8)} ${url}`);
  console.log(
    throughReview
      ? '\nBoth reviewer decisions are recorded. Export and filing stay locked behind Gates A/B/C.'
      : '\nNext as the reviewer: decide the run, then freeze and acknowledge the package (see docs/RUNBOOK_CLIENT_TO_FINALIZATION.md).',
  );
  await preparer.ctx.dispose();
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));

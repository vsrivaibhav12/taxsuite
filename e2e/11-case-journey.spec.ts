import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import {
  canvasUrl,
  capture,
  csrfToken,
  fullSchedule,
  openDrawer,
  sheetCard,
  state,
  storageState,
} from './helpers';
import { AIS, FORM26AS, PREFILL } from './import-fixtures';
import { importFile, openDecision, recordDecision, section } from './import-helpers';

/**
 * One synthetic taxpayer case taken from creation to an independent reviewer
 * decision, in the browser, with the negative paths a preparer or an attacker
 * would try along the way. Everything is synthetic; nothing is a tax result.
 *
 * Source documents, ITR schemas and portal formats are not involved. Imports use
 * the TaxSuite contract fixtures, never an official download.
 */
test.describe.configure({ mode: 'serial' });

const RUN = randomBytes(3).toString('hex').toUpperCase();
const CLIENT_NAME = `Synthetic Journey ${RUN}`;
const EMPLOYER = 'Synthetic Employer Pvt Ltd';

const journey = {
  caseId: '',
  documentId: '',
  salaryItemId: '',
  savingsItemId: '',
  snapshotA: { id: '', sha256: '', text: '' },
  snapshotB: { id: '', sha256: '' },
  runA: '',
  runB: '',
  /** Sequence number of the run that is submitted for review. */
  seqB: 0,
};

// `caseUrl` addresses the case's sub-pages (calculations); the workspace is the canvas.
const caseUrl = () => `/cases/${journey.caseId}`;
const workspaceUrl = () => canvasUrl(journey.caseId);
// The imports section lives in the AIS / Docs dock; the deep link opens it.
const importsUrl = () => `${workspaceUrl()}?drawer=ais`;
const api = (path: string) => `/api/v1/tax-cases/${journey.caseId}${path}`;

interface RunView {
  id: string;
  runSequence: number;
  status: string;
  snapshotId: string;
  snapshotSha256: string;
  outputSha256: string;
  resultStatus: string;
  supersededByRunId: string | null;
  blockers: Array<{ code: string }>;
  approvals: Array<{
    decision: string;
    approverId: string;
    snapshotSha256: string;
    outputSha256: string;
    invalidatedAt: string | null;
  }>;
  activeApproval: { decision: string } | null;
}

async function write(
  page: Page,
  method: 'POST' | 'PATCH' | 'PUT',
  url: string,
  options: { body?: unknown; headers?: Record<string, string>; raw?: Buffer } = {},
) {
  const headers: Record<string, string> = {
    'x-csrf-token': await csrfToken(page),
    ...(options.headers ?? {}),
  };
  if (options.body !== undefined && !headers['content-type']) {
    headers['content-type'] = 'application/json';
  }
  const data =
    options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  const init = { headers, ...(data === undefined ? {} : { data }) };
  if (method === 'POST') return page.request.post(url, init);
  if (method === 'PUT') return page.request.put(url, init);
  return page.request.patch(url, init);
}

async function runs(page: Page): Promise<RunView[]> {
  const response = await page.request.get(api('/calculations?limit=25'));
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: RunView[] }).items;
}

async function snapshotPayload(page: Page, id: string): Promise<{ sha256: string; text: string }> {
  const response = await page.request.get(api(`/input-snapshots/${id}`));
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { sha256: string; payload: unknown };
  return { sha256: body.sha256, text: JSON.stringify(body.payload) };
}

function readinessCard(page: Page, code: 'preparation' | 'tax-data' | 'approval') {
  return page.locator(`[data-readiness="${code}"]`);
}

/** Creates a snapshot and engineering preview through the workspace and returns the snapshot hash. */
async function createPreview(page: Page): Promise<string> {
  const area = await openDrawer(page, 'Explain');
  await area
    .getByRole('button', { name: /^(Prepare preview|Check again)$/ })
    .first()
    .click();
  await expect(area.getByText('Inputs the next preview will use')).toBeVisible();
  // The journey resolves every blocking requirement; an override box means one is still open.
  await expect(area.getByLabel('Reason for previewing incomplete data')).toHaveCount(0);
  await area.getByRole('button', { name: /^Create preview$/ }).click();
  await expect(area.getByText('Inputs used by this run')).toBeVisible();
  await expect(area.getByText('It is not a tax result.')).toBeVisible();
  const sha = await area.locator('code[title]').first().getAttribute('title');
  expect(sha).toMatch(/^[0-9a-f]{64}$/);
  return sha as string;
}

async function addOtherSource(
  page: Page,
  category: string,
  name: string,
  amount: string,
  reference: string,
) {
  const income = await fullSchedule(sheetCard(page, 'Income from other sources'));
  await income.getByRole('button', { name: 'Add other source' }).click();
  const form = income.getByRole('form', { name: 'Add other source' });
  await form.getByLabel('Category').selectOption({ label: category });
  await form.getByLabel(/^(Bank or institution|Company, fund or payer)$/).fill(name);
  await form.getByLabel('Amount received').fill(amount);
  await form.getByLabel('Source reference').fill(reference);
  await form.getByRole('button', { name: 'Add entry' }).click();
  await expect(income.getByText('Other-source entry added.')).toBeVisible();
}

test.describe('preparer: set up the case', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('creates a synthetic client and a tax case through the wizard', async ({ page }) => {
    await page.goto('/cases/new/wizard');
    await expect(page.getByLabel('Search client masters')).toBeEditable();
    await page.getByRole('button', { name: 'Create a new client master' }).click();
    await page.getByLabel('Display name (required)').fill(CLIENT_NAME);
    await page.getByRole('button', { name: 'Create client master' }).click();
    await expect(page.getByText(`Selected client: ${CLIENT_NAME}`)).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: /Step 2 of 6/ })).toBeVisible();
    await expect(
      page.getByText(/Loaded from the stored profile|No profile recorded yet\./),
    ).toBeVisible();
    await page.getByLabel('Default residential status').fill('Resident');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: /Step 3 of 6/ })).toBeVisible();
    await page.locator('input[name="tax-period"][value="FY2025-26"]').check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: /Step 4 of 6/ })).toBeVisible();
    await page.getByLabel(/^Reviewer/).selectOption({ label: 'Dev Reviewer (REVIEWER)' });
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: /Step 5 of 6/ })).toBeVisible();
    await page.getByRole('checkbox', { name: /^Salary/ }).check();
    await page.getByRole('checkbox', { name: /^Other sources/ }).check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: /Step 6 of 6/ })).toBeVisible();
    await page.getByRole('button', { name: 'Create case' }).click();
    await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);
    journey.caseId = page.url().split('/').at(-2) as string;

    await expect(page.getByText(CLIENT_NAME).first()).toBeVisible();
    const review = await openDrawer(page, 'Review & Sign');
    await expect(review.getByRole('region', { name: 'Case status' })).toContainText('Draft');
    await capture(page, '40-journey-new-case.png');
  });

  test('an empty case is not ready, refuses a snapshot and cannot be submitted for review', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const review = await openDrawer(page, 'Review & Sign');
    await expect(readinessCard(page, 'tax-data')).toHaveAttribute('data-state', 'NOT_STARTED');
    await expect(readinessCard(page, 'approval')).toHaveAttribute('data-state', 'NOT_STARTED');

    // The case is DRAFT: the only forward step offered is to start collecting.
    const status = review.getByRole('region', { name: 'Case status' });
    await expect(status.getByRole('button')).toHaveCount(1);
    await expect(
      status.getByRole('button', { name: 'Start collecting information' }),
    ).toBeVisible();

    // The server refuses a snapshot with nothing confirmed, whatever the browser shows.
    const snapshot = await write(page, 'POST', api('/input-snapshots'), { body: {} });
    expect(snapshot.ok()).toBe(false);
    const list = await page.request.get(api('/input-snapshots'));
    expect(((await list.json()) as { items: unknown[] }).items).toHaveLength(0);

    // Skipping the workflow is refused too: DRAFT cannot jump to READY_FOR_REVIEW.
    const caseResponse = await page.request.get(`/api/v1/tax-cases/${journey.caseId}`);
    const etag = caseResponse.headers()['etag'] as string;
    const jump = await write(page, 'PATCH', `/api/v1/tax-cases/${journey.caseId}`, {
      body: { status: 'READY_FOR_REVIEW' },
      headers: { 'content-type': 'application/merge-patch+json', 'if-match': etag },
    });
    expect(jump.status()).toBe(409);

    // Mandatory salary fields are enforced before any request is made.
    await page.keyboard.press('Escape');
    const income = sheetCard(page, 'Income from salary and HRA');
    await income.getByRole('button', { name: 'Add salary' }).click();
    const form = income.getByRole('form', { name: 'Add salary' });
    await form.getByRole('button', { name: 'Add salary' }).click();
    await expect(form.getByRole('alert').first()).toBeVisible();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(income.getByRole('row', { name: /Synthetic/ })).toHaveCount(0);
  });

  test('uploads a synthetic Form 16 and confirms two of its facts', async ({ page }) => {
    const pdf = readFileSync(state.fixtures.form16Path);
    const intent = await write(page, 'POST', api('/documents/upload-intents'), {
      body: {
        filename: 'form16-journey.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        documentType: 'FORM_16',
      },
    });
    expect(intent.status()).toBe(201);
    const issued = (await intent.json()) as {
      documentId: string;
      uploadUrl: string;
      uploadToken: string;
    };
    const upload = await write(page, 'PUT', issued.uploadUrl, {
      raw: pdf,
      headers: { 'content-type': 'application/octet-stream' },
    });
    expect(upload.status()).toBe(200);
    const stored = (await upload.json()) as { sha256: string };
    const registered = await write(page, 'POST', api('/documents'), {
      headers: { 'idempotency-key': `journey-${RUN}` },
      body: {
        documentType: 'FORM_16',
        filename: 'form16-journey.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        uploadToken: issued.uploadToken,
        sha256: stored.sha256,
      },
    });
    expect(registered.status()).toBe(202);
    journey.documentId = issued.documentId;

    await page.goto(`/review/${journey.documentId}`);
    const fact = (code: string) => page.locator('.fact-row').filter({ hasText: code });
    for (const code of ['TDS_DEDUCTED', 'SALARY_TAXABLE']) {
      await fact(code).click();
      await page.getByLabel(/Reason/).fill('Matches the synthetic Form 16 Part B');
      await page.getByRole('button', { name: 'Record accept' }).click();
      await expect(fact(code)).toContainText('ACCEPTED');
    }
  });

  test('records salary, other income, a deduction, TDS and the regime', async ({ page }) => {
    await page.goto(workspaceUrl());
    const income = sheetCard(page, 'Income from salary and HRA');

    await income.getByRole('button', { name: 'Add salary' }).click();
    const salary = income.getByRole('form', { name: 'Add salary' });
    await salary.getByLabel('Employer').fill(EMPLOYER);
    await salary.getByLabel('Gross salary').fill('1500000.00');
    await salary.getByLabel('Source reference').fill('Synthetic Form 16 Part B');
    await salary.getByLabel('Source document').selectOption({ index: 1 });
    await salary.getByRole('button', { name: 'Add salary' }).click();
    await expect(income.getByText('Salary item added.')).toBeVisible();

    await addOtherSource(
      page,
      'Savings account interest',
      'Synthetic Savings Bank',
      '12500.00',
      'Bank certificate',
    );
    await addOtherSource(
      page,
      'Fixed deposit interest',
      'Synthetic FD Bank',
      '31000.00',
      'FD certificate',
    );

    const deductions = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
    await deductions.getByRole('button', { name: 'Add deduction claim' }).click();
    const claim = deductions.getByRole('form', { name: 'Add deduction claim' });
    await claim.getByLabel('Provision').selectOption('SEC_80C');
    await claim.getByLabel('Amount claimed').fill('150000.00');
    await claim.getByLabel('Evidence status').selectOption('SUPPORTED');
    await claim.getByLabel('Source reference').fill('Synthetic premium receipts');
    await claim.getByRole('button', { name: 'Add claim' }).click();
    await expect(deductions.getByText('Deduction claim added.')).toBeVisible();

    const credits = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
    await credits.getByRole('button', { name: 'Add tax credit' }).click();
    const credit = credits.getByRole('form', { name: 'Add tax credit' });
    await credit.getByLabel('Amount claimed').fill('100000.00');
    await credit.getByLabel('Deductor').fill(EMPLOYER);
    await credit.getByLabel('TDS certificate or Form 16/16A reference').fill('Synthetic Form 16');
    const creditDocument = credit.getByLabel('Source document');
    if (await creditDocument.count()) await creditDocument.selectOption({ index: 1 });
    await credit.getByRole('button', { name: 'Add credit' }).click();
    await expect(credits.getByText('Tax credit added.')).toBeVisible();

    const elections = sheetCard(page, 'Regime and elections');
    await elections.getByRole('button', { name: 'Add election' }).click();
    const election = elections.getByRole('form', { name: 'Add election' });
    await election.getByLabel('Election').selectOption('REGIME_PREFERENCE');
    await election.getByLabel('Selected value').fill('OLD_REGIME');
    await election.getByLabel('Effective from').fill('2025-04-01');
    await election.getByLabel('Source reference').fill('Synthetic regime declaration');
    await election.getByRole('button', { name: 'Record election' }).click();
    await expect(elections.getByText('Election recorded.')).toBeVisible();

    await page.reload();
    await expect(income.getByRole('row').filter({ hasText: EMPLOYER })).toHaveCount(1);
    const others = await fullSchedule(sheetCard(page, 'Income from other sources'));
    await expect(others.getByRole('row').filter({ hasText: 'Synthetic' })).toHaveCount(2);
    const items = await page.request.get(api('/income-items'));
    const body = (await items.json()) as {
      items: Array<{ id: string; headCode: string; sourceName: string }>;
    };
    journey.salaryItemId = body.items.find((item) => item.headCode === 'SALARY')?.id ?? '';
    journey.savingsItemId =
      body.items.find((item) => item.sourceName === 'Synthetic Savings Bank')?.id ?? '';
    expect(journey.salaryItemId).not.toBe('');
    await capture(page, '41-journey-schedules.png');
  });

  test('a stale If-Match is refused and the newer value survives', async ({ page }) => {
    const url = api(`/income-items/${journey.salaryItemId}`);
    const current = await page.request.get(url);
    const etag = current.headers()['etag'] as string;
    const headers = { 'content-type': 'application/merge-patch+json', 'if-match': etag };

    const first = await write(page, 'PATCH', url, { body: { description: 'First edit' }, headers });
    expect(first.status()).toBe(200);
    const second = await write(page, 'PATCH', url, {
      body: { description: 'Stale edit' },
      headers,
    });
    expect(second.status()).toBe(412);
    const after = (await (await page.request.get(url)).json()) as { description?: string };
    expect(after.description).toBe('First edit');
  });

  test('an unknown case id is unavailable instead of showing another firm', async ({ page }) => {
    const missing = '99999999-9999-4999-8999-999999999999';
    expect((await page.request.get(`/api/v1/tax-cases/${missing}`)).status()).toBe(404);
    const facts = await page.request.get(`/api/v1/tax-cases/${missing}/facts`);
    if (facts.ok()) expect(((await facts.json()) as { items: unknown[] }).items).toHaveLength(0);
    await page.goto(`/cases/${missing}`);
    await expect(page).toHaveURL(/\/canvas$/);
    await expect(page.getByRole('heading', { name: 'Case unavailable' })).toBeVisible();
  });
});

test.describe('preparer: imports and reconciliation', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('imports three contract fixtures and compares them with the entered data', async ({
    page,
  }) => {
    await page.goto(importsUrl());
    const area = section(page);
    await importFile(page, 'Annual Information Statement (AIS)', {
      name: 'ais-journey.json',
      mimeType: 'application/json',
      body: JSON.stringify(AIS),
    });
    await expect(area.getByText('read as taxsuite.ais.v1')).toBeVisible();
    await importFile(page, 'Form 26AS tax credit statement', {
      name: 'form26as-journey.csv',
      mimeType: 'text/csv',
      body: FORM26AS,
    });
    await expect(area.getByText('read as taxsuite.form26as.v1')).toBeVisible();
    await importFile(page, 'Taxpayer prefill', {
      name: 'prefill-journey.json',
      mimeType: 'application/json',
      body: JSON.stringify(PREFILL),
    });
    await expect(area.getByText('read as taxsuite.prefill.v1')).toBeVisible();

    // Imported evidence stays a proposal: no imported fact is confirmed yet.
    const facts = await page.request.get(api('/facts?status=CONFIRMED'));
    const confirmed = ((await facts.json()) as { items: Array<{ factCode: string }> }).items;
    expect(confirmed.some((fact) => /^(AIS|FORM26AS|PREFILL)\./.test(fact.factCode))).toBe(false);

    await area.getByRole('button', { name: 'Compare imports with entered data' }).click();
    await expect(area.getByRole('status').filter({ hasText: /comparisons?:/ })).toBeVisible();
    await area.getByLabel('Show open items only').uncheck();
    await expect(area.getByRole('row').filter({ hasText: 'Salary: entered vs AIS' })).toContainText(
      'Matched',
    );
    await expect(
      area.getByRole('row').filter({ hasText: 'Fixed deposit interest: entered vs AIS' }),
    ).toContainText('Difference');
    await capture(page, '42-journey-reconciliation.png');
  });
});

test.describe('reviewer: reconciliation decisions', () => {
  test.use({ storageState: storageState('dev-reviewer') });

  test('decides each open difference; only decided records become confirmed facts', async ({
    page,
  }) => {
    await page.goto(importsUrl());
    const area = section(page);

    let form = await openDecision(page, 'Fixed deposit interest: entered vs AIS');
    await form.getByLabel('Accept').check();
    await form.getByLabel('Reason (recorded with the decision)').fill('FD certificate checked');
    await recordDecision(form);

    form = await openDecision(page, 'TDS 194A');
    await form.getByLabel('Correct').check();
    await form.getByLabel('Reason (recorded with the decision)').fill('Certificate shows 3500.00');
    await form.getByLabel('Corrected amount (taxDeducted)').fill('3500.00');
    await recordDecision(form);

    form = await openDecision(page, 'Residential status: prefill vs client and case');
    await form.getByLabel('Escalate').check();
    await form.getByLabel('Reason (recorded with the decision)').fill('Ask for residency proof');
    await recordDecision(form);

    await area.getByLabel('Show open items only').uncheck();
    await expect(
      area.getByRole('row').filter({ hasText: 'Fixed deposit interest: entered vs AIS' }),
    ).toContainText('Accepted');
    await expect(area.getByRole('row').filter({ hasText: 'TDS 194A' })).toContainText('Corrected');
    await expect(
      area.getByRole('row').filter({ hasText: 'Residential status: prefill vs client and case' }),
    ).toContainText('Escalated');

    const facts = await page.request.get(api('/facts?status=CONFIRMED'));
    const codes = ((await facts.json()) as { items: Array<{ factCode: string }> }).items.map(
      (fact) => fact.factCode,
    );
    expect(codes.some((code) => code.startsWith('AIS.FD_INTEREST_ENTRY.'))).toBe(true);
    expect(codes.some((code) => code.startsWith('FORM26AS.TDS_ENTRY.'))).toBe(true);
    expect(codes).not.toContain('PREFILL.RESIDENTIAL_STATUS');
  });
});

test.describe('preparer: snapshot, computation and submission', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('an escalation shows as a reviewer decision, not as resolved', async ({ page }) => {
    await page.goto(workspaceUrl());
    const review = await openDrawer(page, 'Review & Sign');
    await expect(
      review
        .getByRole('region', { name: 'Missing information' })
        .getByText('Reviewer decision', { exact: true }),
    ).toBeVisible();
    await expect(
      review.getByText('Escalated differences await a reviewer decision').first(),
    ).toBeVisible();
    const overall = page.getByTestId('overall-readiness');
    await expect(overall).toContainText('No snapshot yet');
    await capture(page, '48-readiness-review-required.png');
  });

  test('creates an immutable snapshot and an engineering run from confirmed inputs', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const sha = await createPreview(page);

    const list = (
      (await (await page.request.get(api('/input-snapshots'))).json()) as {
        items: Array<{ id: string; sha256: string }>;
      }
    ).items;
    expect(list).toHaveLength(1);
    expect(list[0]?.sha256).toBe(sha);
    journey.snapshotA = {
      id: list[0]?.id as string,
      ...(await snapshotPayload(page, list[0]?.id as string)),
    };

    const all = await runs(page);
    expect(all).toHaveLength(1);
    journey.runA = all[0]?.id as string;
    expect(all[0]).toMatchObject({
      status: 'SUCCEEDED',
      resultStatus: 'NOT_A_TAX_RESULT',
      snapshotSha256: sha,
    });
    await expect(page.getByText('NOT A TAX RESULT').first()).toBeVisible();
    await capture(page, '43-journey-first-run.png');
  });

  test('a change after the snapshot leaves the snapshot untouched and is flagged', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const income = await fullSchedule(sheetCard(page, 'Income from other sources'));
    const row = income.getByRole('row').filter({ hasText: 'Synthetic Savings Bank' });
    await row.getByRole('button', { name: 'Edit' }).click();
    const form = income.getByRole('form', { name: 'Edit other source' });
    await form.getByLabel('Amount received').fill('12600.00');
    await expect(
      form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
    ).toBeVisible();
    await form.getByRole('button', { name: 'Close' }).click();

    await page.reload();
    const review = await openDrawer(page, 'Review & Sign');
    await expect(
      review.getByText('Inputs changed after the latest snapshot').first(),
    ).toBeVisible();
    await expect(page.getByTestId('overall-readiness')).toContainText('is stale');
    await capture(page, '49-readiness-stale-snapshot.png');

    const unchanged = await snapshotPayload(page, journey.snapshotA.id);
    expect(unchanged.sha256).toBe(journey.snapshotA.sha256);
    expect(unchanged.text).toBe(journey.snapshotA.text);
    expect(unchanged.text).not.toContain('12600.00');
  });

  test('a new snapshot and run supersede the earlier ones without altering them', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const sha = await createPreview(page);
    expect(sha).not.toBe(journey.snapshotA.sha256);

    const list = (
      (await (await page.request.get(api('/input-snapshots'))).json()) as {
        items: Array<{ id: string; sha256: string }>;
      }
    ).items;
    expect(list).toHaveLength(2);
    const fresh = list.find((entry) => entry.sha256 === sha);
    journey.snapshotB = { id: fresh?.id as string, sha256: sha };
    expect(await snapshotPayload(page, journey.snapshotA.id)).toEqual({
      sha256: journey.snapshotA.sha256,
      text: journey.snapshotA.text,
    });

    const all = await runs(page);
    const first = all.find((run) => run.runSequence === 1) as RunView;
    const second = all.find((run) => run.runSequence === 2) as RunView;
    journey.runB = second.id;
    expect(first.supersededByRunId).toBe(second.id);
    expect(second.supersededByRunId).toBeNull();
    expect(first.snapshotSha256).toBe(journey.snapshotA.sha256);
    expect(second.snapshotSha256).toBe(sha);
    const review = await openDrawer(page, 'Review & Sign');
    await expect(review.getByText('Inputs changed after the latest snapshot')).toHaveCount(0);
  });

  test('an open escalation blocks submission in the page and on the server', async ({ page }) => {
    const all = await runs(page);
    journey.seqB = Math.max(...all.map((run) => run.runSequence));

    await page.goto(workspaceUrl());
    const review = await openDrawer(page, 'Review & Sign');
    const status = review.getByRole('region', { name: 'Case status' });
    for (const [action, label] of [
      ['Start collecting information', 'Collecting'],
      ['Mark information collected', 'Processing'],
    ] as const) {
      await status.getByRole('button', { name: action }).click();
      await expect(status).toContainText(label);
    }
    const submit = status.getByRole('button', { name: 'Submit for review' });
    await expect(submit).toBeDisabled();
    const reasons = page.getByTestId('submission-blocked');
    await expect(reasons).toContainText('Escalated differences await a reviewer decision');
    await capture(page, '50-readiness-submission-blocked.png');

    // The button is a convenience: the server refuses the same transition sent directly.
    const current = await page.request.get(`/api/v1/tax-cases/${journey.caseId}`);
    const direct = await write(page, 'PATCH', `/api/v1/tax-cases/${journey.caseId}`, {
      body: { status: 'READY_FOR_REVIEW' },
      headers: {
        'content-type': 'application/merge-patch+json',
        'if-match': current.headers()['etag'] as string,
      },
    });
    expect(direct.status()).toBe(409);
    expect(await direct.text()).toContain('Escalated differences');
  });
});

test.describe('reviewer: resolves the escalation', () => {
  test.use({ storageState: storageState('dev-reviewer') });

  test('records the decision the escalation was waiting for', async ({ page }) => {
    await page.goto(importsUrl());
    const form = await openDecision(page, 'Residential status: prefill vs client and case');
    await form.getByLabel('Accept').check();
    await form
      .getByLabel('Reason (recorded with the decision)')
      .fill('Residency proof received and checked');
    await recordDecision(form);
  });
});

test.describe('preparer: a changed fact makes the snapshot stale, then submission', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('the reviewer decision changed the confirmed facts, so the snapshot is stale', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const review = await openDrawer(page, 'Review & Sign');
    await expect(page.getByTestId('overall-readiness')).toContainText('is stale');
    await expect(page.getByTestId('submission-blocked')).toContainText('no longer matches');
    await expect(
      review.getByRole('region', { name: 'Case status' }).getByRole('button', {
        name: 'Submit for review',
      }),
    ).toBeDisabled();
    const stale = await write(page, 'PATCH', `/api/v1/tax-cases/${journey.caseId}`, {
      body: { status: 'READY_FOR_REVIEW' },
      headers: {
        'content-type': 'application/merge-patch+json',
        'if-match': (await page.request.get(`/api/v1/tax-cases/${journey.caseId}`)).headers()[
          'etag'
        ] as string,
      },
    });
    expect(stale.status()).toBe(409);
  });

  test('a fresh snapshot and run make the case submittable; submission then succeeds', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const sha = await createPreview(page);
    const list = (await (await page.request.get(api('/input-snapshots'))).json()) as {
      items: Array<{ id: string; sha256: string }>;
    };
    const fresh = list.items.find((entry) => entry.sha256 === sha);
    expect(list.items).toHaveLength(3);
    journey.snapshotB = { id: fresh?.id as string, sha256: sha };
    const all = await runs(page);
    const newest = all.find((run) => run.runSequence === journey.seqB + 1) as RunView;
    journey.runB = newest.id;
    journey.seqB = newest.runSequence;

    await page.reload();
    const review = await openDrawer(page, 'Review & Sign');
    const status = review.getByRole('region', { name: 'Case status' });
    await expect(page.getByTestId('overall-readiness')).toContainText('is current');
    await expect(page.getByTestId('submission-blocked')).toHaveCount(0);
    await capture(page, '51-readiness-ready.png');

    await status.getByRole('button', { name: 'Submit for review' }).click();
    await expect(status).toContainText('Ready for review');
    await expect(status.getByRole('button')).toHaveCount(0);
    await expect(status).toContainText('Waiting for the reviewer');
    await capture(page, '44-journey-submitted.png');
  });

  test('the preparer cannot approve or reject the run they made', async ({ page }) => {
    const attempt = await write(page, 'POST', api(`/calculations/${journey.runB}/approvals`), {
      body: { decision: 'APPROVED', note: 'Preparer approving their own run' },
    });
    expect(attempt.status()).toBe(403);
    const view = (await (
      await page.request.get(api(`/calculations/${journey.runB}`))
    ).json()) as RunView;
    expect(view.approvals).toHaveLength(0);
  });
});

test.describe('reviewer: independent review', () => {
  test.use({ storageState: storageState('dev-reviewer') });

  test('finds the case in the reviewer queue and opens the submitted run', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Assignment role').selectOption('reviewer');
    const row = page.getByRole('row').filter({ hasText: CLIENT_NAME });
    await expect(row).toContainText('Ready for review');
    await row.getByRole('link', { name: 'Workspace' }).click();
    await page.waitForURL(workspaceUrl());

    const area = await openDrawer(page, 'Review & Sign');
    const latest = area.getByRole('listitem').filter({ hasText: `Run #${journey.seqB} ·` });
    await latest.getByRole('link', { name: 'Open and decide' }).click();
    await page.waitForURL(new RegExp(`/calculations/${journey.runB}$`));
    await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
  });

  test('inspects the exact snapshot, its provenance and the trace before deciding', async ({
    page,
  }) => {
    await page.goto(`${caseUrl()}/calculations/${journey.runB}`);
    const provenance = page.getByRole('region', { name: 'Pinned provenance' });
    await expect(provenance).toContainText(journey.snapshotB.sha256);

    const submitted = page.getByRole('region', { name: 'Submitted inputs' });
    await expect(submitted.getByText('Inputs in the submitted snapshot')).toBeVisible();
    await expect(submitted).toContainText('1500000.00');
    // The later savings amount is in snapshot B; it is not in snapshot A.
    const sources = submitted.getByRole('table', {
      name: 'Source provenance of submitted entries',
    });
    await expect(
      sources.getByRole('row').filter({ hasText: 'SALARY · Synthetic Employer' }),
    ).toContainText('Source document');
    await expect(
      sources.getByRole('row').filter({ hasText: 'Synthetic Savings Bank' }),
    ).toContainText('Entered manually');
    await expect(page.getByRole('region', { name: 'Computation totals' })).toBeVisible();
    await expect(page.getByText('Computation steps')).toBeVisible();
    await capture(page, '45-journey-reviewer-run.png');
  });

  test('an earlier superseded run cannot be decided', async ({ page }) => {
    const attempt = await write(page, 'POST', api(`/calculations/${journey.runA}/approvals`), {
      body: { decision: 'APPROVED', note: 'Trying to approve a superseded run' },
    });
    expect(attempt.status()).toBe(409);
  });

  test('approves the submitted run; the decision is bound to its hashes', async ({ page }) => {
    await page.goto(`${caseUrl()}/calculations/${journey.runB}`);
    await page.getByRole('radio', { name: 'APPROVED' }).check();
    await page
      .getByLabel(/Decision note/)
      .fill('Reviewed schedules, provenance and trace against the synthetic Form 16');
    await page.getByRole('button', { name: /^Record approved$/ }).click();
    await expect(page.getByText('Active decision: APPROVED')).toBeVisible();
    await expect(page.getByText('ENGINEERING_ACKNOWLEDGEMENT').first()).toBeVisible();
    await capture(page, '46-journey-approved.png');

    const run = (await (
      await page.request.get(api(`/calculations/${journey.runB}`))
    ).json()) as RunView;
    expect(run.activeApproval?.decision).toBe('APPROVED');
    expect(run.approvals).toHaveLength(1);
    expect(run.approvals[0]).toMatchObject({
      snapshotSha256: journey.snapshotB.sha256,
      outputSha256: run.outputSha256,
      invalidatedAt: null,
    });
    // A second approval of the same run is refused.
    const again = await write(page, 'POST', api(`/calculations/${journey.runB}/approvals`), {
      body: { decision: 'APPROVED', note: 'Second approval of the same run' },
    });
    expect(again.status()).toBe(409);
  });
});

test.describe('preparer: changes after approval and a failed run', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('an approved run and both snapshots stay exactly as approved', async ({ page }) => {
    await page.goto(workspaceUrl());
    const review = await openDrawer(page, 'Review & Sign');
    await expect(review.getByRole('region', { name: 'Review decision' })).toContainText('APPROVED');
    const run = (await (
      await page.request.get(api(`/calculations/${journey.runB}`))
    ).json()) as RunView;
    expect(run.snapshotSha256).toBe(journey.snapshotB.sha256);
    expect(await snapshotPayload(page, journey.snapshotA.id)).toEqual({
      sha256: journey.snapshotA.sha256,
      text: journey.snapshotA.text,
    });
  });

  test('a change after approval is flagged and a new run supersedes the approved one', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const income = await fullSchedule(sheetCard(page, 'Income from other sources'));
    const row = income.getByRole('row').filter({ hasText: 'Synthetic Savings Bank' });
    await row.getByRole('button', { name: 'Edit' }).click();
    const form = income.getByRole('form', { name: 'Edit other source' });
    await form.getByLabel('Amount received').fill('12700.00');
    await expect(
      form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
    ).toBeVisible();
    await form.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    const stale = await openDrawer(page, 'Review & Sign');
    await expect(stale.getByText('Inputs changed after the latest snapshot').first()).toBeVisible();

    await createPreview(page);
    const all = await runs(page);
    const approved = all.find((run) => run.id === journey.runB) as RunView;
    const newest = all.find((run) => run.runSequence === journey.seqB + 1) as RunView;
    expect(approved.supersededByRunId).toBe(newest.id);
    // The approval record is kept as history but can no longer be relied on for this run.
    expect(approved.approvals).toHaveLength(1);
    expect(newest.approvals).toHaveLength(0);
    expect(newest.activeApproval).toBeNull();
    const review = await openDrawer(page, 'Review & Sign');
    await expect(review.getByRole('region', { name: 'Review decision' })).not.toContainText(
      'APPROVED',
    );
  });

  test('a second employer blocks the computation and the failed run cannot be approved', async ({
    page,
  }) => {
    await page.goto(workspaceUrl());
    const income = sheetCard(page, 'Income from salary and HRA');
    await income.getByRole('button', { name: 'Add salary' }).click();
    const form = income.getByRole('form', { name: 'Add salary' });
    await form.getByLabel('Employer').fill('Synthetic Second Employer');
    await form.getByLabel('Gross salary').fill('200000.00');
    await form.getByLabel('Source reference').fill('Synthetic second employer');
    await form.getByLabel('Source document').selectOption({ index: 1 });
    await form.getByRole('button', { name: 'Add salary' }).click();
    await expect(income.getByText('Salary item added.')).toBeVisible();

    await page.reload();
    const area = await openDrawer(page, 'Explain');
    await area
      .getByRole('button', { name: /^(Prepare preview|Check again)$/ })
      .first()
      .click();
    await expect(area.getByText('Inputs the next preview will use')).toBeVisible();
    const override = area.getByLabel('Reason for previewing incomplete data');
    if (await override.isVisible()) {
      await override.fill('Synthetic second employer is not supported by the engine');
    }
    await area.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
    await expect(area.getByText('Inputs used by this run')).toBeVisible();

    const all = await runs(page);
    const failed = all.find((run) => run.runSequence === journey.seqB + 2) as RunView;
    expect(failed.status).toBe('FAILED');
    expect(failed.blockers.map((blocker) => blocker.code).join(' ')).toContain(
      'MULTIPLE_EMPLOYERS',
    );
    await openDrawer(page, 'Review & Sign');
    await expect(readinessCard(page, 'approval')).toHaveAttribute('data-state', 'BLOCKED');
    await capture(page, '47-journey-failed-run.png');

    const attempt = await write(page, 'POST', api(`/calculations/${failed.id}/approvals`), {
      body: { decision: 'APPROVED', note: 'Trying to approve a failed run' },
    });
    expect([403, 409]).toContain(attempt.status());
  });
});

test.describe('reviewer: failed run', () => {
  test.use({ storageState: storageState('dev-reviewer') });

  test('offers no decision form for a failed run and refuses one sent directly', async ({
    page,
  }) => {
    const all = await runs(page);
    const failed = all.find((run) => run.runSequence === journey.seqB + 2) as RunView;
    await page.goto(`${caseUrl()}/calculations/${failed.id}`);
    await expect(page.getByText('Computation did not produce a result')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Record / })).toHaveCount(0);
    const attempt = await write(page, 'POST', api(`/calculations/${failed.id}/approvals`), {
      body: { decision: 'REJECTED', note: 'Reviewer deciding on a failed run' },
    });
    expect(attempt.status()).toBe(409);
  });
});

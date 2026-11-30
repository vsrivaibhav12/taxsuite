import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { capture, csrfToken, state, storageState } from './helpers';

const RUN = randomBytes(3).toString('hex').toUpperCase();

async function createDraftCase(
  request: APIRequestContext,
  csrf: string,
  options: { label: string; reviewerId?: string; heads?: string[] },
): Promise<string> {
  const clientRes = await request.post('/api/v1/clients', {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    data: {
      clientKind: 'INDIVIDUAL',
      displayName: `${options.label} ${RUN}`,
    },
  });
  expect(clientRes.status()).toBe(201);
  const client = (await clientRes.json()) as { id: string };

  const caseRes = await request.post('/api/v1/tax-cases', {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    data: {
      clientId: client.id,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
      ...(options.reviewerId ? { assignedReviewerId: options.reviewerId } : {}),
      caseSetup: {
        schemaVersion: 1,
        incomeSourceCategories: options.heads ?? ['SALARY', 'OTHER_SOURCES'],
      },
    },
  });
  expect(caseRes.status()).toBe(201);
  const taxCase = (await caseRes.json()) as { id: string };
  return taxCase.id;
}

async function uploadForm16ToCase(
  request: APIRequestContext,
  csrf: string,
  caseId: string,
): Promise<string> {
  const pdf = readFileSync(state.fixtures.form16Path);
  const intentRes = await request.post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    data: {
      filename: 'form16-canvas-e2e.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      documentType: 'FORM_16',
    },
  });
  expect(intentRes.status()).toBe(201);
  const intent = (await intentRes.json()) as {
    documentId: string;
    uploadUrl: string;
    uploadToken: string;
  };

  const uploadRes = await request.put(intent.uploadUrl, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/octet-stream' },
    data: pdf,
  });
  expect(uploadRes.status()).toBe(200);
  const stored = (await uploadRes.json()) as { sha256: string };

  const regRes = await request.post(`/api/v1/tax-cases/${caseId}/documents`, {
    headers: {
      'x-csrf-token': csrf,
      'content-type': 'application/json',
      'idempotency-key': `canvas-doc-${RUN}-${randomBytes(3).toString('hex')}`,
    },
    data: {
      documentType: 'FORM_16',
      filename: 'form16-canvas-e2e.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      uploadToken: intent.uploadToken,
      sha256: stored.sha256,
    },
  });
  expect(regRes.status()).toBe(202);
  return intent.documentId;
}

async function createPreviewCaseForPackage(page: Page): Promise<{ caseId: string }> {
  const csrf = await csrfToken(page);
  const membersRes = await page.request.get('/api/v1/firm-members');
  expect(membersRes.ok()).toBe(true);
  const members = ((await membersRes.json()) as { items: Array<{ userId: string; role: string }> })
    .items;
  const reviewer = members.find((m) => m.role === 'REVIEWER');
  expect(reviewer).toBeTruthy();

  const caseId = await createDraftCase(page.request, csrf, {
    label: 'Canvas Package Client',
    reviewerId: reviewer!.userId,
  });
  const documentId = await uploadForm16ToCase(page.request, csrf, caseId);

  const extraction = (await (
    await page.request.get(`/api/v1/documents/${documentId}/extraction`)
  ).json()) as { runs: Array<{ facts: Array<{ id: string; factCode: string }> }> };
  for (const code of ['TDS_DEDUCTED', 'SALARY_TAXABLE']) {
    const fact = extraction.runs[0]?.facts.find((f) => f.factCode === code);
    expect(fact).toBeTruthy();
    const rev = await page.request.post(
      `/api/v1/documents/${documentId}/extracted-facts/${fact!.id}/review`,
      {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
        data: { decision: 'ACCEPT', note: 'Verified against synthetic Form 16' },
      },
    );
    expect(rev.status()).toBe(201);
  }

  expect(
    (
      await page.request.post(`/api/v1/tax-cases/${caseId}/income-items`, {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
        data: {
          headCode: 'SALARY',
          sourceName: 'Synthetic Canvas Employer',
          grossAmount: '1500000.00',
          exemptAmount: '0.00',
          sourceDocumentId: documentId,
          sourceReference: 'Form 16',
        },
      })
    ).status(),
  ).toBe(201);

  expect(
    (
      await page.request.post(`/api/v1/tax-cases/${caseId}/tax-credits`, {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
        data: {
          creditType: 'TDS',
          deductorOrBank: 'Synthetic Canvas Employer',
          amountClaimed: '100000.00',
          sourceDocumentId: documentId,
        },
      })
    ).status(),
  ).toBe(201);

  expect(
    (
      await page.request.post(`/api/v1/tax-cases/${caseId}/elections`, {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
        data: { electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' },
      })
    ).status(),
  ).toBe(201);

  for (const [factCode, value] of [
    ['ITR_DUE_DATE', '2026-07-31'],
    ['ITR_FILING_DATE', '2026-07-31'],
  ]) {
    const fRes = await page.request.post(`/api/v1/tax-cases/${caseId}/facts`, {
      headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
      data: { factCode, value, valueType: 'DATE' },
    });
    expect(fRes.status()).toBe(201);
    const createdFact = (await fRes.json()) as { id: string };
    expect(
      (
        await page.request.post(`/api/v1/tax-cases/${caseId}/facts/${createdFact.id}/confirm`, {
          headers: { 'x-csrf-token': csrf },
        })
      ).status(),
    ).toBe(201);
  }

  const snapRes = await page.request.post(`/api/v1/tax-cases/${caseId}/input-snapshots`, {
    headers: { 'x-csrf-token': csrf },
  });
  expect(snapRes.status()).toBe(201);
  const snapshot = (await snapRes.json()) as { id: string };

  const calcRes = await page.request.post(`/api/v1/tax-cases/${caseId}/calculations`, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    data: {
      ruleReleaseCode: 'ENGINE-TEST-NON-STATUTORY',
      snapshotId: snapshot.id,
      mode: 'PREVIEW',
    },
  });
  expect(calcRes.status()).toBe(201);
  return { caseId };
}

test.describe('single-canvas workspace', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('lays out the shell without horizontal overflow at 1366x768 and 1440x900', async ({
    page,
  }) => {
    for (const size of [
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(`/cases/${state.computation.caseId}/canvas`);
      await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
      await expect(page.getByLabel('Live consequence and governance')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
    await capture(page, '50-canvas-1440.png', { fullPage: false });
  });

  test('opens the canvas from the dashboard and forwards the bare case URL to it', async ({
    page,
  }) => {
    await page.goto('/');
    const row = page
      .getByRole('region', { name: 'My assigned cases' })
      .getByRole('row')
      .filter({ hasText: 'DEV-0001' });
    // One workspace link: the canvas is the only case workspace.
    await expect(row.getByRole('link', { name: 'Workspace' })).toBeVisible();
    await expect(row.getByRole('link', { name: 'Canvas' })).toHaveCount(0);

    await row.getByRole('link', { name: 'Workspace' }).click();
    await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/canvas$/);
    await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();

    const caseId = page.url().split('/').at(-2)!;
    await page.goto(`/cases/${caseId}`);
    await expect(page).toHaveURL(`/cases/${caseId}/canvas`);
    await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
  });

  test('shows stored-run figures and governance honestly', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const rail = page.getByLabel('Live consequence and governance');
    await expect(rail.getByText('Engineering preview, not a tax result')).toBeVisible();
    // Both evaluated regimes come from one run's structured comparison; one is marked applied.
    await expect(rail.getByText(/Old regime/).first()).toBeVisible();
    await expect(rail.getByText(/New regime/).first()).toBeVisible();
    await expect(rail.getByText(/· applied/)).toHaveCount(1);
    // Provenance sits on the Review tab, collapsed until opened.
    await rail.getByRole('tab', { name: /^Review/ }).click();
    await rail.getByText('Audit & provenance').click();
    await expect(
      rail.getByText('manual JSON export only; ERI disabled', { exact: false }),
    ).toBeVisible();
    await expect(rail.getByText('Payload hash')).toBeVisible();
    // Notices and Ops are backed by their APIs and are no longer gated.
    await expect(page.getByRole('button', { name: 'Notices' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Ops' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('docks AIS / Docs beside the sheet and opens the queue with masked PANs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: /^AIS \/ Docs/ }).click();
    await expect(page.getByLabel('AIS / Docs').first()).toBeVisible();
    await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Queue/ }).click();
    const queue = page.getByRole('dialog', { name: 'Queue' });
    await expect(queue).toBeVisible();
    // A full PAN (ten characters) must never appear in the multi-client list.
    await expect(queue).not.toContainText(/\b[A-Z]{5}\d{4}[A-Z]\b/);
  });

  test('quick-entry refuses what has no safe write path and writes a deduction otherwise', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const command = page.getByLabel('Quick entry and jump');

    await command.fill('rent 40k/mo');
    await command.press('Enter');
    await expect(
      page.locator('.canvas-hint').getByText('has no safe write path yet'),
    ).toBeVisible();

    await command.fill('80d 25k');
    await command.press('Enter');
    await expect(page.getByText(/80D claimed amount set to 25000\.00/)).toBeVisible();
    await expect(page.getByText(/Tax figures are stale until you recompute/)).toBeVisible();
  });

  test('an expression in a cell saves its exact amount and keeps the expression as a working note', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const cell = page.getByLabel('80D claimed amount').first();
    await cell.fill('=2000*12+1000');
    await expect(page.getByText('= 25000.00')).toBeVisible();
    await expect(page.getByText('Saved').first()).toBeVisible();

    await page.reload();
    const reloaded = page.getByLabel('80D claimed amount').first();
    await expect(reloaded).toHaveValue('25000.00');
    await expect(page.locator('small.sheet-state', { hasText: '=2000*12+1000' })).toBeVisible();

    // An invalid expression is refused in the cell and nothing is saved.
    await reloaded.fill('=1/3');
    await expect(page.getByText('Not a valid amount')).toBeVisible();
  });

  test('a save keeps the focused cell and the scroll position of the sheet', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const cell = page.getByLabel('80D claimed amount').first();
    await cell.scrollIntoViewIfNeeded();
    const sheet = page.locator('main.canvas-sheet');
    await sheet.evaluate((element) => {
      element.scrollTop = Math.min(120, element.scrollHeight - element.clientHeight);
    });
    await cell.focus();
    const before = await sheet.evaluate((element) => element.scrollTop);

    await cell.fill('51000');
    await expect(cell).toHaveValue('51000.00'); // the reload brought the server value back

    const after = await sheet.evaluate((element) => element.scrollTop);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
    await expect(cell).toBeFocused();
  });

  test('undo and redo in a cell are new saved changes, never edits to history', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const cell = page.getByLabel('80D claimed amount').first();
    await cell.fill('30000');
    await expect(cell).toHaveValue('30000.00');
    await cell.fill('40000');
    await expect(cell).toHaveValue('40000.00');

    await cell.press('Control+z');
    await expect(cell).toHaveValue('30000.00');
    await cell.press('Control+Shift+z');
    await expect(cell).toHaveValue('40000.00');

    // Both steps were saved as ordinary changes: a reload shows the latest value.
    await page.reload();
    await expect(page.getByLabel('80D claimed amount').first()).toHaveValue('40000.00');
  });

  test('advances case status, points blocked submit to Review & Sign, and jumps to sheet sections', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const caseId = await createDraftCase(page.request, csrf, { label: 'Canvas Advance Client' });

    await page.goto(`/cases/${caseId}/canvas`);
    const advance = page.getByRole('group', { name: 'Case status and next step' });
    await expect(advance.getByText('Draft')).toBeVisible();

    await advance.getByRole('button', { name: 'Start collecting information' }).click();
    await expect(advance.getByText('Collecting')).toBeVisible();

    await advance.getByRole('button', { name: 'Mark information collected' }).click();
    await expect(advance.getByText('Processing')).toBeVisible();

    const blockedBtn = advance.getByRole('button', { name: 'Submit for review — blocked' });
    await expect(blockedBtn).toBeVisible();
    await blockedBtn.click();

    const dialog = page.getByRole('dialog', { name: 'Review & Sign' });
    await expect(dialog).toBeVisible();
    const blockedBox = dialog.getByTestId('submission-blocked');
    await expect(blockedBox).toBeVisible();
    await expect(blockedBox).toContainText('Not ready to submit.');

    // Clicking an in-sheet blocker link closes the overlay and jumps to the section.
    const sheetLink = blockedBox.locator('a[href^="#sheet-"]').first();
    await expect(sheetLink).toBeVisible();
    await sheetLink.click();
    await expect(dialog).not.toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/cases/${caseId}/canvas#sheet-`));
  });

  test('reviews extracted facts (Accept/Correct/Reject) and toggles PDF page preview inside AIS / Docs dock', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const caseId = await createDraftCase(page.request, csrf, { label: 'Canvas Fact Client' });
    await uploadForm16ToCase(page.request, csrf, caseId);

    await page.goto(`/cases/${caseId}/canvas`);
    await page.getByRole('button', { name: /^AIS \/ Docs/ }).click();
    const dock = page.locator('aside.canvas-dock');
    await expect(dock).toBeVisible();
    await expect(dock.getByText(/10 extracted fields · 10 awaiting a decision/)).toBeVisible();

    // Toggle embedded PDF page preview on and off.
    await dock.getByRole('button', { name: /^Show page \d+/ }).click();
    const frame = dock.locator('iframe[title="Original PDF page"]');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('src', /\/content#page=\d+&zoom=page-width$/);
    await dock.getByRole('button', { name: /^Hide page \d+/ }).click();
    await expect(frame).toHaveCount(0);

    const factButton = (code: string) =>
      dock.locator('button.canvas-factrow').filter({ hasText: code });

    // Accept
    await factButton('TDS_DEDUCTED').click();
    await dock
      .getByLabel('Reason (required for rejections and corrections)')
      .fill('Matches Part B');
    await dock.getByRole('button', { name: 'Record accept' }).click();
    await expect(factButton('TDS_DEDUCTED')).toContainText('ACCEPTED');

    // Correct
    await factButton('SALARY_TAXABLE').click();
    await dock.getByRole('radio', { name: 'correct' }).check();
    await dock.getByLabel('Corrected value').fill('1500000.00');
    await dock
      .getByLabel('Reason (required for rejections and corrections)')
      .fill('Part B verified');
    await dock.getByRole('button', { name: 'Record correct' }).click();
    await expect(factButton('SALARY_TAXABLE')).toContainText('CORRECTED');

    // Reject
    await factButton('EMPLOYER_TAN').click();
    await dock.getByRole('radio', { name: 'reject' }).check();
    await dock
      .getByLabel('Reason (required for rejections and corrections)')
      .fill('Not required here');
    await dock.getByRole('button', { name: 'Record reject' }).click();
    await expect(factButton('EMPLOYER_TAN')).toContainText('REJECTED');
  });

  test('adds a deduction inline, edits it in the cell and keeps the decimal value across a reload', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const card = page.locator('#sheet-deductions');
    await card.getByLabel('Provision to claim').selectOption('SEC_80E');
    await card.getByLabel('New claim amount').fill('12000');
    await card.getByRole('button', { name: 'Add', exact: true }).click();

    const cell = page.locator('[data-field="deduction.SEC_80E.claimedAmount"]');
    await expect(cell).toHaveValue('12000.00');
    await cell.fill('13000');
    await expect(card.getByText('Saved', { exact: true }).first()).toBeVisible();

    await page.reload();
    await expect(page.locator('[data-field="deduction.SEC_80E.claimedAmount"]')).toHaveValue(
      '13000.00',
    );
  });

  test('refuses an invalid inline amount without saving it', async ({ page }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const cell = page.locator('[data-field="deduction.SEC_80E.claimedAmount"]');
    await cell.fill('12abc');
    await expect(page.locator('#sheet-deductions').getByText('Not a valid amount')).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-field="deduction.SEC_80E.claimedAmount"]')).toHaveValue(
      '13000.00',
    );
  });

  test('lists draft schema issues in Portal JSON with a jump to the sheet or an honest "no sheet field"', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: /^Portal JSON/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Portal JSON' });
    await expect(dialog.getByText('Schema validation of the latest draft')).toBeVisible();
    const rows = dialog
      .locator('table')
      .filter({ has: page.getByRole('columnheader', { name: 'Section' }) })
      .locator('tbody tr');
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      await expect(rows.nth(index).getByText(/Jump to sheet|no sheet field/)).toBeVisible();
    }
    const jump = dialog.getByRole('button', { name: 'Jump to sheet' }).first();
    if (await jump.count()) {
      await jump.click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test('previews what Enter would do and never promises a refused write', async ({ page }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const command = page.getByLabel('Quick entry and jump');
    const chip = page.getByTestId('command-preview');

    await command.fill('80d 25k');
    await expect(chip).toContainText('80D');
    await expect(chip).toContainText('₹25,000.00');
    await expect(chip).toContainText('not confirmed');

    await command.fill('rent 40k/mo');
    await expect(chip).toContainText('no safe write path');

    await command.fill('portal');
    await expect(chip).toHaveText('Open Portal JSON');

    await command.press('Escape');
    await expect(chip).toHaveCount(0);
  });

  test('Review only (Alt+F) hides sections the server reports clear and restores them', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const toggle = page.getByRole('button', { name: /Review only/ });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const clearBefore = await page.locator('.canvas-card .canvas-status[data-tone="ok"]').count();
    const cardsBefore = await page.locator('.canvas-card').count();

    await page.keyboard.press('Alt+f');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.canvas-card .canvas-status[data-tone="ok"]')).toHaveCount(0);
    await expect(page.locator('.canvas-card')).toHaveCount(cardsBefore - clearBefore);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.canvas-card')).toHaveCount(cardsBefore);
  });

  test('readiness items in the rail take you to the sheet section or drawer behind them', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const rail = page.getByLabel('Live consequence and governance');
    await rail.getByRole('tab', { name: /^Review/ }).click();
    const links = rail.locator('.canvas-check-link');
    await expect(links.first()).toBeVisible();
    const before = await page.locator('.canvas-sheet').evaluate((el) => el.scrollTop);
    const title = (await links.first().textContent()) ?? '';
    await links.first().click();
    // Either a drawer opened or the sheet scrolled to a card; both are a navigation.
    const dialogOpen = await page.getByRole('dialog').count();
    const dockOpen = await page.locator('.canvas-dock').count();
    const highlighted = await page.locator('.flash-highlight').count();
    const after = await page.locator('.canvas-sheet').evaluate((el) => el.scrollTop);
    expect(dialogOpen + dockOpen + highlighted > 0 || after !== before, title).toBe(true);
  });

  test('shows the case team in the anchor strip without exposing raw ids', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const team = page.getByRole('group', { name: 'Case team' }).or(page.locator('dl.canvas-team'));
    await expect(team).toContainText('Preparer');
    await expect(team).toContainText('Reviewer');
    await expect(team).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  test('records house property, capital gains and loss entries on the canvas and says they are not computed', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const caseId = await createDraftCase(page.request, csrf, {
      label: 'Canvas Heads Client',
      heads: ['SALARY', 'HOUSE_PROPERTY', 'CAPITAL_GAINS'],
    });
    await page.goto(`/cases/${caseId}/canvas`);

    const hp = page.locator('#sheet-house-property');
    await expect(hp).toBeVisible();
    await expect(hp.locator('.canvas-gated').getByText(/owner-unverified/)).toBeVisible();
    await hp.getByRole('button', { name: 'Add property' }).click();
    await hp.locator('#hp-property-name').fill('Flat 402');
    await hp.locator('#hp-gross').fill('240000');
    await hp.getByRole('button', { name: 'Add property' }).click();
    await expect(hp.getByText('Flat 402')).toBeVisible();

    await expect(
      page.locator('#sheet-capital-gains .canvas-gated').getByText(/owner-unverified release/),
    ).toBeVisible();
    await expect(
      page.locator('#sheet-losses .canvas-gated').getByText('LOSSES_UNSUPPORTED'),
    ).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: 'Return sections' })
        .getByRole('button', { name: /Losses/ }),
    ).toBeVisible();

    // The honest consequence: with a house-property entry the preview cannot compute.
    await page.reload();
    await expect(page.locator('#sheet-house-property').getByText('Flat 402')).toBeVisible();
  });

  test('imports a broker statement onto the capital gains schedule, skipping duplicates and other years', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const caseId = await createDraftCase(page.request, csrf, {
      label: 'Canvas Broker Client',
      heads: ['SALARY', 'CAPITAL_GAINS'],
    });
    await page.goto(`/cases/${caseId}/canvas`);

    const gains = page.locator('#sheet-capital-gains');
    const statement = [
      'Symbol,ISIN,Entry Date,Exit Date,Quantity,Buy Value,Sell Value,Profit,Period of Holding',
      'INFY,INE009A01021,2024-05-10,2025-09-01,10,15000,17250.50,2250.50,479',
      'TCS,INE467B01029,2025-06-01,2025-12-01,2,7000,6500,-500,183',
      'OLDSALE,INE000000011,2023-01-01,2025-03-31,1,100,200,100,800',
      'NIFTY25JUNFUT,,2025-06-01,2025-06-20,50,100,200,100,19',
    ].join('\n');
    const file = {
      name: 'tax-pnl.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(statement),
    };
    await gains.getByLabel('Broker statement (.csv)').setInputFiles(file);
    await expect(
      gains.getByRole('status').filter({ hasText: '2 trade(s) ready to record' }),
    ).toBeVisible();
    await expect(gains.getByText(/outside FY 2025-26/)).toBeVisible();
    await expect(gains.getByText(/1 F&O row\(s\) not imported/)).toBeVisible();
    await gains.getByRole('button', { name: 'Record 2 trade(s)' }).click();
    await expect(gains.getByText('Recorded 2 trade(s) from tax-pnl.csv.')).toBeVisible();

    const listed = await page.request.get(`/api/v1/tax-cases/${caseId}/capital-transactions`);
    const items = (
      (await listed.json()) as {
        items: Array<{ assetIdentifier: string; grossConsideration: string }>;
      }
    ).items;
    expect(items.map((item) => item.assetIdentifier).sort()).toEqual([
      'INE009A01021',
      'INE467B01029',
    ]);

    // The same file again records nothing: both trades are already on the schedule.
    await page.reload();
    await gains.getByLabel('Broker statement (.csv)').setInputFiles(file);
    await expect(
      gains.getByText(/0 trade\(s\) ready to record, 2 already on the schedule/),
    ).toBeVisible();
  });

  test('offers a what-if sandbox, a client summary and a source tag on figures', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const rail = page.getByLabel('Live consequence and governance');

    // The sandbox changes a copy only and shows both regimes.
    await rail.getByText('What if…').click();
    await rail.getByLabel('Extra salary (₹, negative to reduce)').fill('100000');
    await expect(rail.getByRole('table', { name: 'What-if result' })).toBeVisible();
    await expect(rail.getByRole('table', { name: 'What-if result' })).toContainText('OLD');
    await expect(rail.getByRole('table', { name: 'What-if result' })).toContainText('NEW');
    await expect(rail.getByText('Nothing here is saved or sent anywhere.')).toBeVisible();

    // The client summary restates the run and says when it is only a draft.
    await rail.getByRole('tab', { name: /^Review/ }).click();
    await rail.getByText('Client summary').click();
    await expect(rail.getByText('Total income').first()).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Copy as message' })).toBeVisible();

    // A figure entered by hand says so; the tag only reports what the record holds.
    const tag = page.locator('.canvas-prov summary').first();
    await tag.click();
    await expect(page.locator('.canvas-prov-body').first()).toContainText(
      /Entered by hand|Form 16|Linked document|Statement|Prefill/,
    );
  });

  test('supports spreadsheet keyboard traversal and "+ Add head" in left anchor strip', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const caseId = await createDraftCase(page.request, csrf, {
      label: 'Canvas Sheet Client',
      heads: ['SALARY', 'OTHER_SOURCES'],
    });

    await page.goto(`/cases/${caseId}/canvas#sheet-deductions`);
    await expect(page.locator('#sheet-deductions')).toBeVisible();

    // Open taxpayer profile details so consecutive sheet inputs are visible for traversal.
    await page.locator('#sheet-assessee summary').click();
    const category = page.locator('#profile-category');
    const residential = page.locator('#profile-status');
    const citizenship = page.locator('#profile-citizenship');
    await category.focus();
    await expect(category).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(residential).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(citizenship).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(residential).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(category).toBeFocused();

    // Add a conditional income head from the left anchor strip.
    const anchor = page.getByRole('navigation', { name: 'Return sections' });
    const addHp = anchor.getByRole('button', { name: '+ House property' });
    await expect(addHp).toBeVisible();
    await addHp.click();
    await expect(page.getByText('House property added to the case setup.')).toBeVisible();
    await expect(page.locator('#sheet-house-property')).toBeVisible();
    await expect(anchor.getByRole('button', { name: '+ House property' })).toHaveCount(0);

    await page.reload();
    await expect(page.locator('#sheet-house-property')).toBeVisible();
  });

  test('freezes a return package in Portal JSON, blocks self-review, and records independent reviewer hash sign-off', async ({
    page,
    browser,
  }) => {
    await page.goto('/');
    const { caseId } = await createPreviewCaseForPackage(page);

    await page.goto(`/cases/${caseId}/canvas`);
    await page.getByRole('button', { name: /^Portal JSON/ }).click();
    const portal = page.getByRole('dialog', { name: 'Portal JSON' });
    await expect(portal).toBeVisible();
    await expect(portal.getByText('ERI submission is disabled')).toBeVisible();

    await portal.getByRole('button', { name: /Freeze draft from run #1/ }).click();
    await expect(portal.getByText('Frozen as version 1.')).toBeVisible();
    await expect(portal.getByText('Release gates')).toBeVisible();
    await expect(portal.getByText('Mapping verification', { exact: false })).toBeVisible();
    await expect(portal.locator('dt', { hasText: 'Payload SHA-256' })).toBeVisible();

    // Preparer cannot review their own frozen package (R13).
    await portal.getByLabel('Note', { exact: true }).fill('Self review should be refused');
    await portal.getByRole('button', { name: 'Record review' }).click();
    await expect(portal.getByRole('alert')).toContainText(/cannot perform package:approve/i);

    // Independent reviewer opens Review & Sign on the same case and acknowledges against the payload hash.
    const reviewerContext = await browser.newContext({
      storageState: storageState('dev-reviewer'),
    });
    const reviewerPage = await reviewerContext.newPage();
    try {
      await reviewerPage.goto(`/cases/${caseId}/canvas`);
      await reviewerPage.getByRole('button', { name: /^Review & Sign/ }).click();
      const reviewDialog = reviewerPage.getByRole('dialog', { name: 'Review & Sign' });
      await expect(reviewDialog).toBeVisible();
      await expect(reviewDialog.getByText('Payload SHA-256')).toBeVisible();
      await reviewDialog
        .getByLabel('Note', { exact: true })
        .fill('Verified frozen payload hash on canvas');
      await reviewDialog.getByRole('button', { name: 'Record review' }).click();
      await expect(
        reviewDialog.getByText('Review recorded against the payload hash.'),
      ).toBeVisible();
      await expect(reviewDialog.getByText(/Acknowledged —/)).toBeVisible();
    } finally {
      await reviewerContext.close();
    }
  });
});

import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { canvasUrl, csrfToken, sheetCard, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

const RUN = randomBytes(3).toString('hex').toUpperCase();

interface Seeded {
  caseId: string;
  documentId: string;
  fact: { id: string; sourcePage: number | null; sourceLocator: Record<string, unknown> };
}

/** A fresh case with the synthetic Form 16 (page 2 holds Part B) and two salary rows. */
async function seed(page: Page): Promise<Seeded> {
  await page.goto('/');
  const csrf = await csrfToken(page);
  const headers = { 'x-csrf-token': csrf, 'content-type': 'application/json' };
  const request: APIRequestContext = page.request;

  const client = (await (
    await request.post('/api/v1/clients', {
      headers,
      data: { clientKind: 'INDIVIDUAL', displayName: `Verify Mode Client ${RUN}` },
    })
  ).json()) as { id: string };
  const created = await request.post('/api/v1/tax-cases', {
    headers,
    data: {
      clientId: client.id,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
      caseSetup: { schemaVersion: 1, incomeSourceCategories: ['SALARY', 'OTHER_SOURCES'] },
    },
  });
  expect(created.status()).toBe(201);
  const caseId = ((await created.json()) as { id: string }).id;

  const pdf = readFileSync(state.fixtures.form16Path);
  const intentRes = await request.post(`/api/v1/tax-cases/${caseId}/documents/upload-intents`, {
    headers,
    data: {
      filename: 'form16-verify-e2e.pdf',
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
  const uploaded = await request.put(intent.uploadUrl, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/octet-stream' },
    data: pdf,
  });
  expect(uploaded.status()).toBe(200);
  const stored = (await uploaded.json()) as { sha256: string };
  const registered = await request.post(`/api/v1/tax-cases/${caseId}/documents`, {
    headers: {
      ...headers,
      'idempotency-key': `verify-doc-${RUN}-${randomBytes(3).toString('hex')}`,
    },
    data: {
      documentType: 'FORM_16',
      filename: 'form16-verify-e2e.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
      uploadToken: intent.uploadToken,
      sha256: stored.sha256,
    },
  });
  expect(registered.status()).toBe(202);

  const extraction = (await (
    await request.get(`/api/v1/documents/${intent.documentId}/extraction`)
  ).json()) as {
    runs: Array<{
      facts: Array<{
        id: string;
        factCode: string;
        sourcePage: number | null;
        sourceLocator: Record<string, unknown>;
      }>;
    }>;
  };
  const fact = extraction.runs[0]?.facts.find((entry) => entry.factCode === 'SALARY_TAXABLE');
  expect(fact).toBeTruthy();

  // One row names the extracted fact; the other is linked to the document only.
  for (const row of [
    { name: 'Verify Employer Located', details: { extractedFactId: fact!.id } },
    { name: 'Verify Employer Unlocated', details: {} },
  ]) {
    const made = await request.post(`/api/v1/tax-cases/${caseId}/income-items`, {
      headers,
      data: {
        headCode: 'OTHER_SOURCES',
        subheadCode: 'BANK_INTEREST',
        sourceName: row.name,
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        sourceDocumentId: intent.documentId,
        sourceReference: 'Form 16',
        details: row.details,
      },
    });
    expect(made.status()).toBe(201);
  }
  return { caseId, documentId: intent.documentId, fact: fact! };
}

async function openRowTag(page: Page, employer: string) {
  const income = sheetCard(page, 'Income from other sources');
  const row = income.getByRole('row').filter({ hasText: employer });
  const tag = row.locator('.canvas-prov').first();
  await tag.locator('summary').click();
  return tag;
}

test.describe('Verify Mode', () => {
  test('a source tag opens the pinned document at the recorded page and shows its snippet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const seeded = await seed(page);
    const recordedPage = seeded.fact.sourcePage;
    expect(recordedPage).toBe(2); // Part B of the synthetic Form 16 is on its second page.
    const labelLine = String(seeded.fact.sourceLocator['labelLine'] ?? '');
    expect(labelLine).not.toBe('');

    await page.goto(canvasUrl(seeded.caseId));
    const tag = await openRowTag(page, 'Verify Employer Located');
    const location = tag.getByTestId('prov-location');
    await expect(location).toContainText(`Recorded source page ${recordedPage}`);
    await expect(location).toContainText(labelLine.replace(/\s+/g, ' ').trim());

    await tag.getByTestId('prov-open-verify').click();
    const pane = page.getByRole('complementary', { name: 'Verify Mode document' });
    await expect(pane).toBeVisible();
    await expect(pane.getByTestId('verify-page')).toContainText(`Page ${recordedPage}`);
    await expect(pane.getByTestId('verify-source')).toContainText(
      labelLine.replace(/\s+/g, ' ').trim(),
    );
    // The bytes are fetched through the authenticated endpoint and shown from an object URL.
    await expect(pane.getByTestId('verify-frame')).toHaveAttribute(
      'src',
      new RegExp(`^blob:.*#page=${recordedPage}&zoom=100$`),
    );

    // Layout at 1280 px: the pinned document and the sheet share the width, and the top bar holds.
    const widths = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect().width ?? 0;
      const bar = document.querySelector('.canvas-bar') as HTMLElement;
      return {
        pane: box('.canvas-verify'),
        sheet: box('.canvas-sheet'),
        search: box('.canvas-search'),
        barOverflow: bar.scrollWidth - bar.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(Math.abs(widths.pane - widths.sheet)).toBeLessThan(40);
    expect(widths.search).toBeGreaterThanOrEqual(140);
    expect(widths.barOverflow).toBeLessThanOrEqual(0);
    expect(widths.pageOverflow).toBeLessThanOrEqual(0);

    // The page is remembered per document in this browser.
    const remembered = await page.evaluate(
      (id) => window.localStorage.getItem(`taxsuite:verify-page:${id}`),
      seeded.documentId,
    );
    expect(remembered).toBe(String(recordedPage));

    // [ and ] move between pages; zoom has its own control.
    await page.locator('.canvas-sheet').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('[');
    await expect(pane.getByTestId('verify-page')).toContainText('Page 1');
    await page.keyboard.press(']');
    await expect(pane.getByTestId('verify-page')).toContainText('Page 2');
    await pane.getByRole('button', { name: 'Zoom in' }).click();
    await expect(pane.getByTestId('verify-zoom')).toHaveText('125%');

    // Alt+V closes and reopens Verify Mode; reopening resumes the remembered page.
    await page.keyboard.press('Alt+v');
    await expect(pane).toHaveCount(0);
    await page.keyboard.press('Alt+v');
    await expect(pane.getByTestId('verify-page')).toContainText('Page 2');
  });

  test('a figure with no recorded page opens at page 1 and says the page is unknown', async ({
    page,
  }) => {
    const seeded = await seed(page);
    await page.goto(canvasUrl(seeded.caseId));
    const tag = await openRowTag(page, 'Verify Employer Unlocated');
    await expect(tag.getByTestId('prov-location')).toContainText('source page was not recorded');
    await tag.getByTestId('prov-open-verify').click();
    const pane = page.getByRole('complementary', { name: 'Verify Mode document' });
    await expect(pane.getByTestId('verify-source')).toContainText('Page not recorded');
    await expect(pane.getByTestId('verify-page')).toContainText('Page 1');
    await expect(pane.getByTestId('verify-frame')).toHaveAttribute(
      'src',
      /^blob:.*#page=1&zoom=100$/,
    );
  });
});

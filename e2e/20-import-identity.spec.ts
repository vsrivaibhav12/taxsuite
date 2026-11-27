import { test, expect } from '@playwright/test';
import { AIS, FORM26AS } from './import-fixtures';
import { importFile, section } from './import-helpers';
import { csrfToken, openAisDock, storageState } from './helpers';

// Synthetic identifiers only, random per run: a retry must not collide with the per-firm PAN
// uniqueness a previous attempt left behind.
const letters = (count: number) =>
  Array.from({ length: count }, () =>
    String.fromCharCode(65 + Math.floor(Math.random() * 26)),
  ).join('');
const digits = (count: number) =>
  Array.from({ length: count }, () => Math.floor(Math.random() * 10)).join('');
const syntheticPan = () => `${letters(5)}${digits(4)}${letters(1)}`;
const CLIENT_PAN = syntheticPan();
const OTHER_PAN = syntheticPan();
const masked = (pan: string) => `XXXXXX${pan.slice(-4)}`;

test.describe('import association guard', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('rejects a file for another client or year, masks the PAN, and accepts the right one', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const headers = { 'x-csrf-token': csrf, 'content-type': 'application/json' };
    const client = await page.request.post('/api/v1/clients', {
      headers,
      data: {
        clientKind: 'INDIVIDUAL',
        displayName: `Guard Client ${Date.now()}`,
        pan: CLIENT_PAN,
      },
    });
    expect(client.status()).toBe(201);
    const taxCase = await page.request.post('/api/v1/tax-cases', {
      headers,
      data: {
        clientId: ((await client.json()) as { id: string }).id,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
      },
    });
    expect(taxCase.status()).toBe(201);
    await page.goto(`/cases/${((await taxCase.json()) as { id: string }).id}`);
    await openAisDock(page);
    const area = section(page);

    // Another client's PAN: rejected, and only the masked form is ever shown.
    await importFile(page, 'Annual Information Statement (AIS)', {
      name: 'ais-other-client.json',
      mimeType: 'application/json',
      body: JSON.stringify({ ...AIS, source: { ...AIS.source, taxpayerPan: OTHER_PAN } }),
    });
    await expect(area.getByText('does not match this case')).toBeVisible();
    await expect(area.getByText(masked(OTHER_PAN))).toBeVisible();
    await expect(area.getByText('No records were proposed.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(OTHER_PAN);
    await expect(page.locator('body')).not.toContainText(CLIENT_PAN);

    // Another assessment year: rejected for Form 26AS too.
    await importFile(page, 'Form 26AS tax credit statement', {
      name: 'form26as-prior-year.csv',
      mimeType: 'text/csv',
      body: FORM26AS.replace('#assessmentYear=2026-27', '#assessmentYear=2025-26'),
    });
    await expect(area.getByText('declares assessment year 2025-26')).toBeVisible();

    // The client's own PAN and the case year: imported as proposals.
    await importFile(page, 'Annual Information Statement (AIS)', {
      name: 'ais-own.json',
      mimeType: 'application/json',
      body: JSON.stringify({ ...AIS, source: { ...AIS.source, taxpayerPan: CLIENT_PAN } }),
    });
    await expect(
      area.getByText('was stored with its SHA-256 and read as taxsuite.ais.v1'),
    ).toBeVisible();
    await expect(page.locator('body')).not.toContainText(CLIENT_PAN);
  });
});

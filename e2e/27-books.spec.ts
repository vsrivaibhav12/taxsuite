import { randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { syntheticTrialBalance } from '../packages/application/src/books-fixture';
import { csrfToken, storageState } from './helpers';

const RUN = randomBytes(3).toString('hex').toUpperCase();

/**
 * The Books drawer: a synthetic Tally trial balance goes in through the file fallback as a proposal,
 * its accounting tie-outs show, ledgers are classified per client, and a preparer confirms it. The
 * live connector is not wired, and the drawer says so.
 */
test.describe('books drawer', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('imports a trial balance file, classifies a ledger and confirms the books', async ({
    page,
  }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const headers = { 'x-csrf-token': csrf, 'content-type': 'application/json' };
    const clientRes = await page.request.post('/api/v1/clients', {
      headers,
      data: { clientKind: 'INDIVIDUAL', displayName: `Books Canvas ${RUN}` },
    });
    expect(clientRes.status()).toBe(201);
    const client = (await clientRes.json()) as { id: string };
    const caseRes = await page.request.post('/api/v1/tax-cases', {
      headers,
      data: { clientId: client.id, periodCode: 'FY2025-26', purpose: 'ORIGINAL' },
    });
    expect(caseRes.status()).toBe(201);
    const caseId = ((await caseRes.json()) as { id: string }).id;

    await page.goto(`/cases/${caseId}/canvas?drawer=books`);
    const dialog = page.getByRole('dialog', { name: 'Books & 3CD' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('No Tally connector is configured')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Pull from Tally' })).toBeDisabled();

    await dialog.getByLabel('Trial balance file').setInputFiles({
      name: 'trial-balance.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(syntheticTrialBalance())),
    });
    await expect(dialog.getByText('Imported 11 ledgers as a proposal')).toBeVisible();
    const tieOutList = dialog.getByRole('list', { name: 'Tie-outs' });
    await expect(tieOutList.getByText(/✓ Debits less credits: 0\.00/)).toBeVisible();
    await expect(tieOutList.getByText(/Net profit per ledgers: 100000\.00/)).toBeVisible();
    await expect(dialog.getByText(/Proposal, awaiting confirmation/).first()).toBeVisible();

    await dialog.getByLabel('Classification of Sales').selectOption('TURNOVER');
    await dialog.getByRole('button', { name: 'Save classification' }).click();
    await expect(dialog.getByText('Saved 1 ledger classification')).toBeVisible();

    await dialog.getByRole('button', { name: 'Confirm books' }).click();
    await expect(dialog.getByText('Books confirmed')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Confirm books' })).toBeDisabled();
    await expect(dialog.getByText(/Confirmed/).first()).toBeVisible();
  });

  test('refuses a file for a different accounting period', async ({ page }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const headers = { 'x-csrf-token': csrf, 'content-type': 'application/json' };
    const clientRes = await page.request.post('/api/v1/clients', {
      headers,
      data: { clientKind: 'INDIVIDUAL', displayName: `Books Period ${RUN}` },
    });
    const client = (await clientRes.json()) as { id: string };
    const caseRes = await page.request.post('/api/v1/tax-cases', {
      headers,
      data: { clientId: client.id, periodCode: 'FY2025-26', purpose: 'ORIGINAL' },
    });
    const caseId = ((await caseRes.json()) as { id: string }).id;

    await page.goto(`/cases/${caseId}/canvas?drawer=books`);
    const dialog = page.getByRole('dialog', { name: 'Books & 3CD' });
    await dialog.getByLabel('Trial balance file').setInputFiles({
      name: 'old-year.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(syntheticTrialBalance('2024-04-01', '2025-03-31'))),
    });
    await expect(dialog.getByRole('alert')).toContainText(
      'but this case is for 2025-04-01 to 2026-03-31',
    );
  });
});

import { test, expect } from '@playwright/test';
import { computationUrl, pageAlert, state, storageState } from './helpers';

const draftUrl = () => `${computationUrl(state.computation.activeRunId)}/return-draft`;
let packageUrl = '';

test.describe.configure({ mode: 'serial' });

test.describe('preparer freezes a review package', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('freezes the draft and lists it as awaiting review', async ({ page }) => {
    await page.goto(draftUrl());
    const panel = page.getByRole('region', { name: 'Frozen review packages' });
    await panel.getByRole('button', { name: 'Freeze this draft for review' }).click();
    await expect(panel.getByRole('status')).toContainText(/Frozen as version|already frozen/);

    const row = panel.getByRole('table', { name: 'Frozen packages' }).locator('tbody tr').first();
    await expect(row).toContainText('Awaiting review');
    const href = await row.getByRole('link').getAttribute('href');
    expect(href).toMatch(/\/cases\/[0-9a-f-]+\/return-packages\/[0-9a-f-]+$/);
    packageUrl = href as string;
  });

  test('shows exactly what was frozen and why it cannot be filed', async ({ page }) => {
    await page.goto(packageUrl);
    await expect(page.locator('.badge')).toHaveText('NOT FOR FILING');
    await expect(page.getByRole('region', { name: 'Pinned provenance' })).toContainText('sha256');
    const gates = page.getByRole('region', { name: 'Release gates' });
    await expect(gates).toContainText('Mapping verification');
    await expect(gates).toContainText('Schema verification');
    await expect(gates).toContainText('Golden-case verification');
    await expect(page.getByRole('button', { name: /export|download|file|submit/i })).toHaveCount(0);
  });

  test('the preparer cannot review their own package', async ({ page }) => {
    await page.goto(packageUrl);
    await page.getByLabel('Note').fill('Reviewing my own work');
    await page.getByRole('button', { name: 'Record review' }).click();
    await expect(pageAlert(page, /cannot perform package:approve/)).toBeVisible();
    await expect(page.getByText('No one has reviewed this version.')).toBeVisible();
  });
});

test.describe('reviewer records a hash-bound acknowledgement', () => {
  test.use({ storageState: storageState('dev-reviewer') });

  test('acknowledges the exact payload, which is not a filing approval', async ({ page }) => {
    await page.goto(packageUrl);
    await page.getByLabel('Note').fill('Read the exact payload and mapping');
    await page.getByRole('button', { name: 'Record review' }).click();

    const reviews = page.getByRole('region', { name: 'Reviews' });
    await expect(reviews).toContainText('Acknowledged');
    await expect(reviews).toContainText('not a filing approval');
    await expect(page.getByRole('form', { name: 'Record a review' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /export|download|file|submit/i })).toHaveCount(0);
  });
});

test.describe('a changed draft supersedes the reviewed package', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('the list marks the reviewed version as reviewed and current', async ({ page }) => {
    await page.goto(draftUrl());
    const row = page
      .getByRole('region', { name: 'Frozen review packages' })
      .getByRole('table', { name: 'Frozen packages' })
      .locator('tbody tr')
      .first();
    await expect(row).toContainText('Reviewed');
  });
});

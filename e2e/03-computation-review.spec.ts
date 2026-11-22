import { test, expect } from '@playwright/test';
import { computationUrl, pageAlert, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('computation review', () => {
  test('shows the engineering result, trace and NOT A TAX RESULT banner', async ({ page }) => {
    await page.goto(computationUrl(state.computation.activeRunId));
    await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
    await expect(pageAlert(page, 'NOT A TAX RESULT')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Computation totals' })).toBeVisible();
    expect(await page.locator('.trace-table tbody tr').count()).toBeGreaterThan(0);
    await expect(page.getByRole('region', { name: 'Pinned provenance' })).toContainText(
      'ENGINE-TEST-NON-STATUTORY',
    );
  });

  test('blocks approval on a superseded run', async ({ page }) => {
    await page.goto(computationUrl(state.computation.supersededRunId));
    await expect(page.getByText(/was superseded by run/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record approved' })).toHaveCount(0);
  });
});

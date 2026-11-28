import { test, expect } from '@playwright/test';
import { computationUrl, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('Filing pack and advance tax', () => {
  test('is reachable from the run and compares the regimes without recommending a change', async ({
    page,
  }) => {
    await page.goto(computationUrl(state.computation.activeRunId));
    await page.getByRole('link', { name: /View the filing pack/ }).click();

    await expect(page).toHaveURL(/\/filing-pack$/);
    await expect(
      page.getByRole('heading', { name: 'Filing pack and regime comparison' }),
    ).toBeVisible();
    const comparison = page.getByRole('table', { name: 'Regime comparison' });
    await expect(comparison).toContainText('NEW');
    await expect(comparison).toContainText('OLD');
    await expect(
      page.locator('p.notice').getByText('not a reason to change the regime'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /export|download|approve|submit/i })).toHaveCount(
      0,
    );
  });

  test('shows the advance-tax position with its caveats', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/filing-pack`);
    const section = page.getByRole('region', { name: 'Advance tax' });
    await expect(section).toBeVisible();
    await expect(section.getByText(/Planning estimate only/)).toBeVisible();
  });

  test('says when no capital loss is left to carry forward', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/filing-pack`);
    const section = page.getByRole('region', { name: 'Capital losses to carry forward' });
    await expect(section).toContainText('No capital loss is left to carry forward');
  });
});

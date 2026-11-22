import { test, expect } from '@playwright/test';
import { computationUrl, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-reviewer') });

test.describe('maker-checker approval', () => {
  test('records the reviewer acknowledgement and exposes the active decision', async ({ page }) => {
    await page.goto(computationUrl(state.computation.activeRunId));
    await page.getByLabel(/Decision note/).fill('Reviewed engineering trace; acknowledgement only');
    await page.getByRole('button', { name: 'Record approved' }).click();

    await expect(page.getByRole('status')).toContainText('Active decision: APPROVED');
    const approval = page.getByRole('region', { name: 'Approval' });
    await expect(approval).toContainText('ENGINEERING_ACKNOWLEDGEMENT');
    await expect(approval).toContainText('Reviewed engineering trace; acknowledgement only');
    await expect(page.getByRole('button', { name: 'Record approved' })).toHaveCount(0);
  });
});

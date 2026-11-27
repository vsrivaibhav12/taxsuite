import { test, expect } from '@playwright/test';
import { computationUrl, pageAlert, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('ITR-1 review draft', () => {
  test('is reachable from the run and states that it cannot be filed', async ({ page }) => {
    await page.goto(computationUrl(state.computation.activeRunId));
    await page.getByRole('link', { name: 'View the ITR-1 review draft' }).click();

    await expect(page).toHaveURL(/\/return-draft$/);
    await expect(page.getByRole('heading', { name: 'ITR-1 review draft' })).toBeVisible();
    await expect(page.locator('.badge')).toHaveText('NOT FOR FILING');
    await expect(pageAlert(page, 'NOT FOR FILING')).toBeVisible();
  });

  test('lists every open gate and offers no export or approval control', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/return-draft`);
    const gates = page.getByRole('region', { name: 'Release gates' });
    await expect(gates).toContainText('Mapping verification');
    await expect(gates).toContainText('Schema verification');
    await expect(gates).toContainText('Golden-case verification');
    await expect(page.getByRole('button', { name: /export|download|approve|submit/i })).toHaveCount(
      0,
    );
  });

  test('shows coverage, field gaps and schema issues without hiding the gaps', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/return-draft`);

    const coverage = page.getByRole('table', { name: 'Coverage by section' });
    await expect(coverage).toContainText('PersonalInfo');
    await expect(coverage).toContainText('ITR1_IncomeDeductions');

    const mapping = page.getByRole('region', { name: 'Field mapping' });
    await expect(mapping).toContainText('Left empty');

    const validation = page.getByRole('region', { name: 'Official schema validation' });
    await expect(validation).toContainText('schema issue');
    await expect(validation).toContainText('incomplete mapping');
    await expect(validation).toContainText('ITR-1_2026_Main_V1.1.json');
    await expect(validation).toContainText('retrieved 2026-11-15');
    await expect(validation).toContainText('serialization validity only');
    await expect(validation.getByRole('link', { name: 'official source' })).toHaveAttribute(
      'href',
      /incometax\.gov\.in/,
    );
    await validation.locator('details').first().locator('summary').click();
    await expect(validation.locator('details[open] code').first()).toContainText('/ITR/ITR1');
  });

  test('is hidden from a run that does not exist', async ({ page }) => {
    await page.goto(`${computationUrl('00000000-0000-4000-8000-000000000000')}/return-draft`);
    await expect(pageAlert(page, /could not be built/i)).toContainText('run not found');
  });
});

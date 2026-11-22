import { test, expect } from '@playwright/test';
import { capture, csrfToken, state, storageState } from './helpers';

test.describe('work dashboard', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('lists own assigned cases and open periods', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();

      const cases = page.getByRole('region', { name: 'My assigned cases' });
      const seeded = cases
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name: 'DEV-0001' }) });
      await expect(seeded.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
      await expect(seeded.getByText('Synthetic Dev Client')).toBeVisible();
      await expect(seeded.getByText('Draft', { exact: true })).toBeVisible();
      await expect(seeded.getByText('Preparer', { exact: true })).toBeVisible();

      const periods = page.getByRole('region', { name: 'Open tax periods' });
      await expect(periods.getByText('FY2025-26 · AY 2026-27')).toBeVisible();
      await expect(periods.getByText('TY2026-27 · TY 2026-27')).toBeVisible();
      await expect(periods.getByText('Income-tax Act, 1961').first()).toBeVisible();
      await expect(periods.getByText('Income-tax Act, 2025').first()).toBeVisible();

      await capture(page, '09-work-dashboard.png');
    });

    test('opens the read-only case workspace from the dashboard', async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('region', { name: 'My assigned cases' })
        .getByRole('link', { name: 'DEV-0001' })
        .click();
      await expect(page.getByRole('heading', { name: 'DEV-0001' })).toBeVisible();
      await expect(page.getByText('Read-only workspace.')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Documents' })).toContainText(
        'No documents recorded',
      );
      await expect(page.getByRole('region', { name: 'Recorded facts' })).toContainText(
        'No tax facts',
      );
      await expect(page.getByRole('region', { name: 'Reconciliation runs' })).toContainText(
        'No reconciliation runs',
      );
      await expect(page.getByRole('region', { name: 'Calculation runs' })).toContainText(
        'No computation runs',
      );
      await capture(page, '11-case-workspace-empty.png');
    });

    test('shows documents, facts and runs for a prepared case', async ({ page }) => {
      await page.goto(`/cases/${state.computation.caseId}`);
      await expect(page.getByRole('heading', { level: 1, name: /^Case / })).toBeVisible();

      const documents = page.getByRole('region', { name: 'Documents' });
      await expect(documents.getByText('form16-e2e.pdf')).toBeVisible();
      await expect(documents.getByRole('link', { name: 'Open review' })).toBeVisible();

      const facts = page.getByRole('region', { name: 'Recorded facts' });
      await expect(facts.getByText('ITR_DUE_DATE')).toBeVisible();
      await expect(facts.getByText('CONFIRMED').first()).toBeVisible();

      const runs = page.getByRole('region', { name: 'Calculation runs' });
      await expect(runs.getByText('Not a tax result').first()).toBeVisible();
      await expect(runs.getByText('ENGINE-TEST-NON-STATUTORY').first()).toBeVisible();
      await expect(runs.getByRole('link', { name: 'Open run' })).toHaveCount(2);
      await capture(page, '10-case-workspace.png');

      await runs.getByRole('link', { name: 'Open run' }).first().click();
      await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
    });

    test('separates readiness dimensions and links each missing item to its panel', async ({
      page,
    }) => {
      await page.goto(`/cases/${state.readiness.caseId}`);

      const readiness = page.getByRole('region', { name: 'Case readiness' });
      const preparation = readiness.getByRole('article', {
        name: 'Preparation progress: Action required',
      });
      await expect(preparation).toContainText('preparation steps complete');

      const taxData = readiness.getByRole('article', {
        name: 'Tax-data readiness: Action required',
      });
      await expect(taxData.locator('.readiness-counts dd').nth(1)).toHaveText('1');
      await expect(taxData).toContainText('Warnings');

      await expect(
        readiness.getByRole('article', { name: 'Approval readiness: Blocked' }),
      ).toContainText('The reviewer rejected the latest run');

      const missing = page.getByRole('region', { name: 'Missing information' });
      const rejection = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Reviewer rejected the computation' });
      await expect(rejection.getByText('Genuine blocker', { exact: true })).toBeVisible();
      await expect(rejection).toContainText('Synthetic rejection');
      await expect(rejection).toContainText('Approval');

      const reconciliation = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Reconciliation differences are unresolved' });
      await expect(reconciliation.getByText('Warning', { exact: true })).toBeVisible();
      await expect(reconciliation.getByText('Tax data')).toBeVisible();

      const profile = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Taxpayer profile not recorded' });
      await expect(profile.getByText('Not started', { exact: true })).toBeVisible();
      await expect(profile.getByText('Preparation')).toBeVisible();

      await capture(page, '22-readiness-blocked.png');

      await rejection.getByRole('link', { name: 'Open' }).click();
      await expect(page).toHaveURL(/#approval-heading$/);
      await expect(page.getByRole('region', { name: 'Review decision' })).toContainText(
        'REJECTED · engineering acknowledgement',
      );
    });

    test('persists the typed case-setup selection without creating an income item', async ({
      page,
    }) => {
      await page.goto(`/cases/${state.readiness.caseId}`);

      const income = page.getByRole('region', { name: 'Structured income' });
      const salaryRow = income.getByRole('row').filter({ hasText: '1500000.00' });
      await expect(salaryRow).toHaveCount(1);

      for (const name of [/^Salary/, /^House property/, /^Capital gains/]) {
        const checkbox = page.getByRole('checkbox', { name });
        if (await checkbox.isChecked()) await checkbox.uncheck();
      }
      await page.getByRole('checkbox', { name: /^Salary/ }).check();
      await page.getByRole('checkbox', { name: /^House property/ }).check();

      const save = page.getByRole('button', { name: 'Save case setup' });
      if (await save.isEnabled()) {
        await save.click();
        await expect(
          page.getByRole('status').filter({ hasText: 'Case setup saved at version' }),
        ).toBeVisible();
      }

      await page.reload();
      await expect(page.getByRole('checkbox', { name: /^Salary/ })).toBeChecked();
      await expect(page.getByRole('checkbox', { name: /^House property/ })).toBeChecked();
      await expect(page.getByText('2 categories.')).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Case readiness' })
          .getByRole('article', { name: 'Preparation progress: Action required' }),
      ).toContainText('4 of 7 preparation steps complete');

      await expect(salaryRow).toHaveCount(1);
      await expect(page.getByText('Income source categories not selected')).toHaveCount(0);

      await capture(page, '23-case-setup-persisted.png');
    });

    test('rejects a stale case-setup save and refreshes to the current version', async ({
      page,
    }) => {
      await page.goto('/');
      await page
        .getByRole('region', { name: 'My assigned cases' })
        .getByRole('link', { name: 'DEV-0001' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'DEV-0001' })).toBeVisible();

      const caseId = new URL(page.url()).pathname.split('/').pop()!;
      const loaded = await page.request.get(`/api/v1/tax-cases/${caseId}`);
      expect(loaded.ok()).toBe(true);
      const etag = loaded.headers()['etag'];
      expect(etag).toBeTruthy();
      const external = await page.request.put(`/api/v1/tax-cases/${caseId}/case-setup`, {
        headers: { 'x-csrf-token': await csrfToken(page), 'if-match': etag },
        data: { schemaVersion: 1, incomeSourceCategories: ['HOUSE_PROPERTY'] },
      });
      expect(external.status()).toBe(200);

      await page.getByRole('checkbox', { name: /^Salary/ }).check();
      await page.getByRole('button', { name: 'Save case setup' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'changed since it was loaded' }),
      ).toBeVisible();
      await capture(page, '24-case-setup-stale.png');

      await page.getByRole('button', { name: 'Refresh workspace' }).click();
      await expect(page.getByRole('checkbox', { name: /^House property/ })).toBeChecked();
      await expect(page.getByRole('checkbox', { name: /^Salary/ })).not.toBeChecked();

      await page.getByRole('checkbox', { name: /^Salary/ }).check();
      await page.getByRole('button', { name: 'Save case setup' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'Case setup saved at version' }),
      ).toBeVisible();
    });

    test('shows an unavailable case instead of data from another firm', async ({ page }) => {
      await page.goto('/cases/00000000-0000-4000-8000-0000000000fe');
      await expect(page.getByRole('heading', { name: 'Case unavailable' })).toBeVisible();
      await expect(page.locator('main [role="alert"]')).toContainText('was not found');
      await expect(page.getByRole('region', { name: 'Case readiness' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Documents' })).toHaveCount(0);
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('separates preparer and reviewer assignment filters', async ({ page }) => {
      await page.goto('/');
      const cases = page.getByRole('region', { name: 'My assigned cases' });
      const seeded = cases
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name: 'DEV-0001' }) });
      await expect(seeded.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
      await expect(seeded.getByText('Reviewer', { exact: true })).toBeVisible();

      await page.getByLabel('Assignment role').selectOption('preparer');
      await expect(cases.getByText('No cases are assigned to you in this role.')).toBeVisible();
      await expect(cases.getByRole('link', { name: 'DEV-0001' })).toHaveCount(0);

      await page.getByLabel('Assignment role').selectOption('reviewer');
      await expect(cases.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
    });
  });

  test.describe('auditor', () => {
    test.use({ storageState: storageState('dev-auditor') });

    test('reads the open registry without assigned cases', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'My assigned cases' })).toContainText(
        'No cases are assigned to you in this role.',
      );
      await expect(
        page.getByRole('region', { name: 'Open tax periods' }).getByText('FY2025-26 · AY 2026-27'),
      ).toBeVisible();
    });
  });
});

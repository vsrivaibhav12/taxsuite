import { test, expect } from '@playwright/test';
import { capture, state, storageState } from './helpers';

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
      await expect(page.getByRole('heading', { name: /^Case / })).toBeVisible();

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

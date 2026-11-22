import { test, expect } from '@playwright/test';
import { factRow, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('document review', () => {
  const reviewUrl = () => `/review/${state.document.documentId}`;

  test('rejects a decision sent without the CSRF header and keeps the fact pending', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: () => '',
        set: () => undefined,
      });
    });
    await page.goto(reviewUrl());
    await factRow(page, 'EMPLOYEE_NAME').click();
    await page.getByRole('button', { name: 'Record accept' }).click();
    await expect(page.locator('.review-form [role="alert"]')).toContainText(
      'CSRF token is missing or invalid',
    );
    await expect(factRow(page, 'EMPLOYEE_NAME')).toContainText('PENDING');
  });

  test('accepts, corrects and rejects extracted facts and shows the history', async ({ page }) => {
    test.slow();
    await page.goto(reviewUrl());
    await expect(page.getByRole('heading', { name: state.document.filename })).toBeVisible();

    await factRow(page, 'TDS_DEDUCTED').click();
    await page.getByLabel(/Reason/).fill('Matches Form 16 Part B');
    await page.getByRole('button', { name: 'Record accept' }).click();
    await expect(factRow(page, 'TDS_DEDUCTED')).toContainText('ACCEPTED');

    await factRow(page, 'SALARY_TAXABLE').click();
    await page.getByRole('radio', { name: 'CORRECT' }).check();
    await page.getByLabel('Corrected value').fill('1500000.00');
    await page.getByLabel(/Reason/).fill('Rounded check against Part B');
    await page.getByRole('button', { name: 'Record correct' }).click();
    await expect(factRow(page, 'SALARY_TAXABLE')).toContainText('CORRECTED');

    await factRow(page, 'EMPLOYER_TAN').click();
    await page.getByRole('radio', { name: 'REJECT' }).check();
    await page.getByLabel(/Reason/).fill('Not needed for ITR-1');
    await page.getByRole('button', { name: 'Record reject' }).click();
    await expect(factRow(page, 'EMPLOYER_TAN')).toContainText('REJECTED');

    await factRow(page, 'TDS_DEDUCTED').click();
    const history = page.getByRole('region', { name: 'Review history' });
    await expect(history).toContainText('ACCEPTED');
    await expect(history).toContainText('Matches Form 16 Part B');
  });
});

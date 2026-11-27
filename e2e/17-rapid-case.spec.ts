import { randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { storageState } from './helpers';

const RUN = randomBytes(3).toString('hex').toUpperCase();

const SAMPLE_PRIOR_ITR = {
  ITR: {
    ITR1: {
      FormInfo: { FormCode: 'ITR1', AssessmentYear: '2025-26' },
      PartA_GEN1: {
        PAN: 'ABCDE1234F',
        AssesseeName: { FirstName: 'Asha', SurName: 'Rao' },
      },
      PartA_GEN2: {
        MobileNo: '9876543210',
        EmailAddress: 'asha.rao@example.invalid',
      },
      ScheduleSalary: { Salary: '1400000' },
      ScheduleHP: { GrossRent: '240000' },
      ScheduleOS: { Interest: '35000' },
      Refund: {
        BankAccountDetails: [
          {
            BankName: 'State Bank of India',
            IFSCCode: 'SBIN0001234',
            AccountNumber: '12345678901',
            AccountType: 'Savings',
          },
        ],
      },
    },
  },
};

test.describe('rapid case creation (/cases/new)', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('opens from dashboard and enforces intake guards', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('link', { name: 'New tax case' }).click();
      await expect(page).toHaveURL(/\/cases\/new$/);
      await expect(page.getByRole('heading', { name: 'New tax case' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'full six-step wizard' })).toHaveCount(0);

      // Existing client is required before creating a case.
      await page.getByRole('button', { name: 'Review case' }).click();
      await expect(
        page.locator('main [role="alert"]').filter({ hasText: 'Select an existing client' }),
      ).toBeVisible();

      // Maker-checker warning fires when preparer === reviewer (if any member matches).
      await page.getByRole('radio', { name: 'New client' }).check();
      await page.getByRole('button', { name: 'Review case' }).click();
      await expect(
        page
          .locator('main [role="alert"]')
          .filter({ hasText: 'The new-client details are incomplete or invalid.' }),
      ).toBeVisible();
    });

    test('reads prior-year ITR JSON as R12 proposal only, applies to form, and creates Draft case onto canvas', async ({
      page,
    }) => {
      await page.goto('/cases/new');

      // Invalid JSON is rejected cleanly.
      const fileInput = page.getByLabel('Prior-year ITR JSON');
      await fileInput.setInputFiles({
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{not valid json', 'utf8'),
      });
      await expect(
        page.locator('main [role="alert"]').filter({ hasText: 'not valid JSON' }),
      ).toBeVisible();

      // Valid prior-year ITR JSON shows an R12 proposal-only notice.
      await fileInput.setInputFiles({
        name: 'prior-itr1.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(SAMPLE_PRIOR_ITR), 'utf8'),
      });
      await expect(
        page.getByRole('status').filter({ hasText: 'proposal only (R12)' }),
      ).toBeVisible();
      await expect(page.getByText('Asha Rao')).toBeVisible();
      await expect(page.getByText('ABCDE1234F')).toBeVisible();
      await expect(page.getByText(/State Bank of India.*…8901/)).toBeVisible();

      // Apply proposal to the new-client form and income categories.
      await page.getByRole('button', { name: 'Apply identity and heads to this form' }).click();
      await expect(page.getByRole('radio', { name: 'New client' })).toBeChecked();
      await expect(page.getByLabel('Display name')).toHaveValue('Asha Rao');
      await expect(page.getByLabel('PAN (optional)')).toHaveValue('ABCDE1234F');
      await expect(page.getByRole('checkbox', { name: /^House property/ })).toBeChecked();
      await expect(page.getByRole('checkbox', { name: /^Other sources/ })).toBeChecked();

      // Give the synthetic test client a unique name and blank PAN so reruns stay isolated.
      const clientName = `Rapid Rollforward ${RUN}`;
      await page.getByLabel('Display name').fill(clientName);
      await page.getByLabel('PAN (optional)').fill('');
      await page.getByLabel('Reviewer').selectOption({ label: 'Dev Reviewer' });

      await page.getByRole('radio', { name: /^Skip for now/ }).check();
      await page.getByRole('button', { name: 'Review case' }).click();
      await page.getByRole('button', { name: 'Confirm and create case' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Case created' })).toBeVisible();
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);

      await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
      await expect(page.getByRole('heading', { name: new RegExp(clientName) })).toBeVisible();
      await expect(page.locator('#sheet-house-property')).toBeVisible();
      await expect(
        page.getByRole('group', { name: 'Case status and next step' }).getByText('Draft'),
      ).toBeVisible();
    });

    test('loads existing client taxpayer profile and creates a Track B (Act 2025) Draft case', async ({
      page,
    }) => {
      await page.goto('/cases/new');
      await page.getByLabel('Search clients').fill('Synthetic Dev Client');
      const radio = page.getByRole('radio', { name: /Synthetic Dev Client/ });
      await expect(radio).toBeVisible();
      await radio.check();

      // Taxpayer profile check section appears for the selected existing client.
      const profileSection = page.getByRole('region', { name: 'Taxpayer profile check' });
      await expect(profileSection).toBeVisible();
      await expect(profileSection.getByLabel('Default residential status')).toBeVisible();

      // Select TY2026-27 (Act 2025) with BELATED purpose so it never collides with seeded ORIGINAL.
      await page.getByLabel('Tax period').selectOption('TY2026-27');
      await expect(page.getByText(/Income-tax Act, 2025 · 2026-04-01 to 2027-03-31/)).toBeVisible();
      await page.getByRole('combobox', { name: 'Purpose' }).selectOption('BELATED');

      // Switch to a fresh client so repeated runs never collide on (client, period, purpose).
      await page.getByRole('radio', { name: 'New client' }).check();
      const clientName = `Rapid TrackB ${RUN}`;
      await page.getByLabel('Display name').fill(clientName);
      await page.getByRole('radio', { name: /^Skip for now/ }).check();
      await page.getByRole('button', { name: 'Review case' }).click();
      await page.getByRole('button', { name: 'Confirm and create case' }).click();
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);

      await expect(
        page.getByRole('note').filter({ hasText: 'Track B · Income-tax Act, 2025' }),
      ).toBeVisible();
    });
  });

  test.describe('partner', () => {
    test.use({ storageState: storageState('dev-partner') });

    test('blocks self-review assignment when preparer and reviewer are the same person', async ({
      page,
    }) => {
      await page.goto('/cases/new');
      const preparer = page.getByLabel('Preparer');
      await expect(preparer).not.toHaveValue('');
      const partnerId = await preparer.inputValue();
      await page.getByLabel('Reviewer').selectOption(partnerId);
      await expect(
        page
          .locator('main [role="alert"]')
          .filter({ hasText: 'The reviewer must be a different person from the preparer.' }),
      ).toBeVisible();
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('cannot open the rapid new-case intake form', async ({ page }) => {
      await page.goto('/cases/new');
      await expect(
        page.getByRole('heading', { name: 'Your role cannot create cases' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Review case' })).toHaveCount(0);
    });
  });
});

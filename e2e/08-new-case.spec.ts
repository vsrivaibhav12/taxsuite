import { test, expect, type Page } from '@playwright/test';
import { capture, storageState } from './helpers';

const RUN = Date.now().toString(36).toUpperCase();

function alert(page: Page, text: string | RegExp) {
  return page.locator('main').getByRole('alert').filter({ hasText: text }).first();
}

async function openIntake(page: Page): Promise<void> {
  await page.goto('/cases/new');
  await expect(page.getByRole('heading', { name: 'New tax case' })).toBeVisible();
  await expect(page.getByLabel('Search clients')).toBeEditable();
}

async function chooseSyntheticClient(page: Page): Promise<void> {
  await page.getByLabel('Search clients').fill('Synthetic Dev Client');
  const radio = page.getByRole('radio', { name: /Synthetic Dev Client/ });
  await expect(radio).toBeVisible();
  await radio.check();
}

async function createNewClient(page: Page, name: string): Promise<void> {
  await page.getByRole('radio', { name: 'New client' }).check();
  await page.getByLabel('Display name').fill(name);
}

/** Validates the form and opens the review step (or shows the validation alert). */
async function reviewCase(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Review case' }).click();
}

/** Review, then confirm. A new client's profile step is skipped unless the test asks for it. */
async function createCase(page: Page): Promise<void> {
  const skip = page.getByRole('radio', { name: /^Skip for now/ });
  if (await skip.isVisible()) await skip.check();
  await reviewCase(page);
  await page.getByRole('button', { name: 'Confirm and create case' }).click();
}

const SELF_REVIEW = 'The reviewer must be a different person from the preparer.';

test.describe('new-case intake (/cases/new)', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('completes the intake and opens the created canvas', async ({ page }) => {
      await openIntake(page);
      await reviewCase(page);
      await expect(alert(page, 'Select an existing client')).toBeVisible();

      // Existing client masters are searchable and listed with masked identifiers.
      await chooseSyntheticClient(page);
      await capture(page, '12-rapid-client.png');

      // A fresh client keeps reruns free of a (client, period, purpose) duplicate.
      await createNewClient(page, `Synthetic Intake Flow ${RUN}`);

      await page.getByLabel('Tax period').selectOption('TY2026-27');
      await expect(page.getByText(/Income-tax Act, 2025 · 2026-04-01 to 2027-03-31/)).toBeVisible();

      await expect(page.getByLabel('Preparer')).not.toHaveValue('');
      await page.getByLabel('Reviewer').selectOption({ label: 'Dev Reviewer' });

      await page.getByRole('checkbox', { name: /^House property/ }).check();
      await expect(page.getByRole('checkbox', { name: /^Salary/ })).toBeChecked();
      await capture(page, '16-rapid-setup.png');

      await createCase(page);
      await expect(page.getByRole('status').filter({ hasText: 'Case created' })).toBeVisible();
      await capture(page, '18-rapid-created.png');
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);
      await expect(page.getByTestId('case-reference')).toBeVisible();
    });

    test('keeps the new-client form guarded and rejects an invalid PAN', async ({ page }) => {
      await openIntake(page);
      await chooseSyntheticClient(page);
      await page.getByRole('radio', { name: 'New client' }).check();
      await reviewCase(page);
      await expect(alert(page, 'The new-client details are incomplete or invalid.')).toBeVisible();

      await page.getByLabel('Display name').fill(`Synthetic Invalid PAN ${RUN}`);
      await page.getByLabel('PAN (optional)').fill('NOTAPAN');
      await reviewCase(page);
      await expect(alert(page, 'The new-client details are incomplete or invalid.')).toBeVisible();
      await expect(page).toHaveURL(/\/cases\/new$/);

      await page.getByRole('radio', { name: 'Existing client' }).check();
      await page.getByLabel('Tax period').selectOption('FY2025-26');
      await expect(page.getByText(/Income-tax Act, 1961 · /)).toBeVisible();
    });

    test('shows a review step and can go back without saving anything', async ({ page }) => {
      await openIntake(page);
      await chooseSyntheticClient(page);
      await reviewCase(page);
      const review = page.getByRole('region', { name: 'Review before creating' });
      await expect(review).toBeVisible();
      await expect(review).toContainText('Synthetic Dev Client');
      await expect(review).toContainText('The stored profile is used as it is');
      await capture(page, '17-rapid-review.png');
      await review.getByRole('button', { name: 'Back to edit' }).click();
      await expect(review).toHaveCount(0);
      await expect(page.getByLabel('Search clients')).toBeVisible();
      await expect(page).toHaveURL(/\/cases\/new$/);
    });

    test('collects the profile of a new client, or skips it, before the case exists', async ({
      page,
    }) => {
      const name = `Synthetic Profile Step ${RUN}`;
      await openIntake(page);
      await createNewClient(page, name);
      await page.getByLabel('Tax period').selectOption('TY2026-27');
      await expect(
        page.getByRole('radio', { name: /^Enter it after the client is created/ }),
      ).toBeChecked();
      await reviewCase(page);
      const review = page.getByRole('region', { name: 'Review before creating' });
      await expect(review).toContainText(name);
      await expect(review).toContainText('Entered next, after the client is created');
      await page.getByRole('button', { name: 'Confirm and create case' }).click();

      const profile = page.getByRole('region', { name: `Taxpayer profile for ${name}` });
      await expect(profile).toBeVisible();
      await capture(page, '13-rapid-profile.png');
      await profile.getByLabel('Taxpayer category').fill('Individual');
      // Unsaved edits block "Continue", but the profile can still be skipped explicitly.
      await profile.getByRole('button', { name: 'Continue and create case' }).click();
      await expect(alert(page, 'unsaved changes')).toBeVisible();
      await profile.getByRole('button', { name: 'Save profile' }).click();
      await expect(profile.getByText(/saved/i).first()).toBeVisible();
      await profile.getByRole('button', { name: 'Continue and create case' }).click();
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);
    });

    test('asks before discarding a started intake and keeps it on request', async ({ page }) => {
      await openIntake(page);
      await chooseSyntheticClient(page);
      await page.getByRole('link', { name: '← Work dashboard' }).click();
      await expect(alert(page, 'Discard this new case and leave?')).toBeVisible();
      await expect(page).toHaveURL(/\/cases\/new$/);
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await expect(alert(page, 'Discard this new case and leave?')).toHaveCount(0);
      await page.getByRole('link', { name: '← Work dashboard' }).click();
      await page.getByRole('link', { name: 'Discard and leave' }).click();
      await page.waitForURL(/\/$/);
    });

    test('leaves through the dashboard link without creating a case', async ({ page }) => {
      await openIntake(page);
      await chooseSyntheticClient(page);
      await page.getByRole('link', { name: '← Work dashboard' }).click();
      await page.getByRole('link', { name: 'Discard and leave' }).click();
      await page.waitForURL(/\/$/);
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();
    });

    test('reports a stale taxpayer profile and reloads without overwriting', async ({ page }) => {
      await openIntake(page);
      await chooseSyntheticClient(page);
      const profileSection = page.getByRole('region', { name: 'Taxpayer profile check' });
      await expect(profileSection).toBeVisible();
      const residential = profileSection.getByLabel('Default residential status');
      await expect(residential).toBeEditable();

      const search = await page.request.get(
        `/api/v1/clients?search=${encodeURIComponent('Synthetic Dev Client')}`,
      );
      expect(search.ok()).toBe(true);
      const client = (
        (await search.json()) as { items: Array<{ id: string; displayName: string }> }
      ).items.find((item) => item.displayName === 'Synthetic Dev Client');
      expect(client).toBeTruthy();
      const profileUrl = `/api/v1/clients/${client!.id}/taxpayer-profile`;
      const loaded = await page.request.get(profileUrl);
      expect(loaded.ok()).toBe(true);
      const etag = loaded.headers()['etag'];
      const body = (await loaded.json()) as {
        taxpayerCategory: string | null;
        residentialStatusDefault: string | null;
        citizenshipCountry: string | null;
        passportCountry: string | null;
        representativeAssessee: boolean;
        profileJson: Record<string, unknown>;
      };
      expect(etag).toBeTruthy();

      await residential.fill(`Local ${RUN}`);
      const cookies = await page.context().cookies();
      const csrf = cookies.find((cookie) => cookie.name === 'taxsuite_csrf')?.value ?? '';
      const external = await page.request.put(profileUrl, {
        headers: { 'x-csrf-token': csrf, 'if-match': etag! },
        data: {
          taxpayerCategory: body.taxpayerCategory,
          residentialStatusDefault: `External ${RUN}`,
          citizenshipCountry: body.citizenshipCountry,
          passportCountry: body.passportCountry,
          representativeAssessee: body.representativeAssessee,
          profileJson: body.profileJson,
        },
      });
      expect(external.status()).toBe(200);

      await profileSection.getByRole('button', { name: 'Save profile' }).click();
      await expect(alert(page, 'changed in another session')).toBeVisible();
      await capture(page, '19-rapid-stale-profile.png');

      await page.getByRole('button', { name: 'Reload profile and discard local edits' }).click();
      await expect(residential).toHaveValue(`External ${RUN}`);
    });

    test('creates a new client and only one case across a double submission', async ({ page }) => {
      const clientName = `Synthetic Intake Client ${RUN}`;
      await openIntake(page);
      await createNewClient(page, clientName);
      await page.getByLabel('Tax period').selectOption('TY2026-27');
      await page.getByRole('checkbox', { name: /^Capital gains/ }).check();
      await capture(page, '21-rapid-new-client.png');

      await page.getByRole('radio', { name: /^Skip for now/ }).check();
      await reviewCase(page);
      await expect(page.getByRole('region', { name: 'Review before creating' })).toBeVisible();
      await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find(
          (candidate) => candidate.textContent?.trim() === 'Confirm and create case',
        );
        (button as HTMLButtonElement | undefined)?.click();
        (button as HTMLButtonElement | undefined)?.click();
      });
      await expect(page.getByRole('status').filter({ hasText: 'Case created' })).toBeVisible();

      const search = await page.request.get(
        `/api/v1/clients?search=${encodeURIComponent(clientName)}`,
      );
      const client = (
        (await search.json()) as { items: Array<{ id: string; displayName: string }> }
      ).items.find((item) => item.displayName === clientName);
      expect(client).toBeTruthy();
      const cases = await page.request.get(`/api/v1/tax-cases?clientId=${client!.id}&limit=100`);
      expect(cases.ok()).toBe(true);
      const items = (
        (await cases.json()) as { items: Array<{ periodCode: string; status: string }> }
      ).items;
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ periodCode: 'TY2026-27', status: 'DRAFT' });

      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);
    });
  });

  test.describe('partner', () => {
    test.use({ storageState: storageState('dev-partner') });

    test('blocks self-review and permits a different reviewer', async ({ page }) => {
      await openIntake(page);
      const preparer = page.getByLabel('Preparer');
      await expect(preparer).not.toHaveValue('');
      const partnerId = await preparer.inputValue();
      await page.getByLabel('Reviewer').selectOption(partnerId);
      await expect(alert(page, SELF_REVIEW)).toBeVisible();

      await chooseSyntheticClient(page);
      await reviewCase(page);
      await expect(alert(page, SELF_REVIEW)).toBeVisible();
      await expect(page).toHaveURL(/\/cases\/new$/);

      await page.getByLabel('Reviewer').selectOption({ label: 'Dev Reviewer' });
      await createNewClient(page, `Synthetic Partner Intake ${RUN}`);
      await createCase(page);
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}\/canvas$/);
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('cannot open the new-case form', async ({ page }) => {
      await page.goto('/cases/new');
      await expect(
        page.getByRole('heading', { name: 'Your role cannot create cases' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Review case' })).toHaveCount(0);
      await capture(page, '20-rapid-role-denied.png');
    });
  });
});

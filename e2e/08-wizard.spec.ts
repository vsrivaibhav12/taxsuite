import { test, expect, type Page } from '@playwright/test';
import { capture, storageState } from './helpers';

const RUN = Date.now().toString(36).toUpperCase();

function alert(page: Page, text: string | RegExp) {
  return page.locator('main').getByRole('alert').filter({ hasText: text }).first();
}

async function openWizard(page: Page): Promise<void> {
  await page.goto('/cases/new/wizard');
  await expect(page.getByRole('heading', { name: 'New tax case' })).toBeVisible();
  await expect(page.getByLabel('Search client masters')).toBeEditable();
}

async function chooseSyntheticClient(page: Page): Promise<void> {
  await page.getByLabel('Search client masters').fill('Synthetic Dev Client');
  const radio = page.getByRole('radio', { name: /Synthetic Dev Client/ });
  await expect(radio).toBeVisible();
  await radio.check();
  await expect(page.getByText('Selected client: Synthetic Dev Client')).toBeVisible();
}

async function expectStep(page: Page, step: number): Promise<void> {
  await expect(page.getByRole('heading', { name: new RegExp(`Step ${step} of 6`) })).toBeVisible();
}

/** Exact period code: integration tests leave prefixed periods (for example FY2025-26-abc123) open. */
function periodRadio(page: Page, code: string) {
  return page.locator(`input[name="tax-period"][value="${code}"]`);
}

async function next(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function waitForProfile(page: Page): Promise<void> {
  await expect(
    page.getByText(/Loaded from the stored profile|No profile recorded yet\./),
  ).toBeVisible();
}

test.describe('new-case wizard', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('completes the six-step flow and opens the created workspace', async ({ page }) => {
      await openWizard(page);
      await next(page);
      await expect(alert(page, 'Select an existing client')).toBeVisible();

      // Existing client masters are searchable and listed with masked identifiers.
      await page.getByLabel('Search client masters').fill('Synthetic Dev Client');
      await expect(page.getByRole('radio', { name: /Synthetic Dev Client/ })).toBeVisible();
      await capture(page, '12-wizard-client.png');

      // A fresh client keeps reruns free of a (client, period, purpose) duplicate.
      await page.getByRole('button', { name: 'Create a new client master' }).click();
      await page.getByLabel('Display name (required)').fill(`Synthetic Wizard Flow ${RUN}`);
      await page.getByRole('button', { name: 'Create client master' }).click();
      await expect(page.getByText(`Selected client: Synthetic Wizard Flow ${RUN}`)).toBeVisible();

      await next(page);
      await expectStep(page, 2);
      await waitForProfile(page);

      const residential = page.getByLabel('Default residential status');
      await expect(residential).toBeEditable();
      await residential.fill(`Resident ${RUN}`);
      await capture(page, '13-wizard-profile.png');
      await next(page);
      await expectStep(page, 3);

      await expect(page.getByText('AY 2026-27 under the Income-tax Act, 1961')).toBeVisible();
      await next(page);
      await expect(alert(page, 'Select exactly one open tax period')).toBeVisible();

      await periodRadio(page, 'TY2026-27').check();
      await expect(
        page.getByText(
          'Selected TY2026-27 under Income-tax Act, 2025; other periods are not part of this case.',
        ),
      ).toBeVisible();
      await capture(page, '14-wizard-period.png', { fullPage: false });
      await next(page);
      await expectStep(page, 4);

      await expect(page.getByLabel(/^Preparer/)).not.toHaveValue('');
      await page.getByLabel(/^Reviewer/).selectOption({ label: 'Dev Reviewer (REVIEWER)' });
      await capture(page, '15-wizard-setup.png');
      await next(page);
      await expectStep(page, 5);

      await page.getByRole('checkbox', { name: /^Salary/ }).check();
      await page.getByRole('checkbox', { name: /^House property/ }).check();
      await capture(page, '16-wizard-income.png');
      await next(page);
      await expectStep(page, 6);

      await expect(page.getByText('Income-tax Act, 2025')).toBeVisible();
      await expect(page.getByText('Salary, House property')).toBeVisible();
      await expect(page.getByText('Dev Reviewer', { exact: true })).toBeVisible();
      await capture(page, '17-wizard-review.png');

      await page.getByRole('button', { name: 'Create case' }).click();
      await expect(page.getByRole('heading', { name: 'Draft case created' })).toBeVisible();
      await capture(page, '18-wizard-created.png');
      await page.waitForURL(/\/cases\/[0-9a-f-]{36}$/);
      await expect(page.getByText(/Preparation workspace|Case /).first()).toBeVisible();
    });

    test('validates the profile country code and keeps selections on back/next', async ({
      page,
    }) => {
      await openWizard(page);
      await chooseSyntheticClient(page);
      await next(page);
      await expectStep(page, 2);
      await waitForProfile(page);

      await page.getByLabel('Default residential status').fill(`Resident ${RUN}`);
      // Two characters is the field maximum, so use a length-valid but non-letter code.
      await page.getByLabel('Citizenship country (ISO alpha-2)').fill('1Z');
      await next(page);
      await expect(alert(page, 'Use the two-letter ISO country code')).toBeVisible();
      await expectStep(page, 2);

      await page.getByLabel('Citizenship country (ISO alpha-2)').fill('IN');
      await page.getByRole('button', { name: 'Skip profile for this case' }).click();
      await next(page);
      await expectStep(page, 3);

      await periodRadio(page, 'FY2025-26').check();
      await expect(
        page.getByText(
          'Selected FY2025-26 under Income-tax Act, 1961; other periods are not part of this case.',
        ),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Back' }).click();
      await expectStep(page, 2);
      await expect(
        page.getByText('Skipped for this wizard; the stored profile is unchanged.'),
      ).toBeVisible();
      await next(page);
      await expectStep(page, 3);
      await expect(periodRadio(page, 'FY2025-26')).toBeChecked();
      await next(page);
      await expectStep(page, 4);
    });

    test('warns before discarding an in-progress case', async ({ page }) => {
      await openWizard(page);
      await chooseSyntheticClient(page);

      const confirmation = page
        .getByRole('alert')
        .filter({ hasText: 'Discard this new case and leave the wizard?' });
      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await expect(confirmation).toBeVisible();
      await confirmation.getByRole('button', { name: 'Keep editing' }).click();
      await expect(confirmation).toBeHidden();
      await expectStep(page, 1);

      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await confirmation.getByRole('link', { name: 'Discard and leave' }).click();
      await page.waitForURL(/\/$/);
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();
    });

    test('reports a stale taxpayer profile and reloads without overwriting', async ({ page }) => {
      await openWizard(page);
      await chooseSyntheticClient(page);
      await next(page);
      await expectStep(page, 2);
      await waitForProfile(page);
      const residential = page.getByLabel('Default residential status');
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

      await page.getByRole('button', { name: 'Save profile' }).click();
      await expect(alert(page, 'changed in another session')).toBeVisible();
      await capture(page, '19-wizard-stale-profile.png');

      await page.getByRole('button', { name: 'Reload profile and discard local edits' }).click();
      await expect(residential).toHaveValue(`External ${RUN}`);
    });

    test('creates a new client and only one case across a double submission', async ({ page }) => {
      const clientName = `Synthetic Wizard Client ${RUN}`;
      await openWizard(page);
      await page.getByRole('button', { name: 'Create a new client master' }).click();
      await page.getByLabel('Display name (required)').fill(clientName);
      await page.getByRole('button', { name: 'Create client master' }).click();
      await expect(page.getByText(`Selected client: ${clientName}`)).toBeVisible();
      await capture(page, '21-wizard-new-client.png');

      await next(page);
      await expectStep(page, 2);
      await page.getByRole('button', { name: 'Skip profile for this case' }).click();
      await next(page);
      await expectStep(page, 3);
      await periodRadio(page, 'TY2026-27').check();
      await next(page);
      await expectStep(page, 4);
      await next(page);
      await expectStep(page, 5);
      await page.getByRole('checkbox', { name: /^Capital gains/ }).check();
      await next(page);
      await expectStep(page, 6);

      await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find(
          (candidate) => candidate.textContent?.trim() === 'Create case',
        );
        (button as HTMLButtonElement | undefined)?.click();
        (button as HTMLButtonElement | undefined)?.click();
      });
      await expect(page.getByRole('heading', { name: 'Draft case created' })).toBeVisible();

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

      await page.waitForURL(/\/cases\/[0-9a-f-]{36}$/);
    });
  });

  test.describe('partner', () => {
    test.use({ storageState: storageState('dev-partner') });

    test('blocks self-review and permits a different reviewer', async ({ page }) => {
      await openWizard(page);
      await chooseSyntheticClient(page);
      await next(page);
      await expectStep(page, 2);
      await page.getByRole('button', { name: 'Skip profile for this case' }).click();
      await next(page);
      await expectStep(page, 3);
      await periodRadio(page, 'FY2025-26').check();
      await next(page);
      await expectStep(page, 4);

      const preparer = page.getByLabel(/^Preparer/);
      await expect(preparer).not.toHaveValue('');
      const partnerId = await preparer.inputValue();
      await page.getByLabel(/^Reviewer/).selectOption(partnerId);
      await expect(
        alert(page, 'The reviewer must be a different person from the preparer.'),
      ).toBeVisible();

      await next(page);
      await expectStep(page, 4);
      await expect(
        alert(page, 'The reviewer must be a different person from the preparer.'),
      ).toBeVisible();

      await page.getByLabel(/^Reviewer/).selectOption({ label: 'Dev Reviewer (REVIEWER)' });
      await next(page);
      await expectStep(page, 5);
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('cannot open the new-case form', async ({ page }) => {
      await page.goto('/cases/new/wizard');
      await expect(
        page.getByRole('heading', { name: 'Your role cannot create cases' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
      await capture(page, '20-wizard-role-denied.png');
    });
  });
});

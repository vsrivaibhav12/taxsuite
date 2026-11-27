import { test, expect, type Page } from '@playwright/test';
import { state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

async function expectNoHorizontalOverflow(page: Page, route: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${route} must not overflow horizontally`).toBeLessThanOrEqual(0);
}

test.describe('unified design system coverage', () => {
  test('applies the shared shell and viewport discipline to every existing route', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const caseId = state.computation.caseId;
    const caseResponse = await page.request.get(`/api/v1/tax-cases/${caseId}`);
    expect(caseResponse.ok()).toBe(true);
    const taxCase = (await caseResponse.json()) as { clientId: string };

    const routes = [
      '/',
      '/cases/new',
      `/cases/${caseId}/canvas`,
      `/review/${state.document.documentId}`,
      `/cases/${caseId}/calculations/${state.computation.activeRunId}`,
      `/cases/${caseId}/calculations/${state.computation.activeRunId}/return-draft`,
      `/clients/${taxCase.clientId}/taxpayer-profile`,
      `/clients/${taxCase.clientId}/taxpayer-identity`,
      '/control',
    ];

    for (const route of routes) {
      await page.goto(route);
      if (route.endsWith('/canvas')) {
        await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Session' })).toHaveCount(0);
      } else {
        await expect(page.locator('main#main-content')).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Session' })).toBeVisible();
      }
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalOverflow(page, route);
    }

    await page.goto('/sign-in');
    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Session' })).toHaveCount(0);
    await expectNoHorizontalOverflow(page, '/sign-in');
  });

  test('covers a frozen return package when one exists', async ({ page }) => {
    const response = await page.request.get(
      `/api/v1/tax-cases/${state.computation.caseId}/return-packages`,
    );
    expect(response.ok()).toBe(true);
    const packages = ((await response.json()) as { items: Array<{ id: string }> }).items;
    test.skip(packages.length === 0, 'No frozen package exists in this run.');

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/cases/${state.computation.caseId}/return-packages/${packages[0]!.id}`);
    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Session' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalOverflow(page, 'return package');
  });
});

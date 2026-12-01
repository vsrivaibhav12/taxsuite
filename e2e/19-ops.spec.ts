import { test, expect } from '@playwright/test';
import { capture, state, storageState } from './helpers';

const FULL_PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/;

test.describe('practice ops drawer (partner: can write)', () => {
  test.use({ storageState: storageState('dev-partner') });

  test('opens from the canvas, shows disabled statutory tabs with reasons, and closes on Esc', async ({
    page,
  }) => {
    for (const size of [
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(`/cases/${state.computation.caseId}/canvas`);
      const opsButton = page.getByRole('button', { name: 'Ops' });
      await expect(opsButton).not.toHaveAttribute('aria-disabled', 'true');
      await opsButton.click();
      await expect(page.getByRole('dialog', { name: 'Ops' })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Ops' })).not.toBeVisible();
    }

    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: 'Ops' }).click();
    const drawer = page.getByRole('dialog', { name: 'Ops' });

    // The advance-tax tab shows the instalment schedule; the client link stays disabled with a
    // reason, never mocked. The disabled tab is aria-disabled, so its click is forced.
    await drawer.getByRole('tab', { name: /Advance Tax/ }).click();
    await expect(
      drawer
        .getByText(/Estimated interest under s\.234C|Advance tax for run|Run a calculation first/)
        .first(),
    ).toBeVisible();
    await drawer.getByRole('tab', { name: /Client doc-request link/ }).click({ force: true });
    await expect(drawer.getByText(/approved integration/)).toBeVisible();
  });

  test('records and edits a billing engagement with masked PANs', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: 'Ops' }).click();
    const drawer = page.getByRole('dialog', { name: 'Ops' });
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: '+ Record engagement' }).click();
    const scope = `E2E ops scope ${Date.now()}`;
    await drawer.getByLabel('Engagement scope').fill(scope);
    await drawer.getByLabel('Quoted').fill('25000.00');
    await drawer.getByLabel('Billed').fill('25000.00');
    await drawer.getByLabel('Status').selectOption('BILLED');
    await drawer.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(drawer.getByText(/recorded\./)).toBeVisible();

    const row = drawer.getByRole('row').filter({ hasText: scope });
    await expect(row).toContainText('25,000.00');
    // A full PAN must never appear in the firm-wide billing list (R15).
    await expect(drawer).not.toContainText(FULL_PAN);

    await row.getByRole('button', { name: 'Edit' }).click();
    await drawer.getByLabel('Collected').fill('10000.00');
    await drawer.getByLabel('Status').selectOption('PARTIALLY_COLLECTED');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText(/saved at version 2/)).toBeVisible();
    const updated = drawer.getByRole('row').filter({ hasText: scope });
    await expect(updated).toContainText('15,000.00');
    await expect(updated).toContainText('partially collected');

    await capture(page, '52-ops-billing.png', { fullPage: false });
  });

  test('shows the filing register, UDIN register and governance mirror', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: 'Ops' }).click();
    const drawer = page.getByRole('dialog', { name: 'Ops' });

    await drawer.getByRole('tab', { name: 'Registers' }).click();
    await expect(
      drawer.getByText(/Read-only mirror of manually recorded filing records/),
    ).toBeVisible();
    await drawer.getByRole('tab', { name: /UDIN & tax audit/ }).click();
    await expect(drawer.getByText(/professional-standards source/)).toBeVisible();

    await drawer.getByRole('tab', { name: 'Governance' }).click();
    await expect(drawer.getByText('Stage 0B', { exact: true })).toBeVisible();
    await expect(drawer.getByText(/Track A · AY 2026-27/)).toBeVisible();
    await expect(drawer.getByText(/Track B · TY 2026-27/)).toBeVisible();
    await expect(drawer).not.toContainText(FULL_PAN);
  });
});

test.describe('practice ops drawer (preparer: read only)', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('reads billing but is not offered write controls', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: 'Ops' }).click();
    const drawer = page.getByRole('dialog', { name: 'Ops' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(/needs the ADMIN or PARTNER role/)).toBeVisible();
    await expect(drawer.getByRole('button', { name: '+ Record engagement' })).toHaveCount(0);
  });
});

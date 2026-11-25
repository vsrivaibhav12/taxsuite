import { test, expect } from '@playwright/test';
import { capture, state, storageState } from './helpers';

test.describe('single-canvas workspace', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('lays out the shell without horizontal overflow at 1366x768 and 1440x900', async ({
    page,
  }) => {
    for (const size of [
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(`/cases/${state.computation.caseId}/canvas`);
      await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
      await expect(page.getByLabel('Live consequence and governance')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
    await capture(page, '50-canvas-1440.png', { fullPage: false });
  });

  test('shows stored-run figures and governance honestly', async ({ page }) => {
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    const rail = page.getByLabel('Live consequence and governance');
    await expect(rail.getByText('Engineering preview, not a tax result')).toBeVisible();
    await expect(
      rail.getByText('manual JSON export only; ERI disabled', { exact: false }),
    ).toBeVisible();
    await expect(rail.getByText('Payload hash (R13)')).toBeVisible();
    // Both evaluated regimes come from one run's structured comparison; one is marked applied.
    await expect(rail.getByText(/Old regime/).first()).toBeVisible();
    await expect(rail.getByText(/New regime/).first()).toBeVisible();
    await expect(rail.getByText(/· applied/)).toHaveCount(1);
    // Gated drawers are disabled with a reason, never mocked.
    await expect(page.getByRole('button', { name: 'Notices' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Ops' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('docks AIS / Docs beside the sheet and opens the queue with masked PANs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/cases/${state.computation.caseId}/canvas`);
    await page.getByRole('button', { name: /^AIS \/ Docs/ }).click();
    await expect(page.getByLabel('AIS / Docs').first()).toBeVisible();
    await expect(page.getByRole('main', { name: 'Return sheet' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Queue/ }).click();
    const queue = page.getByRole('dialog', { name: 'Queue' });
    await expect(queue).toBeVisible();
    // A full PAN (ten characters) must never appear in the multi-client list.
    await expect(queue).not.toContainText(/\b[A-Z]{5}\d{4}[A-Z]\b/);
  });

  test('quick-entry refuses what has no safe write path and writes a deduction otherwise', async ({
    page,
  }) => {
    await page.goto(`/cases/${state.document.caseId}/canvas`);
    const command = page.getByLabel('Quick entry and jump');

    await command.fill('rent 40k/mo');
    await command.press('Enter');
    await expect(page.getByText('has no safe write path yet')).toBeVisible();

    await command.fill('80d 25k');
    await command.press('Enter');
    await expect(page.getByText(/80D claimed amount set to 25000\.00/)).toBeVisible();
    await expect(page.getByText(/Tax figures are stale until you recompute/)).toBeVisible();
  });
});

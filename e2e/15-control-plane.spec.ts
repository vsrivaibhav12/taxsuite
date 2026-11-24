import { expect, test } from '@playwright/test';
import { storageState } from './helpers';

test.use({ storageState: storageState('dev-admin') });

test.describe('Stage 0B control plane', () => {
  test('shows evidence, decision, golden-case and recovery gates without green-washing blockers', async ({
    page,
  }) => {
    await page.goto('/control');

    await expect(page.getByRole('heading', { name: 'Control plane' })).toBeVisible();
    await expect(page.getByText('Stage 0B status')).toBeVisible();
    await expect(page.getByText('BLOCKED').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Source evidence vault' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'CA decision register' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Golden-case intake and approval' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'OPS-001 recovery controls' })).toBeVisible();
    await expect(page.getByText('Node 22 PDF investigation')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record source evidence' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create golden-case intake' })).toBeVisible();
  });
});

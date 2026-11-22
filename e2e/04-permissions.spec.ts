import { test, expect, type Page } from '@playwright/test';
import { computationUrl, factRow, state, storageState } from './helpers';

async function attemptApproval(page: Page, runId: string, note: string, caseId?: string) {
  await page.goto(computationUrl(runId, caseId));
  await page.getByLabel(/Decision note/).fill(note);
  await page.getByRole('button', { name: 'Record approved' }).click();
}

test.describe('approval permission boundaries', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('cannot approve a computation run', async ({ page }) => {
      await attemptApproval(
        page,
        state.computation.activeRunId,
        'Preparer cannot approve this run',
      );
      await expect(page.locator('.approval-form [role="alert"]')).toContainText(
        'cannot perform package:approve',
      );
    });
  });

  test.describe('auditor', () => {
    test.use({ storageState: storageState('dev-auditor') });

    test('can read a run but cannot approve it', async ({ page }) => {
      await attemptApproval(page, state.computation.activeRunId, 'Read-only access cannot approve');
      await expect(page.locator('.approval-form [role="alert"]')).toContainText(
        'cannot perform package:approve',
      );
    });

    test('can read a document but cannot confirm a fact', async ({ page }) => {
      await page.goto(`/review/${state.document.documentId}`);
      await expect(page.getByRole('heading', { name: state.document.filename })).toBeVisible();
      await factRow(page, 'EMPLOYEE_NAME').click();
      await page.getByRole('button', { name: 'Record accept' }).click();
      await expect(page.locator('.review-form [role="alert"]')).toContainText(
        'cannot perform fact:confirm',
      );
    });
  });

  test.describe('administrator', () => {
    test.use({ storageState: storageState('dev-admin') });

    test('cannot approve a computation run', async ({ page }) => {
      await attemptApproval(
        page,
        state.computation.activeRunId,
        'Administrator cannot approve runs',
      );
      await expect(page.locator('.approval-form [role="alert"]')).toContainText(
        'cannot perform package:approve',
      );
    });
  });

  test.describe('partner', () => {
    test.use({ storageState: storageState('dev-partner') });

    test('cannot approve a run the partner created', async ({ page }) => {
      await attemptApproval(
        page,
        state.selfApproval.runId,
        'Attempting to approve my own engineering run',
        state.selfApproval.caseId,
      );
      await expect(page.locator('.approval-form [role="alert"]')).toContainText(
        'The maker of a run cannot decide on it',
      );
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('is refused by the API for a superseded run even outside the UI', async ({ page }) => {
      await page.goto(computationUrl(state.computation.supersededRunId));
      const cookies = await page.context().cookies();
      const csrf = cookies.find((cookie) => cookie.name === 'taxsuite_csrf')?.value ?? '';
      const response = await page.request.post(
        `/api/v1/tax-cases/${state.computation.caseId}/calculations/${state.computation.supersededRunId}/approvals`,
        {
          headers: { 'x-csrf-token': csrf },
          data: { decision: 'APPROVED', note: 'Superseded runs cannot be approved' },
        },
      );
      expect(response.status()).toBe(409);
    });
  });
});

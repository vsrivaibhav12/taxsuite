import { test, expect } from '@playwright/test';
import { capture, computationUrl, factRow, pageAlert, state, storageState } from './helpers';

/**
 * Curated screenshots for docs/evidence/p4. They are re-taken on every run but
 * only overwrite the tracked set when EVIDENCE_REFRESH=1 (otherwise they go to
 * test-results/evidence-preview); review them before committing a refresh.
 */
test.describe('P4 evidence capture', () => {
  test('captures sign-in, denied login, MFA denial, review and approval states', async ({
    browser,
  }) => {
    test.slow();

    const anonymous = await browser.newContext();
    const anonymousPage = await anonymous.newPage();
    try {
      await anonymousPage.goto('/sign-in?returnTo=/');
      await capture(anonymousPage, '01-sign-in.png');

      await anonymousPage
        .getByRole('link', { name: 'Sign in with the firm identity provider' })
        .click();
      await anonymousPage.getByRole('button', { name: 'Deny sign-in' }).click();
      await anonymousPage.waitForURL(/\/sign-in\?error=access_denied/);
      await expect(pageAlert(anonymousPage, 'Sign-in was cancelled')).toBeVisible();
      await capture(anonymousPage, '02-denied-login.png');
    } finally {
      await anonymous.close();
    }

    const noMfa = await browser.newContext({ storageState: storageState('dev-reviewer-no-mfa') });
    const noMfaPage = await noMfa.newPage();
    try {
      await noMfaPage.goto(`/review/${state.document.documentId}`);
      await expect(pageAlert(noMfaPage, 'Multi-factor authentication is required')).toBeVisible();
      await expect(noMfaPage.getByRole('navigation', { name: 'Session' })).toContainText(
        'MFA required',
      );
      await capture(noMfaPage, '03-mfa-denied.png');
    } finally {
      await noMfa.close();
    }

    const preparer = await browser.newContext({ storageState: storageState('dev-preparer') });
    const preparerPage = await preparer.newPage();
    try {
      await preparerPage.goto(`/review/${state.document.documentId}`);
      await factRow(preparerPage, 'TDS_DEDUCTED').click();
      await expect(preparerPage.getByRole('region', { name: 'Review history' })).toContainText(
        'ACCEPTED',
      );
      await capture(preparerPage, '04-document-review.png');

      await preparerPage.goto(computationUrl(state.computation.activeRunId));
      await expect(preparerPage.locator('.badge')).toHaveText('NOT A TAX RESULT');
      await expect(preparerPage.getByRole('region', { name: 'Computation totals' })).toBeVisible();
      await capture(preparerPage, '05-computation-review.png');
    } finally {
      await preparer.close();
    }

    const admin = await browser.newContext({ storageState: storageState('dev-admin') });
    const adminPage = await admin.newPage();
    try {
      await adminPage.goto(computationUrl(state.selfApproval.runId, state.selfApproval.caseId));
      await adminPage.getByLabel(/Decision note/).fill('Administrator cannot approve runs');
      await adminPage.getByRole('button', { name: 'Record approved' }).click();
      await expect(adminPage.locator('.approval-form [role="alert"]')).toContainText(
        'cannot perform package:approve',
      );
      await capture(adminPage, '06-approval-blocked.png');
    } finally {
      await admin.close();
    }

    const reviewer = await browser.newContext({ storageState: storageState('dev-reviewer') });
    const reviewerPage = await reviewer.newPage();
    try {
      await reviewerPage.goto(computationUrl(state.computation.activeRunId));
      await expect(reviewerPage.getByRole('status')).toContainText('Active decision: APPROVED');
      await capture(reviewerPage, '07-approval-recorded.png');
    } finally {
      await reviewer.close();
    }
  });
});

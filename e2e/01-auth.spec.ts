import { test, expect } from '@playwright/test';
import { pageAlert, sessionBar, signInThroughIdp, state, storageState } from './helpers';

test.describe('authentication and session lifecycle', () => {
  const roles: Array<[string, string]> = [
    ['Dev Preparer', 'TAX_PREPARER'],
    ['Dev Reviewer', 'REVIEWER'],
    ['Dev Partner', 'PARTNER'],
    ['Dev Administrator', 'ADMIN'],
    ['Dev Auditor', 'AUDITOR'],
  ];

  test('signs in every synthetic role and signs out again', async ({ page }) => {
    test.slow();
    for (const [account, roleCode] of roles) {
      await signInThroughIdp(page, account);
      await expect(sessionBar(page)).toContainText(roleCode);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.waitForURL(/\/sign-in\?loggedOut=1/);
      await expect(page.getByText('You have signed out.')).toBeVisible();
      await expect(sessionBar(page)).toHaveCount(0);
    }
  });

  test('preserves the requested destination through a successful login', async ({ page }) => {
    const destination = `/review/${state.document.documentId}`;
    await page.goto(`/sign-in?returnTo=${encodeURIComponent(destination)}`);
    await page.getByRole('link', { name: 'Sign in with the firm identity provider' }).click();
    await page.getByRole('button', { name: /Sign in as Dev Preparer/ }).click();
    await page.waitForURL(`**${destination}`);
    await expect(page.getByRole('heading', { name: state.document.filename })).toBeVisible();
  });

  test('returns a provider-denied login to the sign-in page without a session', async ({
    page,
  }) => {
    await page.goto('/sign-in?returnTo=/');
    await page.getByRole('link', { name: 'Sign in with the firm identity provider' }).click();
    await page.getByRole('button', { name: 'Deny sign-in' }).click();
    await page.waitForURL(/\/sign-in\?error=access_denied/);
    await expect(pageAlert(page, 'Sign-in was cancelled')).toBeVisible();
    await expect(sessionBar(page)).toHaveCount(0);
  });

  test('redirects an expired session to sign-in with the original destination', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    await context.addCookies([
      { name: 'taxsuite_session', value: 'expired-session-token', url: state.webUrl },
    ]);
    const page = await context.newPage();
    try {
      await page.goto(`/review/${state.document.documentId}`);
      await page.waitForURL(/\/sign-in\?expired=1/);
      const url = new URL(page.url());
      expect(url.pathname).toBe('/sign-in');
      expect(url.searchParams.get('expired')).toBe('1');
      expect(url.searchParams.get('returnTo')).toBe(`/review/${state.document.documentId}`);
      await expect(page.getByRole('status')).toContainText('session has expired');
    } finally {
      await context.close();
    }
  });

  test('refuses a reviewer session that did not satisfy multi-factor authentication', async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: storageState('dev-reviewer-no-mfa') });
    const page = await context.newPage();
    try {
      await page.goto(`/review/${state.document.documentId}`);
      await expect(
        pageAlert(
          page,
          'Multi-factor authentication is required for administrator, reviewer and partner roles',
        ),
      ).toBeVisible();
      await expect(sessionBar(page)).toContainText('MFA required');
      await expect(sessionBar(page)).toContainText('REVIEWER');
      await expect(sessionBar(page)).not.toContainText('Sign in');
    } finally {
      await context.close();
    }
  });
});

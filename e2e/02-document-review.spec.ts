import { test, expect } from '@playwright/test';
import path from 'node:path';
import { evidenceDir, factRow, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('document review', () => {
  const reviewUrl = () => `/review/${state.document.documentId}`;

  // Run with E2E_HEADED=1 to check the embedded PDF viewer with the installed
  // Chrome channel; headless Chrome does not render the PDF plugin.
  test('captures the PDF pane in headed Chrome', async ({ page }) => {
    test.skip(process.env.E2E_HEADED !== '1', 'headed evidence capture only');
    await page.goto(reviewUrl());
    const pane = page.locator('.pdf-pane');
    const frame = pane.locator('iframe');
    await expect(frame).toHaveAttribute('src', /\/content#page=1&zoom=page-width$/);

    const response = await page.request.get(
      `/api/v1/documents/${state.document.documentId}/content`,
    );
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/pdf');
    expect(response.headers()['content-disposition']).toMatch(/^inline/);
    expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');

    // Chrome's PDF viewer replaces the frame document once it accepts the
    // inline PDF; an attachment disposition leaves an empty HTML document.
    await expect
      .poll(() =>
        frame.evaluate(
          (element) => (element as HTMLIFrameElement).contentDocument?.contentType ?? null,
        ),
      )
      .toBe('application/pdf');

    await pane.screenshot({ path: path.join(evidenceDir, '08-pdf-preview-headed.png') });
    await expect(page.getByRole('heading', { name: state.document.filename })).toBeVisible();
  });

  test('rejects a decision sent without the CSRF header and keeps the fact pending', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: () => '',
        set: () => undefined,
      });
    });
    await page.goto(reviewUrl());
    await factRow(page, 'EMPLOYEE_NAME').click();
    await page.getByRole('button', { name: 'Record accept' }).click();
    await expect(page.locator('.review-form [role="alert"]')).toContainText(
      'CSRF token is missing or invalid',
    );
    await expect(factRow(page, 'EMPLOYEE_NAME')).toContainText('PENDING');
  });

  test('accepts, corrects and rejects extracted facts and shows the history', async ({ page }) => {
    test.slow();
    await page.goto(reviewUrl());
    await expect(page.getByRole('heading', { name: state.document.filename })).toBeVisible();

    await factRow(page, 'TDS_DEDUCTED').click();
    await page.getByLabel(/Reason/).fill('Matches Form 16 Part B');
    await page.getByRole('button', { name: 'Record accept' }).click();
    await expect(factRow(page, 'TDS_DEDUCTED')).toContainText('ACCEPTED');

    await factRow(page, 'SALARY_TAXABLE').click();
    await page.getByRole('radio', { name: 'CORRECT' }).check();
    await page.getByLabel('Corrected value').fill('1500000.00');
    await page.getByLabel(/Reason/).fill('Rounded check against Part B');
    await page.getByRole('button', { name: 'Record correct' }).click();
    await expect(factRow(page, 'SALARY_TAXABLE')).toContainText('CORRECTED');

    await factRow(page, 'EMPLOYER_TAN').click();
    await page.getByRole('radio', { name: 'REJECT' }).check();
    await page.getByLabel(/Reason/).fill('Not needed for ITR-1');
    await page.getByRole('button', { name: 'Record reject' }).click();
    await expect(factRow(page, 'EMPLOYER_TAN')).toContainText('REJECTED');

    await factRow(page, 'TDS_DEDUCTED').click();
    const history = page.getByRole('region', { name: 'Review history' });
    await expect(history).toContainText('ACCEPTED');
    await expect(history).toContainText('Matches Form 16 Part B');
  });
});

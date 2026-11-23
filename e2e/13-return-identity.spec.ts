import { test, expect } from '@playwright/test';
import { computationUrl, pageAlert, state, storageState } from './helpers';

test.use({ storageState: storageState('dev-preparer') });

test.describe('return identity feeds the ITR-1 draft', () => {
  test('a preparer records the identity and the draft reflects it, still listing real gaps', async ({
    page,
  }) => {
    const draftUrl = `${computationUrl(state.computation.activeRunId)}/return-draft`;
    await page.goto(draftUrl);
    await expect(
      page.getByRole('note').filter({ hasText: 'Identity details are included' }),
    ).toBeVisible();

    // Nothing is recorded yet, so the identity sections are listed as gaps.
    const mapping = page.getByRole('region', { name: 'Field mapping' });
    await expect(mapping).toContainText('No taxpayer identity is recorded for this client');

    await page.getByRole('link', { name: 'return identity page' }).click();
    await expect(page).toHaveURL(/\/taxpayer-identity$/);
    await expect(page.getByRole('heading', { name: 'Return identity' })).toBeVisible();
    await expect(page.getByText('No identity has been recorded yet.')).toBeVisible();

    await page.getByLabel('First name').fill('Asha');
    await page.getByLabel("Father's name").fill('Ravi Sharma');
    await page.getByLabel('Date of birth').fill('1985-04-12');
    await page.getByLabel('Employer category').selectOption('OTH');
    await page.getByLabel('Flat / door / building no.').fill('12');
    await page.getByLabel('Locality or area').fill('MG Road');
    await page.getByLabel('City, town or district').fill('Bengaluru');
    await page.getByRole('combobox', { name: 'State' }).selectOption('15');
    await page.getByLabel('PIN code').fill('560001');

    await page.getByRole('button', { name: 'Add a bank account' }).click();
    await page.getByLabel('IFSC').fill('hdfc0001234');
    await page.getByLabel('Bank name').fill('Example Bank');
    await page.getByLabel('Account number').fill('123456789012');
    await page.getByLabel('Use for refund').check();

    await page.getByRole('button', { name: 'Save identity' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Identity saved.' })).toBeVisible();

    // The server normalised the IFSC and stores it encrypted; the form is reloaded from the response.
    await expect(page.getByLabel('IFSC')).toHaveValue('HDFC0001234');
    await page.reload();
    await expect(page.getByLabel("Father's name")).toHaveValue('Ravi Sharma');
    await expect(page.getByLabel('Account number')).toHaveValue('123456789012');

    await page.goto(draftUrl);
    const sections = page.getByRole('table', { name: 'Coverage by section' });
    await expect(sections).toContainText('PersonalInfo');
    await expect(mapping).toContainText('Left empty');
    // This synthetic client has no PAN, mobile or email: the draft says so instead of inventing them.
    await expect(mapping).toContainText('The client has no PAN recorded');
    // The recorded values are present but never shown unmasked.
    await page.getByText('Show JSON').click();
    const json = page.locator('.json-view');
    await expect(json).toContainText('1985-04-12');
    await expect(json).toContainText('XXXXXXXX9012');
    await expect(json).not.toContainText('123456789012');
  });

  test('rejects a bad value and names the field', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/return-draft`);
    await page.getByRole('link', { name: 'return identity page' }).click();
    await page.getByLabel('PIN code').fill('012345');
    await page.getByRole('button', { name: 'Save identity' }).click();
    await expect(pageAlert(page, /pinCode/)).toBeVisible();
  });
});

test.describe('identity is not offered to read-only users', () => {
  test.use({ storageState: storageState('dev-auditor') });

  test('the draft explains that identity is withheld', async ({ page }) => {
    await page.goto(`${computationUrl(state.computation.activeRunId)}/return-draft`);
    await expect(
      page.getByRole('note').filter({ hasText: 'cannot read identity details' }),
    ).toBeVisible();
  });
});

import { test, expect } from '@playwright/test';
import {
  canvasUrl,
  capture,
  csrfToken,
  fullSchedule,
  openAisDock,
  openDrawer,
  sheetCard,
  state,
  storageState,
} from './helpers';

test.describe('work dashboard', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('lists own assigned cases and open periods', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();

      const cases = page.getByRole('region', { name: 'My assigned cases' });
      const seeded = cases
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name: 'DEV-0001' }) });
      await expect(seeded.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
      await expect(seeded.getByText('Synthetic Dev Client')).toBeVisible();
      await expect(seeded.getByText('Draft', { exact: true })).toBeVisible();
      await expect(seeded.getByText('Preparer', { exact: true })).toBeVisible();

      const periods = page.getByRole('region', { name: 'Open tax periods' });
      await expect(periods.getByText('FY2025-26 · AY 2026-27')).toBeVisible();
      await expect(periods.getByText('TY2026-27 · TY 2026-27')).toBeVisible();
      await expect(periods.getByText('Income-tax Act, 1961').first()).toBeVisible();
      await expect(periods.getByText('Income-tax Act, 2025').first()).toBeVisible();

      await capture(page, '09-work-dashboard.png');
    });

    test('opens the case workspace from the dashboard', async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('region', { name: 'My assigned cases' })
        .getByRole('row')
        .filter({ hasText: 'DEV-0001' })
        .getByRole('link', { name: 'Workspace' })
        .click();
      await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+\/canvas$/);
      await expect(page.getByTestId('case-reference')).toHaveText('DEV-0001');
      await expect(page.getByText('Recording a value is not a confirmation')).toBeVisible();

      const dock = await openAisDock(page);
      await expect(dock).toContainText('No documents uploaded');
      await expect(dock.getByRole('region', { name: 'Recorded facts' })).toContainText(
        'No tax facts',
      );
      await expect(dock.getByRole('region', { name: 'Reconciliation runs' })).toContainText(
        'No reconciliation runs',
      );
      await capture(page, '11-case-workspace-empty.png');

      const review = await openDrawer(page, 'Review & Sign');
      await expect(review).toContainText('No runs yet.');
    });

    test('shows documents, facts and runs for a prepared case', async ({ page }) => {
      await page.goto(canvasUrl(state.computation.caseId));
      await expect(page.getByTestId('case-reference')).toHaveText(/^Case /);

      const dock = await openAisDock(page);
      await expect(
        dock.getByRole('table', { name: 'Documents' }).getByText('form16-e2e.pdf'),
      ).toBeVisible();
      const facts = dock.getByRole('region', { name: 'Recorded facts' });
      await expect(facts.getByText('ITR_DUE_DATE')).toBeVisible();
      await expect(facts.getByText('CONFIRMED').first()).toBeVisible();

      const review = await openDrawer(page, 'Review & Sign');
      await expect(review.getByText('engineering preview').first()).toBeVisible();
      await expect(review.getByText('ENGINE-TEST-NON-STATUTORY').first()).toBeVisible();
      await expect(review.getByRole('link', { name: 'Open and decide' })).toHaveCount(2);
      await capture(page, '10-case-workspace.png');

      await review.getByRole('link', { name: 'Open and decide' }).first().click();
      await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
    });

    test('separates readiness dimensions and links each missing item to its panel', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const review = await openDrawer(page, 'Review & Sign');

      const readiness = review.getByRole('region', { name: 'Case readiness' });
      const preparation = readiness.getByRole('article', {
        name: 'Preparation progress: Action required',
      });
      await expect(preparation).toContainText('preparation steps complete');

      const taxData = readiness.getByRole('article', {
        name: 'Tax-data readiness: Action required',
      });
      await expect(taxData.locator('.readiness-counts dd').nth(1)).toHaveText('1');
      await expect(taxData).toContainText('Warnings');

      await expect(
        readiness.getByRole('article', { name: 'Approval readiness: Blocked' }),
      ).toContainText('The reviewer rejected the latest run');

      const missing = review.getByRole('region', { name: 'Missing information' });
      const rejection = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Reviewer rejected the computation' });
      await expect(rejection.getByText('Blocking', { exact: true })).toBeVisible();
      await expect(rejection).toContainText('Synthetic rejection');
      await expect(rejection).toContainText('Approval');

      const reconciliation = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Reconciliation differences are unresolved' });
      await expect(reconciliation.getByText('Warning', { exact: true })).toBeVisible();
      await expect(reconciliation.getByText('Tax data')).toBeVisible();

      const profile = missing
        .locator('li.missing-item')
        .filter({ hasText: 'Taxpayer profile not recorded' });
      await expect(profile.getByText('Not started', { exact: true })).toBeVisible();
      await expect(profile.getByText('Preparation')).toBeVisible();

      await capture(page, '22-readiness-blocked.png');

      // The rejection links to the review decision, which is in the same drawer.
      await rejection.getByRole('link', { name: 'Open' }).click();
      await expect(review.getByRole('region', { name: 'Review decision' })).toContainText(
        'REJECTED · engineering acknowledgement',
      );
    });

    test('records an income head in the case setup without creating an income item', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));

      const salary = sheetCard(page, 'Income from salary and HRA');
      const salaryRow = salary.getByRole('row').filter({ hasText: '1500000.00' });
      await expect(salaryRow).toHaveCount(1);
      const sections = page.getByRole('navigation', { name: 'Return sections' }).getByRole('list');
      await expect(sections.getByRole('button', { name: /House property/ })).toHaveCount(0);

      await page.getByRole('button', { name: '+ House property' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'House property added to the case setup.' }),
      ).toBeVisible();

      await page.reload();
      await expect(
        page
          .getByRole('navigation', { name: 'Return sections' })
          .getByRole('list')
          .getByRole('button', { name: /House property/ }),
      ).toHaveCount(1);
      await expect(page.getByRole('button', { name: '+ House property' })).toHaveCount(0);
      const review = await openDrawer(page, 'Review & Sign');
      await expect(
        review
          .getByRole('region', { name: 'Case readiness' })
          .getByRole('article', { name: 'Preparation progress: Action required' }),
      ).toContainText('4 of 7 preparation steps complete');
      await page.keyboard.press('Escape');

      await expect(salaryRow).toHaveCount(1);
      await expect(page.getByText('Income source categories not selected')).toHaveCount(0);

      await capture(page, '23-case-setup-persisted.png');
    });

    test('rejects a stale case-setup change and succeeds after a reload', async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('region', { name: 'My assigned cases' })
        .getByRole('row')
        .filter({ hasText: 'DEV-0001' })
        .getByRole('link', { name: 'Workspace' })
        .click();
      await expect(page.getByTestId('case-reference')).toHaveText('DEV-0001');

      const caseId = new URL(page.url()).pathname.split('/').at(-2)!;
      const loaded = await page.request.get(`/api/v1/tax-cases/${caseId}`);
      expect(loaded.ok()).toBe(true);
      const etag = loaded.headers()['etag'];
      expect(etag).toBeTruthy();
      const external = await page.request.put(`/api/v1/tax-cases/${caseId}/case-setup`, {
        headers: { 'x-csrf-token': await csrfToken(page), 'if-match': etag },
        data: { schemaVersion: 1, incomeSourceCategories: ['SALARY'] },
      });
      expect(external.status()).toBe(200);

      await page.getByRole('button', { name: '+ House property' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'changed since it loaded' }),
      ).toBeVisible();
      await capture(page, '24-case-setup-stale.png');

      await page.reload();
      await page.getByRole('button', { name: '+ House property' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'House property added to the case setup.' }),
      ).toBeVisible();
    });

    test('records a salary item with provenance and rejects a malformed amount', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const income = sheetCard(page, 'Income from salary and HRA');
      await expect(page.getByText('Recording a value is not a confirmation')).toBeVisible();
      await expect(
        income.getByText('Salary components not recorded in this schedule'),
      ).toBeVisible();

      await income.getByRole('button', { name: 'Add salary' }).click();
      const form = income.getByRole('form', { name: 'Add salary' });
      await expect(form.getByLabel('Exempt salary')).toHaveValue('0.00');
      await form.getByLabel('Employer').fill('Synthetic E2E Employer');
      await form.getByLabel('Gross salary').fill('1,200.00');
      await form.getByRole('button', { name: 'Add salary' }).click();
      await expect(
        form.getByText('Enter the gross salary as a number with up to two decimals', {
          exact: false,
        }),
      ).toBeVisible();

      await form.getByLabel('Gross salary').fill('1200000.00');
      await form.getByLabel('Professional tax (recorded amount)').fill('2400.00');
      await form.getByLabel('Source reference').fill('Synthetic Form 16');
      const documentSelect = form.getByLabel('Source document');
      const documentValue = await documentSelect.locator('option').nth(1).getAttribute('value');
      await documentSelect.selectOption(documentValue ?? '');
      await capture(page, '25-salary-schedule-form.png');
      await form.getByRole('button', { name: 'Add salary' }).click();
      await expect(income.getByText('Salary item added.')).toBeVisible();

      const row = income.getByRole('row').filter({ hasText: 'Synthetic E2E Employer' });
      await expect(row).toContainText('1200000.00');
      await expect(row).toContainText('2400.00');
      await expect(row).toContainText('Synthetic Form 16');
      await expect(row).toContainText('form16-e2e.pdf');
      await page.reload();
      await expect(
        sheetCard(page, 'Income from salary and HRA')
          .getByRole('row')
          .filter({ hasText: 'Synthetic E2E Employer' }),
      ).toHaveCount(1);
    });

    test('autosaves an edited salary item through the versioned API', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const income = sheetCard(page, 'Income from salary and HRA');
      const row = income.getByRole('row').filter({ hasText: 'Synthetic E2E Employer' });
      await expect(row).toContainText('1200000.00');

      await row.getByRole('button', { name: 'Edit' }).click();
      const form = income.getByRole('form', { name: 'Edit salary' });
      await form.getByLabel('Gross salary').fill('1250000.00');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await expect(row).toContainText('1250000.00');
      await capture(page, '25-salary-autosave.png');
      await form.getByRole('button', { name: 'Close' }).click();
      await expect(form).not.toBeVisible();
      await page.reload();
      await expect(
        sheetCard(page, 'Income from salary and HRA')
          .getByRole('row')
          .filter({ hasText: 'Synthetic E2E Employer' }),
      ).toContainText('1250000.00');
    });

    test('records savings, fixed deposit and dividend entries as separate categories', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const card = sheetCard(page, 'Income from other sources');
      const income = await fullSchedule(card);
      await expect(income.getByText('Other sources schedule')).toBeVisible();
      await expect(income.getByText('No other-source income recorded yet.')).toBeVisible();

      const add = async (category: string, name: string, amount: string, reference: string) => {
        await income.getByRole('button', { name: 'Add other source' }).click();
        const form = income.getByRole('form', { name: 'Add other source' });
        await expect(form.getByLabel('Exempt amount')).toHaveValue('0.00');
        await form.getByLabel('Category').selectOption({ label: category });
        await form.getByLabel(/^(Bank or institution|Company, fund or payer)$/).fill(name);
        await form.getByLabel('Amount received').fill(amount);
        await form.getByLabel('Source reference').fill(reference);
        await form.getByRole('button', { name: 'Add entry' }).click();
        await expect(income.getByText('Other-source entry added.')).toBeVisible();
      };

      // A malformed amount and a full account number are refused before any request.
      await income.getByRole('button', { name: 'Add other source' }).click();
      const bad = income.getByRole('form', { name: 'Add other source' });
      await bad.getByLabel(/^Bank or institution$/).fill('Synthetic Bank');
      await bad.getByLabel('Amount received').fill('12,500.00');
      await bad.getByLabel('Account reference (masked, optional)').fill('123456789012');
      await bad.getByRole('button', { name: 'Add entry' }).click();
      await expect(
        bad.getByText('Enter the amount as a number with up to two decimals', { exact: false }),
      ).toBeVisible();
      await expect(bad.getByText('Use a masked reference such as XXXX1234')).toBeVisible();
      await bad.getByRole('button', { name: 'Cancel' }).click();

      await add(
        'Savings account interest',
        'Synthetic Savings Bank',
        '12500.00',
        'Bank certificate',
      );
      await add(
        'Fixed deposit interest',
        'Synthetic FD Bank',
        '30000.00',
        'FD interest certificate',
      );
      await add('Dividends', 'Synthetic Equity Fund', '5000.00', 'Dividend statement');

      const savings = income.getByRole('row').filter({ hasText: 'Synthetic Savings Bank' });
      await expect(savings).toContainText('Savings account interest');
      await expect(savings).toContainText('12500.00');
      await expect(savings).toContainText('Bank certificate');
      await expect(income.getByRole('row').filter({ hasText: 'Synthetic FD Bank' })).toContainText(
        'Fixed deposit interest',
      );
      await expect(
        income.getByRole('row').filter({ hasText: 'Synthetic Equity Fund' }),
      ).toContainText('Dividends');
      await expect(income.getByLabel('Recorded totals by category')).toContainText(
        'Fixed deposit interest: 30000.00 recorded across 1 entry',
      );
      await capture(page, '31-other-sources-schedule.png');

      await page.reload();
      const reloaded = await fullSchedule(sheetCard(page, 'Income from other sources'));
      await expect(reloaded.getByRole('row').filter({ hasText: 'Synthetic' })).toHaveCount(3);
    });

    test('autosaves an edited other-source entry through the versioned API', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const income = await fullSchedule(sheetCard(page, 'Income from other sources'));
      const row = income.getByRole('row').filter({ hasText: 'Synthetic Equity Fund' });
      await row.getByRole('button', { name: 'Edit' }).click();
      const form = income.getByRole('form', { name: 'Edit other source' });
      await form.getByLabel('Amount received').fill('5250.00');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await expect(row).toContainText('5250.00');
      await capture(page, '31-other-sources-autosave.png');

      // An invalid edit is held back and reported, not sent.
      await form.getByLabel('Amount received').fill('52x50');
      await expect(
        form.getByText('Fix the highlighted fields before the change can be saved.'),
      ).toBeVisible();
      await form.getByLabel('Amount received').fill('5250.00');
      await form.getByRole('button', { name: 'Close' }).click();
      await page.reload();
      const reloaded = await fullSchedule(sheetCard(page, 'Income from other sources'));
      await expect(
        reloaded.getByRole('row').filter({ hasText: 'Synthetic Equity Fund' }),
      ).toContainText('5250.00');
    });

    test('records basic information without confirming any fact', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const basic = sheetCard(page, 'Assessee and filing basis');
      await expect(basic.getByText('Profile not recorded yet')).toBeVisible();

      const form = await fullSchedule(basic);
      await form.getByLabel('Taxpayer category').fill('Individual');
      await form.getByLabel('Default residential status').fill('Resident');
      await form.getByRole('button', { name: 'Save profile' }).click();
      await expect(basic.getByText('Profile recorded', { exact: true })).toBeVisible();
      const dock = await openAisDock(page);
      await expect(dock.getByRole('region', { name: 'Recorded facts' })).not.toContainText(
        'Profile confirmed',
      );
      await page.keyboard.press('Escape');
      await capture(page, '26-basic-information.png');
    });

    test('records a deduction claim and a tax credit without confirming a fact', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));

      const deductions = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
      await deductions.getByRole('button', { name: 'Add deduction claim' }).click();
      const claimForm = deductions.getByRole('form', { name: 'Add deduction claim' });
      await claimForm.getByLabel('Provision').selectOption('SEC_80C');
      await claimForm.getByLabel('Amount claimed').fill('150000.00');
      await claimForm.getByLabel('Evidence status').selectOption('SUPPORTED');
      await claimForm.getByLabel('Source reference').fill('Synthetic premium receipts');
      await claimForm.getByRole('button', { name: 'Add claim' }).click();
      await expect(deductions.getByText('Deduction claim added.')).toBeVisible();

      const claimRow = deductions.getByRole('row').filter({ hasText: 'SEC_80C' });
      await expect(claimRow).toContainText('150000.00');
      await expect(claimRow).toContainText('Supported by evidence');
      await expect(claimRow).toContainText('Synthetic premium receipts');
      await expect(claimRow).toContainText('Not determined');

      const credits = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
      await credits.getByRole('button', { name: 'Add tax credit' }).click();
      const creditForm = credits.getByRole('form', { name: 'Add tax credit' });
      await creditForm.getByLabel('Amount claimed').fill('50000.00');
      await creditForm.getByLabel('Deductor').fill('Synthetic Deductor Pvt Ltd');
      await creditForm
        .getByLabel('TDS certificate or Form 16/16A reference')
        .fill('Synthetic Form 16A');
      await capture(page, '27-deduction-and-credit-editors.png');
      await creditForm.getByRole('button', { name: 'Add credit' }).click();
      await expect(credits.getByText('Tax credit added.')).toBeVisible();

      const creditRow = credits.getByRole('row').filter({ hasText: 'Synthetic Deductor' });
      await expect(creditRow).toContainText('50000.00');
      await expect(creditRow).toContainText('Synthetic Form 16A');

      await page.reload();
      const deductionsAgain = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
      await expect(deductionsAgain.getByRole('row').filter({ hasText: 'SEC_80C' })).toHaveCount(1);
      const creditsAgain = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
      await expect(
        creditsAgain.getByRole('row').filter({ hasText: 'Synthetic Deductor' }),
      ).toHaveCount(1);

      const dock = await openAisDock(page);
      const facts = dock.getByRole('region', { name: 'Recorded facts' });
      await expect(facts).toContainText('0 proposed');
      await expect(facts).not.toContainText('SEC_80C');
      await expect(facts).not.toContainText('Synthetic Deductor');
    });

    test('keeps claimed, evidence, approved and allowed amounts distinct and autosaves', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const deductions = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
      await expect(
        deductions.getByText('Not determined: no approved statutory rule release'),
      ).toBeVisible();

      await deductions.getByRole('button', { name: 'Add deduction claim' }).click();
      const bad = deductions.getByRole('form', { name: 'Add deduction claim' });
      await expect(bad.getByLabel('Approved amount')).toBeDisabled();
      await bad.getByLabel('Provision').selectOption('SEC_80D');
      await bad.getByLabel('Amount claimed').fill('25,000');
      await bad.getByRole('button', { name: 'Add claim' }).click();
      await expect(
        bad.getByText('Enter the claimed amount as a number with up to two decimals', {
          exact: false,
        }),
      ).toBeVisible();
      await bad.getByLabel('Amount claimed').fill('25000.00');
      await capture(page, '32-deduction-schedule-form.png');
      await bad.getByRole('button', { name: 'Add claim' }).click();
      await expect(deductions.getByText('Deduction claim added.')).toBeVisible();

      const row = deductions.getByRole('row').filter({ hasText: 'SEC_80D' });
      await expect(row).toContainText('Not reviewed');
      await expect(row).toContainText('Manual entry');
      await row.getByRole('button', { name: 'Edit' }).click();
      const form = deductions.getByRole('form', { name: 'Edit deduction claim' });
      await expect(form.getByLabel('Provision')).toBeDisabled();
      await form.getByLabel('Evidence status').selectOption('PARTIAL');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await expect(row).toContainText('Partly supported');
      await capture(page, '32-deduction-schedule-autosave.png');
      await form.getByRole('button', { name: 'Close' }).click();
      await page.reload();
      const reloaded = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
      await expect(reloaded.getByRole('row').filter({ hasText: 'SEC_80D' })).toContainText(
        'Partly supported',
      );
    });

    test('records TDS, TCS, advance tax and self-assessment tax and autosaves an edit', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const credits = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
      await expect(credits.getByText('Taxes paid schedule')).toBeVisible();

      const add = async (
        kind: string,
        payerLabel: string,
        payer: string,
        amount: string,
        date: string,
      ) => {
        await credits.getByRole('button', { name: 'Add tax credit' }).click();
        const form = credits.getByRole('form', { name: 'Add tax credit' });
        await form.getByLabel('Kind of credit').selectOption({ label: kind });
        await form.getByLabel(payerLabel).fill(payer);
        await form.getByLabel('Amount claimed').fill(amount);
        if (date) await form.getByLabel(/^Date of/).fill(date);
        await form.getByRole('button', { name: 'Add credit' }).click();
        await expect(credits.getByText('Tax credit added.')).toBeVisible();
      };

      await credits.getByRole('button', { name: 'Add tax credit' }).click();
      const bad = credits.getByRole('form', { name: 'Add tax credit' });
      await bad.getByLabel('Amount claimed').fill('5,000');
      await bad.getByLabel(/^Date of/).fill('2025-02-30');
      await bad.getByRole('button', { name: 'Add credit' }).click();
      await expect(
        bad.getByText('Enter the amount as a number with up to two decimals', { exact: false }),
      ).toBeVisible();
      await expect(bad.getByText('Use a real calendar date')).toBeVisible();
      await expect(bad.getByLabel('Matched amount')).toBeDisabled();
      await bad.getByRole('button', { name: 'Cancel' }).click();

      await add('TCS', 'Collector', 'Synthetic Collector Ltd', '1500.00', '');
      await add('Advance tax', 'Bank where paid', 'Synthetic Bank', '20000.00', '2025-12-15');
      await add(
        'Self-assessment tax',
        'Bank where paid',
        'Synthetic Bank',
        '8000.00',
        '2026-07-20',
      );
      await capture(page, '33-credit-schedule.png');

      const advance = credits.getByRole('row').filter({ hasText: 'Advance tax' });
      await expect(advance).toContainText('20000.00');
      await expect(advance).toContainText('2025-12-15');
      await expect(advance).toContainText('Manual entry');

      await advance.getByRole('button', { name: 'Edit' }).click();
      const form = credits.getByRole('form', { name: 'Edit tax credit' });
      await expect(form.getByLabel('Kind of credit')).toBeDisabled();
      await form.getByLabel('Amount claimed').fill('22000.00');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await expect(advance).toContainText('22000.00');
      await capture(page, '33-credit-schedule-autosave.png');
      await form.getByRole('button', { name: 'Close' }).click();
      await page.reload();
      const reloaded = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
      await expect(reloaded.getByRole('row').filter({ hasText: 'Advance tax' })).toContainText(
        '22000.00',
      );
    });

    test('creates an engineering preview and labels it not a tax result', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const runs = await openDrawer(page, 'Explain');

      await runs.getByRole('button', { name: 'Prepare preview' }).click();
      const release = runs.locator('dl', { hasText: 'AY 2026-27 rule release R1' });
      await expect(release.getByText('ACT1961.AY2026-27.R1')).toBeVisible();
      await expect(release.getByText('statutory parameters, owner-unverified')).toBeVisible();

      const override = runs.getByLabel('Reason for previewing incomplete data');
      if (await override.isVisible()) {
        await override.fill('Synthetic preview while supporting documents are outstanding');
      }
      await capture(page, '28-preview-panel.png');

      await runs.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
      await expect(
        runs.getByText(/Preview run #\d+ (saved|was recorded as failed)\./),
      ).toBeVisible();
      await expect(runs.getByText('It is not a tax result.')).toBeVisible();

      await capture(page, '29-preview-run-saved.png');
      await runs.getByRole('link', { name: 'Open preview run' }).click();
      await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
    });

    test('previews after a schedule edit, shows the inputs used and preserves the earlier run', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      let runs = await openDrawer(page, 'Explain');

      const createPreview = async () => {
        const start = runs.getByRole('button', { name: /^(Prepare preview|Check again)$/ }).first();
        await start.click();
        await expect(runs.getByText('Inputs the next preview will use')).toBeVisible();
        const override = runs.getByLabel('Reason for previewing incomplete data');
        if (await override.isVisible()) {
          await override.fill('Synthetic preview while supporting documents are outstanding');
        }
        await runs.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
        await expect(runs.getByText('Inputs used by this run')).toBeVisible();
      };

      await createPreview();
      const firstUsed = runs.getByRole('table', { name: 'Inputs used by this run' });
      await expect(firstUsed.getByRole('row').filter({ hasText: 'Other sources' })).toContainText(
        '47750.00',
      );
      const firstRunText = await runs
        .getByText(/Preview run #\d+ (saved|was recorded as failed)\./)
        .innerText();

      // Edit a schedule; the change autosaves through the versioned API.
      await page.keyboard.press('Escape');
      const income = await fullSchedule(sheetCard(page, 'Income from other sources'));
      const row = income.getByRole('row').filter({ hasText: 'Synthetic Savings Bank' });
      await row.getByRole('button', { name: 'Edit' }).click();
      const form = income.getByRole('form', { name: 'Edit other source' });
      await form.getByLabel('Amount received').fill('13000.00');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await form.getByRole('button', { name: 'Close' }).click();

      runs = await openDrawer(page, 'Explain');
      await runs
        .getByRole('button', { name: /^(Prepare preview|Check again)$/ })
        .first()
        .click();
      await expect(runs.getByText('Inputs the next preview will use')).toBeVisible();
      const next = runs.getByRole('table', { name: 'Inputs the next preview will use' });
      await expect(next.getByRole('row').filter({ hasText: 'Other sources' })).toContainText(
        '48250.00',
      );
      // Any outstanding item links back to the schedule that resolves it.
      const resolve = runs.getByRole('link', { name: /^Resolve in / }).first();
      if (await resolve.isVisible()) {
        await expect(resolve).toHaveAttribute('href', /^#(sheet|drawer)-[a-z-]+$/);
      }
      await capture(page, '34-preview-inputs-summary.png');
      await runs.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
      await expect(runs.getByText('Inputs used by this run')).toBeVisible();
      const secondUsed = runs.getByRole('table', { name: 'Inputs used by this run' });
      await expect(secondUsed.getByRole('row').filter({ hasText: 'Other sources' })).toContainText(
        '48250.00',
      );
      await expect(runs.getByText('Earlier runs are preserved.')).toBeVisible();
      await expect(runs.getByText('It is not a tax result.')).toBeVisible();
      expect(firstRunText).toMatch(/Preview run #\d+/);

      // The earlier run is still listed, now marked superseded; it was not edited or deleted.
      const review = await openDrawer(page, 'Review & Sign');
      await expect(review.getByText(/superseded/).first()).toBeVisible();
      await capture(page, '34-preview-run-preserved.png');
    });

    test('a record-only exemption claim stops the preview with a blocker and never reduces salary', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const income = sheetCard(page, 'Income from salary and HRA');

      const row = income.getByRole('row').filter({ hasText: 'Synthetic E2E Employer' });
      await row.getByRole('button', { name: 'Edit' }).click();
      const form = income.getByRole('form', { name: 'Edit salary' });
      await expect(form.getByLabel('Exempt salary')).toHaveValue('0.00');
      await form.getByRole('button', { name: 'Add exemption claim' }).click();
      await form.getByLabel('Exemption as stated').fill('Synthetic exemption as stated');
      await form.getByLabel('Claimed amount').fill('120000.00');
      await expect(
        form.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await expect(form.getByText('RECORD_ONLY · NOT_COMPUTED')).toBeVisible();
      await capture(page, '35-salary-exemption-record-only.png');
      await form.getByRole('button', { name: 'Close' }).click();
      await expect(row).toContainText('120000.00 · RECORD_ONLY · NOT_COMPUTED');
      await expect(row).toContainText('1250000.00');
      await expect(income.getByText('An exemption claim is recorded.')).toBeVisible();

      const runs = await openDrawer(page, 'Explain');
      await runs
        .getByRole('button', { name: /^(Prepare preview|Check again)$/ })
        .first()
        .click();
      await expect(runs.getByText('Inputs the next preview will use')).toBeVisible();
      const override = runs.getByLabel('Reason for previewing incomplete data');
      if (await override.isVisible()) {
        await override.fill('Synthetic preview while supporting documents are outstanding');
      }
      await runs.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
      await expect(runs.getByText(/Preview run #\d+ was recorded as failed\./)).toBeVisible();
      await expect(
        runs.getByText('RECORD_ONLY / NOT_COMPUTED', { exact: false }).first(),
      ).toBeVisible();
      await expect(
        runs.getByRole('link', { name: 'Resolve in Salary and other sources' }).first(),
      ).toHaveAttribute('href', '#sheet-salary');
      await capture(page, '35-preview-blocked-exemption.png');

      // Remove the claim again so later scenarios see an unchanged salary item.
      await page.keyboard.press('Escape');
      await row.getByRole('button', { name: 'Edit' }).click();
      const again = income.getByRole('form', { name: 'Edit salary' });
      await again.getByRole('button', { name: 'Remove claim' }).click();
      await expect(
        again.getByRole('status').filter({ hasText: 'All changes saved at version' }),
      ).toBeVisible();
      await again.getByRole('button', { name: 'Close' }).click();
      await expect(row).not.toContainText('RECORD_ONLY');
    });

    test('a second employer stops the preview with a blocker instead of a warning', async ({
      page,
    }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const income = sheetCard(page, 'Income from salary and HRA');

      await income.getByRole('button', { name: 'Add salary' }).click();
      const form = income.getByRole('form', { name: 'Add salary' });
      await form.getByLabel('Employer').fill('Second E2E Employer');
      await form.getByLabel('Gross salary').fill('300000.00');
      await form.getByRole('button', { name: 'Add salary' }).click();
      await expect(income.getByText('Salary item added.')).toBeVisible();
      await expect(
        income.getByText('No approved rule defines how to aggregate salary'),
      ).toBeVisible();

      const runs = await openDrawer(page, 'Explain');
      await runs
        .getByRole('button', { name: /^(Prepare preview|Check again)$/ })
        .first()
        .click();
      await expect(runs.getByText('Inputs the next preview will use')).toBeVisible();
      const override = runs.getByLabel('Reason for previewing incomplete data');
      if (await override.isVisible()) {
        await override.fill('Synthetic preview while supporting documents are outstanding');
      }
      await runs.getByRole('button', { name: /^Create preview( with override)?$/ }).click();
      await expect(runs.getByText(/Preview run #\d+ was recorded as failed\./)).toBeVisible();
      await expect(
        runs.getByText('no approved rule defines how to aggregate salary across employers').first(),
      ).toBeVisible();
      await capture(page, '35-preview-blocked-employers.png');

      await page.keyboard.press('Escape');
      const second = income.getByRole('row').filter({ hasText: 'Second E2E Employer' });
      await second.getByRole('button', { name: 'Remove' }).click();
      await second.getByRole('button', { name: 'Confirm remove' }).click();
      await expect(income.getByText('Salary item removed.')).toBeVisible();
    });

    test('shows a read-only history of each schedule entry', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));

      // Salary: created, then an autosaved gross-salary change.
      const income = sheetCard(page, 'Income from salary and HRA');
      const salary = income.getByRole('row').filter({ hasText: 'Synthetic E2E Employer' });
      await salary.getByRole('button', { name: 'History' }).click();
      const salaryHistory = income.getByRole('table', {
        name: 'History of Synthetic E2E Employer',
      });
      await expect(salaryHistory.getByRole('row').filter({ hasText: 'Created' })).toBeVisible();
      const salaryChange = salaryHistory
        .getByRole('row')
        .filter({ hasText: 'Gross amount: 1200000.00 → 1250000.00' });
      await expect(salaryChange).toBeVisible();
      await expect(salaryChange).toContainText('Changed');
      await expect(salaryChange).toContainText('Dev Preparer');
      await expect(salaryChange).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
      await expect(income.getByText('nothing here can be edited or deleted')).toBeVisible();
      await capture(page, '36-salary-history.png');
      // The panel offers no edit controls of its own.
      await expect(
        income
          .getByRole('region', { name: 'History of Synthetic E2E Employer' })
          .getByRole('textbox'),
      ).toHaveCount(0);
      await income.getByRole('button', { name: 'Close history' }).click();
      await expect(salaryHistory).not.toBeVisible();

      // Other sources.
      const other = await fullSchedule(sheetCard(page, 'Income from other sources'));
      const fund = other.getByRole('row').filter({ hasText: 'Synthetic Equity Fund' });
      await fund.getByRole('button', { name: 'History' }).click();
      await expect(
        other
          .getByRole('table', { name: 'History of Synthetic Equity Fund' })
          .getByRole('row')
          .filter({ hasText: 'Gross amount: 5000.00 → 5250.00' }),
      ).toBeVisible();
      await other.getByRole('button', { name: 'Close history' }).click();

      // Deductions.
      const deductions = await fullSchedule(sheetCard(page, 'Chapter VI-A deductions'));
      await deductions
        .getByRole('row')
        .filter({ hasText: 'SEC_80D' })
        .getByRole('button', { name: 'History' })
        .click();
      await expect(
        deductions
          .getByRole('table', { name: 'History of 80D' })
          .getByRole('row')
          .filter({ hasText: 'Evidence status: NOT_REVIEWED → PARTIAL' }),
      ).toBeVisible();
      await capture(page, '36-deduction-history.png');
      await deductions.getByRole('button', { name: 'Close history' }).click();

      // Tax credits.
      const credits = await fullSchedule(sheetCard(page, 'Taxes paid, TDS and challans'));
      await credits
        .getByRole('row')
        .filter({ hasText: 'Advance tax' })
        .getByRole('button', { name: 'History' })
        .click();
      await expect(
        credits
          .getByRole('table', { name: /^History of Advance tax/ })
          .getByRole('row')
          .filter({ hasText: 'Amount claimed: 20000.00 → 22000.00' }),
      ).toBeVisible();
      await capture(page, '36-credit-history.png');
    });

    test('records a regime election as declared without confirming a fact', async ({ page }) => {
      await page.goto(canvasUrl(state.readiness.caseId));
      const elections = sheetCard(page, 'Regime and elections');
      await expect(elections.getByText('Case-declared regime (display only)')).toBeVisible();
      await expect(elections.getByRole('row').filter({ hasText: 'REGIME_PREFERENCE' })).toHaveCount(
        1,
      );

      await elections.getByRole('button', { name: 'Add election' }).click();
      const form = elections.getByRole('form', { name: 'Add election' });
      await form.getByLabel('Election').selectOption('REGIME_PREFERENCE');
      await form.getByLabel('Selected value').fill('NEW_REGIME');
      await form.getByLabel('Effective from').fill('2025-04-01');
      await form.getByLabel('Source reference').fill('Synthetic regime declaration');
      await form.getByRole('button', { name: 'Record election' }).click();
      await expect(form.getByRole('alert')).toContainText(
        'An election for REGIME_PREFERENCE already exists',
      );
      await form.getByRole('button', { name: 'Cancel' }).click();

      const existing = elections.getByRole('row').filter({ hasText: 'REGIME_PREFERENCE' });
      await existing.getByRole('button', { name: 'Edit' }).click();
      const edit = elections.getByRole('form', { name: 'Edit election' });
      await edit.getByLabel('Selected value').fill('NEW_REGIME');
      await edit.getByLabel('Effective from').fill('2025-04-01');
      await edit.getByLabel('Source reference').fill('Synthetic regime declaration');
      await capture(page, '30-elections-editor.png');
      await edit.getByRole('button', { name: 'Save changes' }).click();
      await expect(elections.getByText('Election updated.')).toBeVisible();

      const row = elections.getByRole('row').filter({ hasText: 'Synthetic regime declaration' });
      await expect(row).toContainText('NEW_REGIME');
      await expect(row).toContainText('2025-04-01');

      await page.reload();
      await expect(
        elections.getByRole('row').filter({ hasText: 'Synthetic regime declaration' }),
      ).toHaveCount(1);
      await expect(elections.getByRole('row').filter({ hasText: 'REGIME_PREFERENCE' })).toHaveCount(
        1,
      );
      const dock = await openAisDock(page);
      const facts = dock.getByRole('region', { name: 'Recorded facts' });
      await expect(facts).toContainText('0 proposed');
      await expect(facts).not.toContainText('Synthetic regime declaration');
    });

    test('shows an unavailable case instead of data from another firm', async ({ page }) => {
      await page.goto('/cases/00000000-0000-4000-8000-0000000000fe');
      await expect(page).toHaveURL(/\/canvas$/);
      await expect(page.getByRole('heading', { name: 'Case unavailable' })).toBeVisible();
      await expect(page.locator('main [role="alert"]')).toContainText('was not found');
      await expect(page.getByRole('main', { name: 'Return sheet' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Assessee and filing basis' })).toHaveCount(0);
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('separates preparer and reviewer assignment filters', async ({ page }) => {
      await page.goto('/');
      const cases = page.getByRole('region', { name: 'My assigned cases' });
      const seeded = cases
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name: 'DEV-0001' }) });
      await expect(seeded.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
      await expect(seeded.getByText('Reviewer', { exact: true })).toBeVisible();

      await page.getByLabel('Assignment role').selectOption('preparer');
      await expect(cases.getByText('No cases are assigned to you in this role.')).toBeVisible();
      await expect(cases.getByRole('link', { name: 'DEV-0001' })).toHaveCount(0);

      await page.getByLabel('Assignment role').selectOption('reviewer');
      await expect(cases.getByRole('link', { name: 'DEV-0001' })).toBeVisible();
    });
  });

  test.describe('auditor', () => {
    test.use({ storageState: storageState('dev-auditor') });

    test('reads the open registry without assigned cases', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Work dashboard' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'My assigned cases' })).toContainText(
        'No cases are assigned to you in this role.',
      );
      await expect(
        page.getByRole('region', { name: 'Open tax periods' }).getByText('FY2025-26 · AY 2026-27'),
      ).toBeVisible();
    });
  });
});

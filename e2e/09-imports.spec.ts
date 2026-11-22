import { test, expect, type Page } from '@playwright/test';
import { capture, state, storageState } from './helpers';

/**
 * Synthetic import files (invented names, TANs and amounts; not portal downloads).
 * They follow the TaxSuite import contracts documented in
 * docs/IMPORT_SOURCE_FORMATS_2026-11-23.md.
 */
const SOURCE = {
  origin: 'synthetic fixture',
  retrievedOn: '2026-07-01',
  assessmentYear: '2026-27',
};
const AIS = {
  contract: 'taxsuite.ais.v1',
  source: SOURCE,
  records: [
    {
      recordType: 'TDS',
      recordId: 'AIS-TDS-1',
      deductor: { name: 'Synthetic Employer Pvt Ltd', tan: 'SYNE12345A' },
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: '100000.00',
      transactionDate: '2026-03-31',
    },
    {
      recordType: 'SALARY',
      employer: { name: 'Synthetic Employer Pvt Ltd', tan: 'SYNE12345A' },
      reportedAmount: '1500000.00',
    },
    {
      recordType: 'SAVINGS_INTEREST',
      payer: { name: 'Synthetic Savings Bank' },
      reportedAmount: '12500.00',
    },
    {
      recordType: 'FD_INTEREST',
      payer: { name: 'Synthetic FD Bank', tan: 'SYNB12345B' },
      reportedAmount: '30000.00',
    },
  ],
};
const FORM26AS = [
  '#contract=taxsuite.form26as.v1',
  '#retrievedOn=2026-07-01',
  '#origin=synthetic fixture',
  'section,deductorName,deductorTan,amountPaid,taxDeducted,taxDeposited,transactionDate,bookingStatus',
  '192,Synthetic Employer Pvt Ltd,SYNE12345A,1500000.00,100000.00,100000.00,2026-03-31,F',
  '194A,Synthetic FD Bank,SYNB12345B,30000.00,3000.00,3000.00,2026-02-28,F',
  '',
].join('\n');
const PREFILL = {
  contract: 'taxsuite.prefill.v1',
  source: SOURCE,
  profile: {
    name: 'Synthetic Taxpayer',
    residentialStatus: 'RESIDENT',
    citizenship: 'Indian',
    identityCategory: 'INDIVIDUAL',
    assessmentYear: '2026-27',
  },
};

const caseUrl = () => `/cases/${state.imports.caseId}`;
const section = (page: Page) => page.getByRole('region', { name: 'Imports and reconciliation' });

async function importFile(
  page: Page,
  source: string,
  file: { name: string; mimeType: string; body: string },
): Promise<void> {
  const area = section(page);
  await area.getByLabel('Source').selectOption({ label: source });
  await area
    .getByLabel('File', { exact: true })
    .setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.body) });
  await area.getByRole('button', { name: 'Import file' }).click();
}

/** Opens the decision form for one comparison, tolerating a list refresh that lands mid-click. */
async function openDecision(page: Page, comparison: string) {
  const area = section(page);
  const row = area.getByRole('row').filter({ hasText: comparison });
  const form = area.getByRole('form', { name: `Decide: ${comparison}` });
  await expect(async () => {
    if (!(await form.isVisible())) await row.getByRole('button', { name: 'Decide' }).click();
    await expect(form).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 20000 });
  return form;
}

/** Submits the open form and waits until it has gone, so the next step sees the refreshed list. */
async function recordDecision(form: ReturnType<Page['getByRole']>) {
  await form.getByRole('button', { name: 'Record decision' }).click();
  await expect(form).toHaveCount(0);
}

async function confirmedFactCodes(page: Page): Promise<string[]> {
  const response = await page.request.get(
    `/api/v1/tax-cases/${state.imports.caseId}/facts?status=CONFIRMED`,
  );
  const body = (await response.json()) as { items: Array<{ factCode: string }> };
  return body.items.map((fact) => fact.factCode);
}

test.describe('imports and reconciliation', () => {
  test.describe('preparer', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('imports AIS, Form 26AS and prefill with their original file hash and format version', async ({
      page,
    }) => {
      await page.goto(caseUrl());
      const area = section(page);
      await expect(area.getByText('No imports yet.')).toBeVisible();
      await expect(area.getByText('A raw portal download is not read.')).toBeVisible();

      await importFile(page, 'Annual Information Statement (AIS)', {
        name: 'ais-synthetic.json',
        mimeType: 'application/json',
        body: JSON.stringify(AIS),
      });
      await expect(
        area.getByText('was stored with its SHA-256 and read as taxsuite.ais.v1'),
      ).toBeVisible();
      await importFile(page, 'Form 26AS tax credit statement', {
        name: 'form26as-synthetic.csv',
        mimeType: 'text/csv',
        body: FORM26AS,
      });
      await expect(area.getByText('read as taxsuite.form26as.v1')).toBeVisible();
      await importFile(page, 'Taxpayer prefill', {
        name: 'prefill-synthetic.json',
        mimeType: 'application/json',
        body: JSON.stringify(PREFILL),
      });
      await expect(area.getByText('read as taxsuite.prefill.v1')).toBeVisible();

      const table = area.getByRole('table', { name: 'Imported files' });
      await expect(table.getByRole('row')).toHaveCount(4);
      const aisRow = table.getByRole('row').filter({ hasText: 'ais-synthetic.json' });
      await expect(aisRow.locator('code')).toHaveText(/^[0-9a-f]{12}…$/);

      await aisRow.getByRole('button', { name: 'Import details' }).click();
      const details = area.locator('.import-details');
      await expect(details.getByText('ais.json 1.0.0')).toBeVisible();
      await expect(details.getByText('taxsuite.ais.v1')).toBeVisible();
      await expect(
        details.getByText('TaxSuite import contract; not an official portal layout'),
      ).toBeVisible();
      await expect(details.getByText('4 proposed records')).toBeVisible();
      await expect(details.getByText('2026-07-01 · synthetic fixture')).toBeVisible();
      await capture(page, '37-import-details.png');
    });

    test('refuses a file of the wrong type and reports a file it cannot read', async ({ page }) => {
      await page.goto(caseUrl());
      const area = section(page);
      await area.getByLabel('Source').selectOption({ label: 'Form 26AS tax credit statement' });
      await area.getByLabel('File', { exact: true }).setInputFiles({
        name: 'form26as.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
      });
      await area.getByRole('button', { name: 'Import file' }).click();
      await expect(area.getByText('must be a .csv file')).toBeVisible();

      await importFile(page, 'Annual Information Statement (AIS)', {
        name: 'ais-unknown-version.json',
        mimeType: 'application/json',
        body: JSON.stringify({ ...AIS, contract: 'taxsuite.ais.v2' }),
      });
      await expect(area.getByText('could not be read as taxsuite.ais.v1')).toBeVisible();
      await expect(area.getByText('No records were proposed.')).toBeVisible();
    });

    test('compares imports with the entered schedules and lists each difference', async ({
      page,
    }) => {
      await page.goto(caseUrl());
      const area = section(page);
      await area.getByRole('button', { name: 'Compare imports with entered data' }).click();
      await expect(area.getByRole('status').filter({ hasText: /comparisons?:/ })).toBeVisible();
      await area.getByLabel('Show open items only').uncheck();

      const row = (text: string) => area.getByRole('row').filter({ hasText: text });
      await expect(row('Salary: entered vs AIS')).toContainText('Matched');
      await expect(row('Savings account interest: entered vs AIS')).toContainText('Matched');
      const fd = row('Fixed deposit interest: entered vs AIS');
      await expect(fd).toContainText('Difference');
      await expect(fd).toContainText('31000.00');
      await expect(fd).toContainText('30000.00');
      await expect(fd).toContainText('1000.00');
      // The same salary TDS credit is in AIS and Form 26AS and is one comparison, not two.
      const salaryTds = row('TDS 192 Synthetic Employer Pvt Ltd');
      await expect(salaryTds).toHaveCount(1);
      await expect(salaryTds).toContainText('Matched');
      await expect(salaryTds).toContainText('2 imported records');
      await expect(row('TDS 194A')).toContainText('Not entered');
      await expect(row('TDS entered Unknown Payer 777.00')).toContainText('Not in imports');
      await expect(row('Residential status: prefill vs client and case')).toContainText(
        'Not entered',
      );
      await expect(row('Name: prefill vs client and case')).toContainText('Matched');
      await expect(
        area.getByText('Decisions review the imported records only.', { exact: false }),
      ).toBeVisible();
      await capture(page, '37-discrepancy-queue.png');
    });
  });

  test.describe('auditor', () => {
    test.use({ storageState: storageState('dev-auditor') });

    test('can read the queue but is refused when trying to decide', async ({ page }) => {
      await page.goto(caseUrl());
      const form = await openDecision(page, 'Fixed deposit interest: entered vs AIS');
      await form.getByLabel('Reason (recorded with the decision)').fill('Auditors cannot decide');
      await form.getByRole('button', { name: 'Record decision' }).click();
      await expect(
        form.getByText('You do not have permission to decide on reconciliation items.'),
      ).toBeVisible();
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('accepts, corrects, rejects and escalates, without changing any entered value', async ({
      page,
    }) => {
      await page.goto(caseUrl());
      const area = section(page);
      const fdDecision = 'Fixed deposit interest: entered vs AIS';

      // Validation comes before any request.
      let form = await openDecision(page, fdDecision);
      await form.getByRole('button', { name: 'Record decision' }).click();
      await expect(form.getByText('Give a reason of at least 5 characters.')).toBeVisible();
      await form.getByRole('button', { name: 'Cancel' }).click();

      // Accept: the imported record becomes a confirmed fact; the entered item stays as entered.
      form = await openDecision(page, fdDecision);
      await form.getByLabel('Accept').check();
      await expect(
        form.getByText('The entered schedule is not changed', { exact: false }),
      ).toBeVisible();
      await form
        .getByLabel('Reason (recorded with the decision)')
        .fill('FD interest certificate checked');
      await capture(page, '37-decision-form.png');
      await recordDecision(form);
      await expect(area.getByRole('row').filter({ hasText: fdDecision })).toHaveCount(0); // open items only

      // Correct: only a single-record item offers it.
      form = await openDecision(page, 'TDS 194A');
      await form.getByLabel('Correct').check();
      await form
        .getByLabel('Reason (recorded with the decision)')
        .fill('Certificate shows 3500.00');
      await form.getByRole('button', { name: 'Record decision' }).click();
      await expect(
        form.getByText('Enter the corrected amount as a number with up to two decimals.'),
      ).toBeVisible();
      await form.getByLabel('Corrected amount (taxDeducted)').fill('3500.00');
      await recordDecision(form);

      // Reject and escalate.
      form = await openDecision(page, 'TDS entered Unknown Payer 777.00');
      await expect(form.getByLabel('Correct')).toHaveCount(0);
      await form.getByLabel('Reject').check();
      await form
        .getByLabel('Reason (recorded with the decision)')
        .fill('Not on any statement; remove later');
      await form.getByRole('button', { name: 'Record decision' }).click();
      form = await openDecision(page, 'Residential status: prefill vs client and case');
      await form.getByLabel('Escalate').check();
      await form
        .getByLabel('Reason (recorded with the decision)')
        .fill('Ask for residency evidence');
      await form.getByRole('button', { name: 'Record decision' }).click();

      await area.getByLabel('Show open items only').uncheck();
      const outcome = (text: string) => area.getByRole('row').filter({ hasText: text });
      await expect(outcome(fdDecision)).toContainText('Accepted — FD interest certificate checked');
      await expect(outcome('TDS 194A')).toContainText('Corrected');
      await expect(outcome('TDS entered Unknown Payer 777.00')).toContainText('Rejected');
      await expect(outcome('Residential status: prefill vs client and case')).toContainText(
        'Escalated',
      );
      await capture(page, '37-decisions-recorded.png');

      // An escalated item can be decided later; a decided item offers no further action.
      await expect(outcome(fdDecision).getByRole('button', { name: 'Decide' })).toHaveCount(0);
      await expect(
        outcome('Residential status: prefill vs client and case').getByRole('button', {
          name: 'Decide',
        }),
      ).toHaveCount(1);

      // Confirmed facts exist only for what was accepted or corrected; nothing entered moved.
      const codes = await confirmedFactCodes(page);
      expect(codes.some((code) => code.startsWith('AIS.FD_INTEREST_ENTRY.'))).toBe(true);
      expect(codes.some((code) => code.startsWith('FORM26AS.TDS_ENTRY.'))).toBe(true);
      expect(codes.some((code) => code.startsWith('AIS.SALARY_ENTRY.'))).toBe(false);
      expect(codes).not.toContain('PREFILL.RESIDENTIAL_STATUS');
      const fdItem = await page.request.get(
        `/api/v1/tax-cases/${state.imports.caseId}/income-items/${state.imports.fixedDepositItemId}`,
      );
      expect(fdItem.headers()['etag']).toBe('"1"');
      expect((await fdItem.json()).grossAmount).toBe('31000.00');
    });
  });

  test.describe('preparer again', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('keeps the entered fixed deposit entry and shows the confirmed proposal beside it', async ({
      page,
    }) => {
      await page.goto(caseUrl());
      const income = page.getByRole('region', { name: 'Salary and other sources' });
      await expect(income.getByRole('row').filter({ hasText: 'Synthetic FD Bank' })).toContainText(
        '31000.00',
      );
      const area = section(page);
      await area.getByLabel('Show open items only').uncheck();
      await expect(
        area.getByRole('row').filter({ hasText: 'Fixed deposit interest: entered vs AIS' }),
      ).toContainText('Accepted');
    });
  });
});

import { test, expect, type Page } from '@playwright/test';
import { AIS, SOURCE } from './import-fixtures';
import { importFile, openDecision, recordDecision, section } from './import-helpers';
import { csrfToken, openAisDock, storageState } from './helpers';

const bank = { name: 'Synthetic Dup Bank Ltd', tan: 'SYNB12345A' };
const DUPLICATE_AIS = {
  ...AIS,
  source: SOURCE,
  records: [
    ...AIS.records,
    { recordType: 'FD_INTEREST', payer: bank, reportedAmount: '10000.00' },
    {
      recordType: 'TDS',
      deductor: bank,
      section: '194A',
      amountPaid: '10000.00',
      taxDeducted: '1000.00',
      transactionDate: '2026-03-31',
    },
  ],
};

async function newCase(
  page: Page,
  periodCode: string,
  clientId?: string,
): Promise<{ caseId: string; clientId: string }> {
  await page.goto('/');
  const headers = { 'x-csrf-token': await csrfToken(page), 'content-type': 'application/json' };
  let id = clientId;
  if (!id) {
    const client = await page.request.post('/api/v1/clients', {
      headers,
      data: { clientKind: 'INDIVIDUAL', displayName: `Recon Client ${Date.now()}` },
    });
    expect(client.status()).toBe(201);
    id = ((await client.json()) as { id: string }).id;
  }
  const taxCase = await page.request.post('/api/v1/tax-cases', {
    headers,
    data: { clientId: id, periodCode, purpose: 'ORIGINAL' },
  });
  expect(taxCase.status()).toBe(201);
  return { caseId: ((await taxCase.json()) as { id: string }).id, clientId: id };
}

test.describe('reconciliation matrix, AIS duplicate clusters and rule 37BA', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('shows the four-way matrix and merges a duplicate without touching the TDS credit', async ({
    page,
  }) => {
    const { caseId } = await newCase(page, 'FY2025-26');
    await page.goto(`/cases/${caseId}`);
    await openAisDock(page);
    const area = section(page);
    await importFile(page, 'Annual Information Statement (AIS)', {
      name: 'ais-duplicates.json',
      mimeType: 'application/json',
      body: JSON.stringify(DUPLICATE_AIS),
    });
    await expect(area.getByText('read as taxsuite.ais.v1')).toBeVisible();
    await area.getByRole('button', { name: 'Compare imports with entered data' }).click();
    await expect(area.getByRole('status').filter({ hasText: /comparisons?:/ })).toBeVisible();

    const matrix = area.getByTestId('recon-matrix');
    await expect(matrix).toBeVisible();
    const salary = matrix.locator('tr[data-category="SALARY"]');
    await expect(salary.locator('[data-source="AIS"]')).toContainText('1500000.00');
    await expect(salary.locator('[data-source="ENTERED"]')).toContainText('—');
    await expect(salary).toContainText('Only one source reports');
    await expect(matrix).toContainText('Tally ledger balances are not mapped');

    const subject = 'AIS duplicate: Synthetic Dup Bank Ltd 10000.00';
    const form = await openDecision(page, subject);
    await expect(form.getByLabel('Merge duplicate (count once)')).toBeChecked();
    await expect(form.getByLabel('Mark for AIS portal feedback')).toBeVisible();
    await form.getByLabel('Reason').fill('Same bank interest reported twice, count once');
    await recordDecision(form);
    await expect(area.getByRole('row').filter({ hasText: subject })).toHaveCount(0);

    // The entered schedules were not changed by the merge.
    const items = await page.request.get(`/api/v1/tax-cases/${caseId}/income-items`);
    expect(((await items.json()) as { items: unknown[] }).items).toHaveLength(0);
  });

  test('marks a duplicate for AIS portal feedback as a record only', async ({ page }) => {
    const { caseId } = await newCase(page, 'FY2025-26');
    await page.goto(`/cases/${caseId}`);
    await openAisDock(page);
    const area = section(page);
    await importFile(page, 'Annual Information Statement (AIS)', {
      name: 'ais-duplicates-2.json',
      mimeType: 'application/json',
      body: JSON.stringify(DUPLICATE_AIS),
    });
    await expect(area.getByText('read as taxsuite.ais.v1')).toBeVisible();
    await area.getByRole('button', { name: 'Compare imports with entered data' }).click();
    const subject = 'AIS duplicate: Synthetic Dup Bank Ltd 10000.00';
    const form = await openDecision(page, subject);
    await form.getByLabel('Mark for AIS portal feedback').check();
    await form.getByLabel('Reason').fill('Bank reported this interest twice');
    await recordDecision(form);
    await expect(area.getByRole('row').filter({ hasText: subject })).toContainText(
      'Marked for AIS portal feedback (not sent)',
    );
  });

  test('records TDS claimable next year and offers it in that year case', async ({ page }) => {
    const first = await newCase(page, 'FY2025-26');
    await page.goto(`/cases/${first.caseId}`);
    await openAisDock(page);
    const ledger = page.getByTestId('tds-cross-year');
    await ledger.getByLabel('Claimable period code (e.g. FY2026-27)').fill('TY2026-27');
    await ledger.getByLabel('Deductor TAN').fill('SYNB12345A');
    await ledger.getByLabel('Deductor name').fill('Synthetic Dup Bank Ltd');
    await ledger.getByLabel('Tax deducted').fill('2500.50');
    await ledger.getByLabel('Reason').fill('Income is offered in the next year');
    await ledger.getByRole('button', { name: 'Record entry' }).click();
    await expect(ledger.getByRole('table', { name: 'Deferred cross-year TDS' })).toContainText(
      '2500.50',
    );

    const second = await newCase(page, 'TY2026-27', first.clientId);
    await page.goto(`/cases/${second.caseId}`);
    await openAisDock(page);
    const incoming = page
      .getByTestId('tds-cross-year')
      .getByRole('table', { name: 'Incoming cross-year TDS' });
    await expect(incoming).toContainText('2500.50');
    // Listing created no credit; posting is an explicit click.
    const before = await page.request.get(`/api/v1/tax-cases/${second.caseId}/tax-credits`);
    expect(JSON.stringify(await before.json())).not.toContain('Rule 37BA');
    await incoming.getByRole('button', { name: 'Post as TDS credit' }).click();
    await expect(incoming).toContainText('CLAIMED');
    const after = await page.request.get(`/api/v1/tax-cases/${second.caseId}/tax-credits`);
    expect(JSON.stringify(await after.json())).toContain('Rule 37BA ledger');
  });
});

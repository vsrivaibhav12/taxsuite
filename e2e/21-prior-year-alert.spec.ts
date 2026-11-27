import { test, expect } from '@playwright/test';
import { csrfToken, openAisDock, storageState } from './helpers';

// Synthetic prior-year return: no real taxpayer data.
const PRIOR_RETURN = {
  ITR: {
    ITR1: {
      FormInfo: { FormCode: 'ITR1', AssessmentYear: '2025-26' },
      PartB_TI1: { ScheduleSalary: { Salary: '1500000' } },
      ScheduleOS: { OtherInc: { IntrstFrmSavingBank: '12500', IntrstFrmTermDeposit: '30000' } },
      UsrDeductUndChapVIA: { Section80C: '150000', Section80D: '25000', Section80TTA: '0' },
    },
  },
};

test.describe('prior-year missing-item alert', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('lists what last year reported and this case lacks, without changing any data', async ({
    page,
  }) => {
    await page.goto('/');
    const headers = { 'x-csrf-token': await csrfToken(page), 'content-type': 'application/json' };
    const client = await page.request.post('/api/v1/clients', {
      headers,
      data: { clientKind: 'INDIVIDUAL', displayName: `Roll Forward Client ${Date.now()}` },
    });
    expect(client.status()).toBe(201);
    const taxCase = await page.request.post('/api/v1/tax-cases', {
      headers,
      data: {
        clientId: ((await client.json()) as { id: string }).id,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
      },
    });
    expect(taxCase.status()).toBe(201);
    const caseId = ((await taxCase.json()) as { id: string }).id;
    // Salary is entered; interest and deductions are not.
    const salary = await page.request.post(`/api/v1/tax-cases/${caseId}/income-items`, {
      headers,
      data: {
        headCode: 'SALARY',
        sourceName: 'Synthetic Employer Pvt Ltd',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
      },
    });
    expect(salary.status()).toBe(201);

    await page.goto(`/cases/${caseId}`);
    await openAisDock(page);
    const panel = page.getByRole('region', { name: "Compare with last year's return" });
    await panel.getByLabel("Last year's ITR JSON").setInputFiles({
      name: 'prior-itr1.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(PRIOR_RETURN)),
    });

    const result = panel.getByRole('status', { name: 'Prior-year comparison' });
    await expect(result).toContainText('4 items');
    const list = result.getByRole('list', { name: 'Items to confirm' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(list).toContainText('Savings account interest');
    await expect(list).toContainText('Fixed deposit interest');
    await expect(list).toContainText('Chapter VI-A 80C');
    await expect(list).toContainText('Chapter VI-A 80D');
    await expect(list).toContainText('Confirm closed or missing document');
    await expect(list).not.toContainText('Salary');
    await expect(list).not.toContainText('80TTA');

    // Advisory only: nothing was created or changed by the comparison.
    const income = await page.request.get(`/api/v1/tax-cases/${caseId}/income-items`);
    expect(((await income.json()) as { items: unknown[] }).items).toHaveLength(1);
    const deductions = await page.request.get(`/api/v1/tax-cases/${caseId}/deductions`);
    expect(((await deductions.json()) as { items: unknown[] }).items).toHaveLength(0);

    // A file that is not JSON is reported, not guessed at.
    await panel.getByLabel("Last year's ITR JSON").setInputFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{not json'),
    });
    await expect(panel.getByRole('alert')).toContainText('not valid JSON');
  });
});

import { randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { csrfToken, storageState } from './helpers';

const RUN = randomBytes(3).toString('hex').toUpperCase();

/**
 * The business schedule on the canvas: a s.44AD entry and a s.44AE entry go in through the form,
 * reach the income items with the figures the engine reads, and show in the table.
 */
test.describe('business schedule on the canvas', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('records a s.44AD turnover entry and a s.44AE goods carriage entry', async ({ page }) => {
    await page.goto('/');
    const csrf = await csrfToken(page);
    const clientRes = await page.request.post('/api/v1/clients', {
      headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
      data: { clientKind: 'INDIVIDUAL', displayName: `Business Canvas ${RUN}` },
    });
    expect(clientRes.status()).toBe(201);
    const client = (await clientRes.json()) as { id: string };
    const caseRes = await page.request.post('/api/v1/tax-cases', {
      headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
      data: {
        clientId: client.id,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
        caseSetup: { schemaVersion: 1, incomeSourceCategories: ['BUSINESS_PROFESSION'] },
      },
    });
    expect(caseRes.status()).toBe(201);
    const caseId = ((await caseRes.json()) as { id: string }).id;

    await page.goto(`/cases/${caseId}/canvas`);
    const biz = page.locator('#sheet-business');
    await expect(biz).toBeVisible();

    await biz.getByRole('button', { name: 'Add business' }).click();
    await biz.locator('#biz-name').fill('General store');
    await biz.locator('#biz-nature').fill('09028');
    await biz.locator('#biz-digital').fill('2000000');
    await biz.locator('#biz-other').fill('500000');
    await biz.locator('#biz-fin-sundryCreditors').fill('150000');
    await biz.locator('#biz-fin-inventories').fill('250000');
    await biz.locator('#biz-fin-sundryDebtors').fill('80000');
    await biz.locator('#biz-fin-cashInHand').fill('20000');
    await biz.getByRole('button', { name: 'Add business' }).last().click();
    await expect(biz.getByRole('cell', { name: 'General store' })).toBeVisible();

    await biz.getByRole('button', { name: 'Add business' }).click();
    await biz.locator('#biz-scheme').selectOption('S44AE');
    await biz.locator('#biz-name').fill('Truck hire');
    await biz.locator('#biz-nature').fill('11008');
    await biz.getByRole('button', { name: 'Add goods carriage' }).click();
    await biz.locator('#biz-veh-0-reg').fill('KA01AA0001');
    await biz.locator('#biz-veh-0-kg').fill('16000');
    await biz.locator('#biz-veh-0-months').fill('12');
    await biz.getByRole('button', { name: 'Add business' }).last().click();
    await expect(biz.getByRole('cell', { name: 'Truck hire' })).toBeVisible();

    // The saved items carry exactly what the engine reads.
    const items = (await (
      await page.request.get(`/api/v1/tax-cases/${caseId}/income-items`)
    ).json()) as {
      items: Array<{ headCode: string; sourceName: string; details: Record<string, unknown> }>;
    };
    const store = items.items.find((item) => item.sourceName === 'General store');
    expect(store?.details).toMatchObject({
      scheme: 'S44AD',
      natureOfBusiness: '09028',
      receiptsDigital: '2000000',
      receiptsOther: '500000',
      financials: { cashInHand: '20000' },
    });
    const truck = items.items.find((item) => item.sourceName === 'Truck hire');
    expect(truck?.details).toMatchObject({
      scheme: 'S44AE',
      vehicles: [{ registrationNo: 'KA01AA0001', grossWeightKg: '16000', months: 12 }],
    });
  });
});

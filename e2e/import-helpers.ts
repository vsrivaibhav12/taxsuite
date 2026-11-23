import { expect, type Page } from '@playwright/test';

export const section = (page: Page) =>
  page.getByRole('region', { name: 'Imports and reconciliation' });

export async function importFile(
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
export async function openDecision(page: Page, comparison: string) {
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
export async function recordDecision(form: ReturnType<Page['getByRole']>) {
  await form.getByRole('button', { name: 'Record decision' }).click();
  await expect(form).toHaveCount(0);
}

export async function confirmedFactCodes(page: Page, caseId: string): Promise<string[]> {
  const response = await page.request.get(`/api/v1/tax-cases/${caseId}/facts?status=CONFIRMED`);
  const body = (await response.json()) as { items: Array<{ factCode: string }> };
  return body.items.map((fact) => fact.factCode);
}

import { test, expect, type Page } from '@playwright/test';
import { canvasUrl, capture, openDrawer, state, storageState } from './helpers';
import { AIS, FORM26AS, PREFILL } from './import-fixtures';
import {
  confirmedFactCodes,
  importFile,
  openDecision,
  recordDecision,
  section,
} from './import-helpers';

/**
 * The whole ITR-1 information pipeline on synthetic data, in order:
 * preview (before imports) -> import -> proposals -> reconciliation -> reviewer
 * decisions -> confirmed facts -> new immutable snapshot -> new engineering
 * preview -> earlier snapshot and run still readable and unchanged.
 * Imported values stay proposals until a reviewer decides.
 */
const caseId = () => state.pipeline.caseId;
const caseUrl = () => canvasUrl(caseId());
// The imports section lives in the AIS / Docs dock; the deep link opens it.
const importsUrl = () => `${caseUrl()}?drawer=ais`;

interface SnapshotSummary {
  id: string;
  snapshotVersion: number;
  sha256: string;
}

async function snapshots(page: Page): Promise<SnapshotSummary[]> {
  const response = await page.request.get(`/api/v1/tax-cases/${caseId()}/input-snapshots`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: SnapshotSummary[] }).items;
}

async function snapshotPayload(page: Page, id: string): Promise<{ sha256: string; text: string }> {
  const response = await page.request.get(`/api/v1/tax-cases/${caseId()}/input-snapshots/${id}`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { sha256: string; payload: unknown };
  return { sha256: body.sha256, text: JSON.stringify(body.payload) };
}

async function createPreview(page: Page): Promise<string> {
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
  await expect(runs.getByText('Inputs used by this run')).toBeVisible();
  await expect(runs.getByText('It is not a tax result.')).toBeVisible();
  const code = runs.locator('code[title]').first();
  const sha = await code.getAttribute('title');
  expect(sha).toMatch(/^[0-9a-f]{64}$/);
  return sha as string;
}

const earlier: { snapshotId: string; sha256: string; text: string } = {
  snapshotId: '',
  sha256: '',
  text: '',
};

test.describe('import-to-preview pipeline', () => {
  test.describe('preparer: first preview and imports', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('freezes a first snapshot and preview before anything is imported', async ({ page }) => {
      await page.goto(caseUrl());
      const sha = await createPreview(page);
      const list = await snapshots(page);
      expect(list).toHaveLength(1);
      expect(list[0]?.sha256).toBe(sha);
      earlier.snapshotId = (list[0] as SnapshotSummary).id;
      const payload = await snapshotPayload(page, earlier.snapshotId);
      earlier.sha256 = payload.sha256;
      earlier.text = payload.text;
      expect(payload.text).not.toContain('AIS.');
      expect(payload.text).not.toContain('FORM26AS.');
    });

    test('imports three files and leaves every imported record a proposal', async ({ page }) => {
      await page.goto(importsUrl());
      const area = section(page);
      await importFile(page, 'Annual Information Statement (AIS)', {
        name: 'ais-pipeline.json',
        mimeType: 'application/json',
        body: JSON.stringify(AIS),
      });
      await expect(area.getByText('read as taxsuite.ais.v1')).toBeVisible();
      await importFile(page, 'Form 26AS tax credit statement', {
        name: 'form26as-pipeline.csv',
        mimeType: 'text/csv',
        body: FORM26AS,
      });
      await expect(area.getByText('read as taxsuite.form26as.v1')).toBeVisible();
      await importFile(page, 'Taxpayer prefill', {
        name: 'prefill-pipeline.json',
        mimeType: 'application/json',
        body: JSON.stringify(PREFILL),
      });
      await expect(area.getByText('read as taxsuite.prefill.v1')).toBeVisible();

      const confirmed = await confirmedFactCodes(page, caseId());
      expect(confirmed.some((code) => /^(AIS|FORM26AS|PREFILL)\./.test(code))).toBe(false);
    });

    test('shows matched, different and unmatched records after reconciliation', async ({
      page,
    }) => {
      await page.goto(importsUrl());
      const area = section(page);
      await area.getByRole('button', { name: 'Compare imports with entered data' }).click();
      await expect(area.getByRole('status').filter({ hasText: /comparisons?:/ })).toBeVisible();
      await area.getByLabel('Show open items only').uncheck();
      const row = (text: string) => area.getByRole('row').filter({ hasText: text });
      await expect(row('Salary: entered vs AIS')).toContainText('Matched');
      await expect(row('Fixed deposit interest: entered vs AIS')).toContainText('Difference');
      await expect(row('TDS 194A')).toContainText('Not entered');
      await expect(row('TDS entered Unknown Payer 777.00')).toContainText('Not in imports');
      await expect(row('Residential status: prefill vs client and case')).toContainText(
        'Not entered',
      );
      await capture(page, '38-pipeline-discrepancies.png');
    });
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('accepts, corrects, rejects and escalates; only decided records become facts', async ({
      page,
    }) => {
      await page.goto(importsUrl());
      const area = section(page);

      let form = await openDecision(page, 'Fixed deposit interest: entered vs AIS');
      await form.getByLabel('Accept', { exact: true }).check();
      await form.getByLabel('Reason (recorded with the decision)').fill('FD certificate checked');
      await recordDecision(form);

      form = await openDecision(page, 'TDS 194A');
      await form.getByLabel('Correct').check();
      await form
        .getByLabel('Reason (recorded with the decision)')
        .fill('Certificate shows 3500.00');
      await form.getByLabel('Corrected amount (taxDeducted)').fill('3500.00');
      await recordDecision(form);

      form = await openDecision(page, 'TDS entered Unknown Payer 777.00');
      await form.getByLabel('Reject').check();
      await form.getByLabel('Reason (recorded with the decision)').fill('Not on any statement');
      await recordDecision(form);

      form = await openDecision(page, 'Residential status: prefill vs client and case');
      await form.getByLabel('Escalate').check();
      await form.getByLabel('Reason (recorded with the decision)').fill('Ask for residency proof');
      await recordDecision(form);

      await area.getByLabel('Show open items only').uncheck();
      const outcome = (text: string) => area.getByRole('row').filter({ hasText: text });
      await expect(outcome('Fixed deposit interest: entered vs AIS')).toContainText('Accepted');
      await expect(outcome('TDS 194A')).toContainText('Corrected');
      await expect(outcome('TDS entered Unknown Payer 777.00')).toContainText('Rejected');
      await expect(outcome('Residential status: prefill vs client and case')).toContainText(
        'Escalated',
      );

      const codes = await confirmedFactCodes(page, caseId());
      expect(codes.some((code) => code.startsWith('AIS.FD_INTEREST_ENTRY.'))).toBe(true);
      expect(codes.some((code) => code.startsWith('FORM26AS.TDS_ENTRY.'))).toBe(true);
      expect(codes).not.toContain('PREFILL.RESIDENTIAL_STATUS');
      expect(codes.some((code) => code.startsWith('AIS.SALARY_ENTRY.'))).toBe(false);

      const fd = await page.request.get(
        `/api/v1/tax-cases/${caseId()}/income-items/${state.pipeline.fixedDepositItemId}`,
      );
      expect(fd.headers()['etag']).toBe('"1"');
      expect((await fd.json()).grossAmount).toBe('31000.00');
    });
  });

  test.describe('preparer: second preview', () => {
    test.use({ storageState: storageState('dev-preparer') });

    test('creates a new snapshot and preview while the earlier ones stay readable and unchanged', async ({
      page,
    }) => {
      await page.goto(caseUrl());
      const sha = await createPreview(page);

      const list = await snapshots(page);
      expect(list).toHaveLength(2);
      const fresh = list.find((entry) => entry.sha256 === sha) as SnapshotSummary;
      expect(fresh.id).not.toBe(earlier.snapshotId);
      expect(fresh.snapshotVersion).toBeGreaterThan(
        (list.find((entry) => entry.id === earlier.snapshotId) as SnapshotSummary).snapshotVersion,
      );

      // The new snapshot carries the confirmed import facts; nothing else from the imports.
      const next = await snapshotPayload(page, fresh.id);
      expect(next.text).toContain('AIS.FD_INTEREST_ENTRY.');
      expect(next.text).toContain('FORM26AS.TDS_ENTRY.');
      expect(next.text).not.toContain('PREFILL.RESIDENTIAL_STATUS');

      // The first snapshot is byte-for-byte what it was.
      const old = await snapshotPayload(page, earlier.snapshotId);
      expect(old.sha256).toBe(earlier.sha256);
      expect(old.text).toBe(earlier.text);

      // Both runs are listed; the earlier one is superseded, still openable and still not a tax result.
      const review = await openDrawer(page, 'Review & Sign');
      const runList = review.getByRole('listitem');
      await expect(runList.filter({ hasText: 'Run #1' })).toContainText('superseded');
      await expect(runList.filter({ hasText: 'Run #2' })).toBeVisible();
      await capture(page, '38-pipeline-runs.png');
      await runList
        .filter({ hasText: 'Run #1' })
        .getByRole('link', { name: 'Open and decide' })
        .click();
      await expect(page.locator('.badge')).toHaveText('NOT A TAX RESULT');
    });
  });
});

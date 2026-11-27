import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

export interface E2EState {
  generatedAt: string;
  webUrl: string;
  databaseName: string;
  storageStateDir: string;
  document: {
    caseId: string;
    documentId: string;
    filename: string;
    facts: Record<string, string>;
  };
  computation: {
    caseId: string;
    snapshotId: string;
    supersededRunId: string;
    activeRunId: string;
  };
  selfApproval: { caseId: string; runId: string };
  imports: { caseId: string; fixedDepositItemId: string };
  pipeline: { caseId: string; fixedDepositItemId: string };
  fixtures: { form16Path: string };
  readiness: {
    caseId: string;
    runId: string;
    rejectionId: string;
    reconciliationId: string;
  };
}

const STATE_FILE =
  process.env.E2E_STATE_FILE ?? path.join(process.cwd(), '.dev', 'e2e', 'state.json');

export const state: E2EState = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as E2EState;

/**
 * Curated screenshots only overwrite the tracked docs/evidence/p4 set when
 * EVIDENCE_REFRESH=1, so a normal `pnpm verify` leaves the repository clean.
 * Otherwise they land in the ignored test-results/ directory.
 */
export const evidenceDir =
  process.env.E2E_EVIDENCE_DIR ??
  (process.env.EVIDENCE_REFRESH === '1'
    ? path.join(process.cwd(), 'docs', 'evidence', 'p4')
    : path.join(process.cwd(), 'test-results', 'evidence-preview'));

export function storageState(role: string): string {
  return path.join(state.storageStateDir, `${role}.json`);
}

/** Drives the real authorization-code flow through the development IdP picker. */
export async function signInThroughIdp(page: Page, accountName: string): Promise<void> {
  await page.goto('/sign-in?returnTo=/');
  await page.getByRole('link', { name: 'Sign in with the firm identity provider' }).click();
  await expect(page).toHaveURL(/\/authorize\?/);
  // Anchor the accessible name to the role suffix so "Dev Reviewer" does not
  // also match "Dev Reviewer (no MFA)".
  await page
    .getByRole('button', {
      name: new RegExp(`^Sign in as ${escapeRegExp(accountName)} [A-Z_]+$`),
    })
    .click();
  await page.waitForURL(`${state.webUrl}/`);
}

/**
 * Alert inside the page body. Next.js App Router injects its own
 * `#__next-route-announcer__` element with role="alert", which is not a page error.
 */
export function pageAlert(page: Page, text: string | RegExp): Locator {
  return page.locator('main [role="alert"]').filter({ hasText: text });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sessionBar(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Session' });
}

export function factRow(page: Page, factCode: string): Locator {
  return page.locator('.fact-row').filter({ hasText: factCode });
}

export function computationUrl(runId: string, caseId: string = state.computation.caseId): string {
  return `/cases/${caseId}/calculations/${runId}`;
}

/** CSRF token for API writes issued from the browser's own session. */
export async function csrfToken(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === 'taxsuite_csrf')?.value ?? '';
}

/** Screenshot into the curated evidence directory (see evidenceDir for when it is tracked). */
export async function capture(
  page: Page,
  name: string,
  options: { fullPage?: boolean } = {},
): Promise<void> {
  await page.screenshot({
    path: path.join(evidenceDir, name),
    fullPage: options.fullPage ?? true,
  });
}

/** The canvas is the only case workspace; `/cases/<id>` just redirects here. */
export function canvasUrl(caseId: string): string {
  return `/cases/${caseId}/canvas`;
}

/** A canvas sheet card by its heading, for example "Income from salary and HRA". */
export function sheetCard(page: Page, name: string | RegExp): Locator {
  return page.getByRole('region', { name });
}

/** The "Full schedule" details block inside a sheet card, opened. */
export async function fullSchedule(card: Locator): Promise<Locator> {
  const details = card.locator('details.canvas-details');
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
  return details;
}

type WideDrawer = 'Queue' | 'Notices' | 'Portal JSON' | 'Review & Sign' | 'Explain' | 'Ops';

/** Opens a wide drawer from the top bar and returns its dialog. */
export async function openDrawer(page: Page, name: WideDrawer): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name });
  if (!(await dialog.isVisible())) {
    await page
      .getByRole('navigation', { name: 'Drawers' })
      .getByRole('button', { name, exact: true })
      .click();
  }
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the AIS / Docs dock (it sits beside the sheet) and returns it. */
export async function openAisDock(page: Page): Promise<Locator> {
  const dock = page.getByRole('complementary', { name: 'AIS / Docs' });
  if (!(await dock.isVisible())) {
    await page
      .getByRole('navigation', { name: 'Drawers' })
      .getByRole('button', { name: /^AIS \/ Docs/ })
      .click();
  }
  await expect(dock).toBeVisible();
  return dock;
}

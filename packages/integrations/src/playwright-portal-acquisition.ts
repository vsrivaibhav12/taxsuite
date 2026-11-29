import { readFile } from 'node:fs/promises';
import type {
  PortalAcquisition,
  PortalAcquisitionHooks,
  PortalDownload,
  PortalFetchArtifactRecord,
  PortalFetchRunRecord,
} from '@taxsuite/application';
import type { Browser, BrowserContext, Download, Frame, Locator, Page } from 'playwright';
import { PortalArtifactError, safePortalFilename } from './portal-artifacts';

const LOGIN_URL = 'https://eportal.incometax.gov.in/iec/foservices/#/login';
const USER_ACTION_TIMEOUT_MS = 30 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const PORTAL_HOSTS = new Set([
  'eportal.incometax.gov.in',
  'www.incometax.gov.in',
  'ais.insight.gov.in',
  'www.tdscpc.gov.in',
  'tdscpc.gov.in',
]);

function errorCode(error: unknown): string {
  return error instanceof PortalArtifactError ? error.code : 'PORTAL_CHANGED';
}

export class PlaywrightPortalAcquisition implements PortalAcquisition {
  private readonly controllers = new Map<string, AbortController>();

  async execute(run: PortalFetchRunRecord, hooks: PortalAcquisitionHooks): Promise<void> {
    if (this.controllers.has(run.id)) throw new Error('This portal fetch run is already active');
    const controller = new AbortController();
    this.controllers.set(run.id, controller);
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    try {
      browser = await this.launchBrowser();
      context = await browser.newContext({
        acceptDownloads: true,
        locale: 'en-IN',
        timezoneId: 'Asia/Kolkata',
        viewport: { width: 1600, height: 900 },
      });
      await context.route('**/*', async (route) => {
        const request = route.request();
        if (request.resourceType() !== 'document') {
          await route.continue();
          return;
        }
        const hostname = new URL(request.url()).hostname;
        if (PORTAL_HOSTS.has(hostname)) await route.continue();
        else await route.abort('blockedbyclient');
      });
      const page = await context.newPage();
      await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      for (const artifact of run.artifacts) {
        if (artifact.fetchStatus === 'PENDING') {
          await hooks.onState(artifact.id, {
            fetchStatus: 'AUTH_REQUIRED',
            userActionCode: 'LOGIN_OR_OTP_REQUIRED',
          });
        }
      }
      await this.waitForDashboard(page, controller.signal);
      for (const artifact of run.artifacts) {
        this.throwIfAborted(controller.signal);
        if (!['PENDING', 'AUTH_REQUIRED', 'GENERATING'].includes(artifact.fetchStatus)) continue;
        if (artifact.fetchStatus === 'GENERATING') {
          await this.resumeArtifact(page, run, artifact, hooks);
        } else {
          await this.executeArtifact(page, run, artifact, hooks, controller.signal);
        }
      }
    } finally {
      this.controllers.delete(run.id);
      if (context) await context.close().catch(() => undefined);
      else if (browser) await browser.close().catch(() => undefined);
    }
  }

  async cancel(runId: string): Promise<void> {
    this.controllers.get(runId)?.abort();
  }

  private async launchBrowser(): Promise<Browser> {
    // Loaded on demand so API start-up and tests do not pay for Playwright unless a portal run starts.
    const { chromium } = await import('playwright');
    try {
      return await chromium.launch({ headless: false, channel: 'chrome' });
    } catch {
      return chromium.launch({ headless: false });
    }
  }

  private throwIfAborted(signal: AbortSignal): void {
    if (signal.aborted) throw new PortalArtifactError('CANCELLED', 'The fetch run was cancelled');
  }

  private async waitForDashboard(page: Page, signal: AbortSignal): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < USER_ACTION_TIMEOUT_MS) {
      this.throwIfAborted(signal);
      if (page.url().toLowerCase().includes('dashboard')) {
        const dashboardReady = await page
          .locator("a#AIS, //*[normalize-space(.)='e-File']")
          .first()
          .isVisible()
          .catch(() => false);
        if (dashboardReady) return;
      }
      await page.waitForTimeout(1000);
    }
    throw new PortalArtifactError(
      'AUTH_REQUIRED',
      'Complete login and OTP in the visible browser, then retry',
    );
  }

  private async executeArtifact(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      if (!page.url().includes('incometax.gov.in')) {
        await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 90_000 });
        await this.waitForDashboard(page, signal);
      }
      await hooks.onState(artifact.id, {
        fetchStatus: 'PORTAL_REQUESTED',
        attemptCount: artifact.attemptCount + 1,
        errorCode: null,
        userActionCode: null,
      });
      if (artifact.kind === 'PREFILL_JSON') {
        await this.downloadPrefill(page, run, artifact, hooks);
      } else if (artifact.kind === 'FORM_26AS_TXT' || artifact.kind === 'FORM_26AS_PDF') {
        await this.download26as(page, run, artifact, hooks);
      } else {
        await this.downloadAisArtifact(page, run, artifact, hooks);
      }
      this.throwIfAborted(signal);
    } catch (error) {
      const code = errorCode(error);
      const cancelled =
        code === 'CANCELLED' || (error instanceof Error && error.message === 'CANCELLED');
      await hooks.onState(artifact.id, {
        fetchStatus: cancelled
          ? 'CANCELLED'
          : code === 'AUTH_REQUIRED'
            ? 'NEEDS_USER_ACTION'
            : code === 'GENERATING'
              ? 'GENERATING'
              : 'FAILED',
        errorCode: cancelled ? 'CANCELLED' : code,
        userActionCode: code === 'AUTH_REQUIRED' ? 'LOGIN_OR_OTP_REQUIRED' : null,
      });
    }
  }

  private async resumeArtifact(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
  ): Promise<void> {
    if (artifact.kind !== 'AIS_PDF') {
      await hooks.onState(artifact.id, { fetchStatus: 'PENDING' });
      return;
    }
    try {
      const portal = await this.openAisPortal(page);
      await this.selectAisFinancialYear(portal, run.financialYear);
      await portal.locator("nav.ctm-navbar li.item a:has-text('Activity History')").first().click();
      const row = artifact.portalReferenceId
        ? portal
            .locator(
              `tr.example-element-row:has(td.mat-column-referenceId:has-text('${artifact.portalReferenceId}'))`,
            )
            .first()
        : portal
            .locator(
              `tr.example-element-row:has(td.mat-column-activityType:has-text('AIS')):has(td.mat-column-description:has-text('AIS - F.Y. ${run.financialYear}'))`,
            )
            .first();
      if ((await row.count()) === 0) {
        await hooks.onState(artifact.id, {
          fetchStatus: 'NO_DATA',
          errorCode: 'AIS_REQUEST_NOT_FOUND',
        });
        return;
      }
      const link = row.locator("td.mat-column-download a[title='Download file']").first();
      if (!(await link.isVisible().catch(() => false))) {
        await hooks.onState(artifact.id, { fetchStatus: 'GENERATING' });
        return;
      }
      await this.captureDownload(portal, run, artifact, hooks, link);
    } catch (error) {
      await hooks.onState(artifact.id, {
        fetchStatus: 'FAILED',
        errorCode: errorCode(error),
      });
    }
  }

  private async openIncomeTaxReturns(page: Page): Promise<void> {
    const hamburger = page.locator('#hamburgerOpen').first();
    if (await hamburger.isVisible().catch(() => false)) await hamburger.click();
    const efile = page.locator("//*[normalize-space(.)='e-File']").first();
    await efile.waitFor({ state: 'visible', timeout: 60_000 });
    await efile.click();
    const returns = page.locator("//*[text()='Income Tax Returns']").first();
    await returns.waitFor({ state: 'visible', timeout: 60_000 });
    await returns.hover();
  }

  private async downloadPrefill(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
  ): Promise<void> {
    await this.openIncomeTaxReturns(page);
    const link = page.locator("//*[normalize-space(.)='Download Pre-filled JSON']").first();
    await link.waitFor({ state: 'visible', timeout: 60_000 });
    await link.click();
    const yearSelect = page.locator('select').first();
    await yearSelect.waitFor({ state: 'visible', timeout: 60_000 });
    await yearSelect.selectOption({ label: run.assessmentYear });
    const download = page.getByRole('button', { name: /^Download$/i }).first();
    await this.captureDownload(page, run, artifact, hooks, download);
  }

  private async openAisPortal(page: Page): Promise<Page> {
    const hamburger = page.locator('#hamburgerOpen').first();
    if (await hamburger.isVisible().catch(() => false)) await hamburger.click();
    const newPage = page
      .context()
      .waitForEvent('page', { timeout: 15_000 })
      .catch(() => null);
    await page.locator('a#AIS').first().click();
    const proceed = page.getByRole('button', { name: /^(Proceed|Yes)$/i }).first();
    if (await proceed.isVisible({ timeout: 2000 }).catch(() => false)) await proceed.click();
    const opened = await newPage;
    const portal = opened ?? page;
    await portal.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => undefined);
    await portal.waitForTimeout(2000);
    return portal;
  }

  private async selectAisFinancialYear(portal: Page, financialYear: string): Promise<void> {
    const aisTab = portal.locator('nav.sub-navbar a').nth(1);
    if (await aisTab.isVisible().catch(() => false)) await aisTab.click();
    const toggle = portal.locator('.fy-dropdown button#dropdownMenuButton').first();
    await toggle.waitFor({ state: 'visible', timeout: 60_000 });
    if (!(await toggle.innerText()).includes(financialYear)) {
      await toggle.click();
      await portal
        .locator(`.fy-dropdown button.dropdown-item:has-text('F.Y. ${financialYear}')`)
        .first()
        .click();
    }
  }

  private async openAisDownloadModal(portal: Page, label: 'AIS' | 'TIS'): Promise<void> {
    const title = `Download ${label} related documents`;
    await portal.locator(`img[title='${title}']`).first().click();
    await portal
      .locator('mat-dialog-container')
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 });
  }

  private async downloadAisArtifact(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
  ): Promise<void> {
    const portal = await this.openAisPortal(page);
    await this.selectAisFinancialYear(portal, run.financialYear);
    if (artifact.kind === 'TIS_PDF') {
      await this.openAisDownloadModal(portal, 'TIS');
      const row = portal
        .locator(
          "div.d-flex:has(p.dialog-sub-head:has-text('Taxpayer Information Summary (TIS) - PDF'))",
        )
        .first();
      await this.captureDownload(
        portal,
        run,
        artifact,
        hooks,
        row.locator('button.dialog-outline-btn').first(),
      );
      return;
    }
    await this.openAisDownloadModal(portal, 'AIS');
    if (artifact.kind === 'AIS_JSON') {
      const row = portal
        .locator(
          "div.d-flex:has(p.dialog-sub-head:has-text('Annual Information Statement (AIS) - JSON'))",
        )
        .first();
      await this.captureDownload(
        portal,
        run,
        artifact,
        hooks,
        row.locator('button.dialog-outline-btn').first(),
        true,
      );
      return;
    }
    const modal = portal.locator('mat-dialog-container').first();
    const row = modal
      .locator('div, li, tr')
      .filter({ hasText: 'Annual Information Statement (AIS) - PDF' })
      .first();
    const button = row.locator('button').first();
    const downloadTask = portal.waitForEvent('download', { timeout: 120_000 }).catch(() => null);
    await button.click();
    for (let index = 0; index < 60; index += 1) {
      await portal.waitForTimeout(500);
      const text = await modal.innerText().catch(() => '');
      if (/don't have any|do not have any/i.test(text)) {
        await hooks.onState(artifact.id, { fetchStatus: 'NO_DATA' });
        return;
      }
      if (/too large|unable to generate as pdf/i.test(text)) {
        await hooks.onState(artifact.id, { fetchStatus: 'FAILED', errorCode: 'AIS_PDF_TOO_LARGE' });
        return;
      }
      const reference = /Reference\s*(?:ID|No\.?)[:\s]*([A-Z0-9-]+)/i.exec(text)?.[1];
      if (reference || /activity history|submitted successfully|file is large/i.test(text)) {
        await hooks.onState(artifact.id, {
          fetchStatus: 'GENERATING',
          portalReferenceId: reference ?? null,
        });
        return;
      }
      const download = await Promise.race([
        downloadTask,
        portal.waitForTimeout(1).then(() => undefined),
      ]);
      if (download) {
        await this.saveDownload(download, run, artifact, hooks);
        return;
      }
    }
    throw new PortalArtifactError(
      'GENERATING',
      'AIS generation has not completed; check Activity History later',
    );
  }

  private async findFrame(page: Page, selector: string): Promise<Frame> {
    for (const frame of page.frames()) {
      const found = await frame
        .locator(selector)
        .first()
        .isVisible()
        .catch(() => false);
      if (found) return frame;
    }
    await page.waitForTimeout(2000);
    for (const frame of page.frames()) {
      const found = await frame
        .locator(selector)
        .first()
        .isVisible()
        .catch(() => false);
      if (found) return frame;
    }
    throw new PortalArtifactError('PORTAL_CHANGED', `TRACES control was not found: ${selector}`);
  }

  private async openTraces(page: Page): Promise<Page> {
    await this.openIncomeTaxReturns(page);
    const newPage = page
      .context()
      .waitForEvent('page', { timeout: 20_000 })
      .catch(() => null);
    await page.locator("//*[contains(text(),'View Form 26AS')]").first().click();
    const confirm = page.getByRole('button', { name: /confirm|proceed/i }).first();
    if (await confirm.isVisible({ timeout: 2000 }).catch(() => false)) await confirm.click();
    const opened = await newPage;
    const traces = opened ?? page;
    await traces.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => undefined);
    return traces;
  }

  private async download26as(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
  ): Promise<void> {
    const traces = await this.openTraces(page);
    const ayFrame = await this.findFrame(traces, 'select#AssessmentYearDropDown');
    await ayFrame
      .locator('select#AssessmentYearDropDown')
      .selectOption({ label: run.assessmentYear });
    const formatFrame = await this.findFrame(traces, 'select#viewType');
    await formatFrame.locator('select#viewType').selectOption({ label: 'HTML' });
    const submitFrame = await this.findFrame(traces, 'input#btnSubmit');
    await submitFrame.locator('input#btnSubmit').click();
    await traces.waitForTimeout(4000);
    for (const frame of traces.frames()) {
      const message = await frame
        .locator('div#message')
        .first()
        .innerText()
        .catch(() => '');
      if (message.trim()) throw new PortalArtifactError('TOO_LARGE', message.slice(0, 160));
    }
    if (artifact.kind === 'FORM_26AS_PDF') {
      const pdfFrame = await this.findFrame(traces, 'input#pdfBtn');
      await this.captureDownload(
        traces,
        run,
        artifact,
        hooks,
        pdfFrame.locator('input#pdfBtn').first(),
      );
      return;
    }
    await formatFrame.locator('select#viewType').selectOption({ label: 'Text' });
    const textButtonFrame = await this.findFrame(traces, 'input#btnSubmit');
    await this.captureDownload(
      traces,
      run,
      artifact,
      hooks,
      textButtonFrame.locator('input#btnSubmit').first(),
    );
  }

  private async captureDownload(
    page: Page,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
    trigger: Locator,
    captchaPossible = false,
  ): Promise<void> {
    await hooks.onState(artifact.id, {
      fetchStatus: 'NEEDS_USER_ACTION',
      userActionCode: captchaPossible
        ? 'CAPTCHA_OR_DOWNLOAD_CONFIRMATION_REQUIRED'
        : 'DOWNLOAD_CONFIRMATION_REQUIRED',
    });
    const downloadTask = page.waitForEvent('download', { timeout: DOWNLOAD_TIMEOUT_MS });
    await trigger.click();
    try {
      const download = await downloadTask;
      await this.saveDownload(download, run, artifact, hooks);
    } catch (error) {
      throw new PortalArtifactError(
        captchaPossible ? 'CAPTCHA_REQUIRED' : 'DOWNLOAD_FAILED',
        captchaPossible
          ? 'Complete the AIS CAPTCHA in the visible browser, then retry the artifact'
          : 'The portal did not produce the requested download',
        { cause: error },
      );
    }
  }

  private async saveDownload(
    download: Download,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    hooks: PortalAcquisitionHooks,
  ): Promise<void> {
    await hooks.onState(artifact.id, { fetchStatus: 'DOWNLOADING' });
    const path = await download.path();
    if (!path)
      throw new PortalArtifactError(
        'DOWNLOAD_FAILED',
        'The browser did not expose a local download',
      );
    const bytes = await readFile(path);
    const suggested = download.suggestedFilename();
    const filename = safePortalFilename(artifact.kind, suggested, run.assessmentYear);
    const payload: PortalDownload = {
      kind: artifact.kind,
      filename,
      bytes,
      suggestedFilename: suggested,
    };
    const patch = await hooks.onDownload(artifact, payload);
    await hooks.onState(artifact.id, patch);
  }
}

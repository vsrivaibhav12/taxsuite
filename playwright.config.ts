import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

/**
 * Browser verification for P4. Services are started by scripts/e2e.mjs; this
 * config only drives the browser. Local runs use installed Chrome, CI uses the
 * downloaded Chromium build. Traces and failure screenshots stay in the
 * ignored test-results/ directory.
 */
// An explicit E2E_BROWSER wins; otherwise CI uses the downloaded Chromium and
// a local run uses the installed Chrome channel.
const browser = process.env.E2E_BROWSER ?? (process.env.CI ? 'chromium' : 'chrome');
const channel = browser === 'chromium' ? undefined : 'chrome';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: path.join('playwright-report'), open: 'never' }]],
  use: {
    baseURL: process.env.E2E_WEB_URL ?? 'http://127.0.0.1:3000',
    headless: process.env.E2E_HEADED !== '1',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel },
    },
  ],
});

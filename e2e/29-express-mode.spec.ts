import { randomBytes } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { csrfToken, storageState } from './helpers';

/**
 * Express Mode on a real ITR-4 filing package: the ineligible path first (policy off, then a low
 * income limit), then the eligible path where a reviewer, not the preparer, signs off and
 * downloads in one click. The server still binds the sign-off to the payload hash.
 * Synthetic data; amounts are owner-unverified.
 */
const RUN = randomBytes(3).toString('hex').toUpperCase();
const PAN = `ABCDE${String(1000 + (parseInt(randomBytes(2).toString('hex'), 16) % 9000))}H`;
const RELEASE = 'ACT1961.AY2026-27.R1';
const POLICY = '/api/v1/firm-settings/express-mode';

async function post(request: APIRequestContext, csrf: string, url: string, data?: unknown) {
  return request.post(url, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    ...(data === undefined ? {} : { data }),
  });
}

async function setPolicy(
  request: APIRequestContext,
  csrf: string,
  patch: { expressModeEnabled?: boolean; expressIncomeLimit?: string | null },
) {
  const current = await request.get(POLICY);
  const version = ((await current.json()) as { version: number }).version;
  const res = await request.patch(POLICY, {
    headers: {
      'x-csrf-token': csrf,
      'content-type': 'application/json',
      'if-match': `"${version}"`,
    },
    data: patch,
  });
  expect(res.status(), await res.text()).toBe(200);
}

test.describe.configure({ mode: 'serial' });

test.describe('Express Mode in the canvas filing panel', () => {
  let caseId = '';

  test.use({ storageState: storageState('dev-preparer') });

  test('the preparer freezes an ITR-4 filing package', async ({ page, browser }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    const csrf = await csrfToken(page);
    const members = (
      (await (await page.request.get('/api/v1/firm-members')).json()) as {
        items: Array<{ userId: string; role: string }>;
      }
    ).items;
    const reviewer = members.find((member) => member.role === 'REVIEWER');
    expect(reviewer).toBeTruthy();

    const clientRes = await post(page.request, csrf, '/api/v1/clients', {
      clientKind: 'INDIVIDUAL',
      displayName: `Express Journey ${RUN}`,
      legalName: 'Verma',
      pan: PAN,
      email: 'ravi.journey@example.test',
      mobile: '+91 98765 43211',
    });
    expect(clientRes.status(), await clientRes.text()).toBe(201);
    const client = (await clientRes.json()) as { id: string };
    const identityRes = await page.request.put(`/api/v1/clients/${client.id}/taxpayer-identity`, {
      headers: { 'x-csrf-token': csrf, 'content-type': 'application/json', 'if-match': '*' },
      data: {
        firstName: 'Ravi',
        surnameOrOrgName: 'Verma',
        dateOfBirth: '1980-02-10',
        fatherName: 'Mohan Verma',
        employerCategory: 'NA',
        address: {
          residenceNo: '7',
          localityOrArea: 'Civil Lines',
          cityOrTownOrDistrict: 'Jaipur',
          stateCode: '29',
          countryCode: '91',
          pinCode: '302001',
        },
        mobileCountryCode: '91',
        bankAccounts: [
          {
            ifscCode: 'HDFC0001234',
            bankName: 'Example Bank',
            accountNo: '987654321012',
            accountType: 'SB',
            useForRefund: true,
          },
        ],
      },
    });
    expect(identityRes.status(), await identityRes.text()).toBe(200);

    const caseRes = await post(page.request, csrf, '/api/v1/tax-cases', {
      clientId: client.id,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
      assignedReviewerId: reviewer!.userId,
      caseSetup: { schemaVersion: 1, incomeSourceCategories: ['BUSINESS_PROFESSION'] },
    });
    expect(caseRes.status(), await caseRes.text()).toBe(201);
    caseId = ((await caseRes.json()) as { id: string }).id;
    const base = `/api/v1/tax-cases/${caseId}`;

    const business = await post(page.request, csrf, `${base}/income-items`, {
      headCode: 'BUSINESS_PROFESSION',
      subheadCode: 'S44AD',
      sourceName: 'General store',
      grossAmount: '2500000.00',
      exemptAmount: '0.00',
      sourceReference: 'Turnover summary',
      details: {
        scheme: 'S44AD',
        natureOfBusiness: '09028',
        receiptsDigital: '2000000.00',
        receiptsOther: '500000.00',
        financials: {
          partnerMemberOwnCapital: '600000.00',
          sundryCreditors: '150000.00',
          fixedAssets: '400000.00',
          inventories: '250000.00',
          sundryDebtors: '80000.00',
          cashInHand: '20000.00',
        },
      },
    });
    expect(business.status(), await business.text()).toBe(201);
    expect(
      (
        await post(page.request, csrf, `${base}/elections`, {
          electionCode: 'REGIME_PREFERENCE',
          selectedValue: 'NEW_REGIME',
        })
      ).status(),
    ).toBe(201);
    for (const [factCode, value] of [
      ['ITR_DUE_DATE', '2026-08-31'],
      ['ITR_FILING_DATE', '2026-08-01'],
    ]) {
      const fact = (await (
        await post(page.request, csrf, `${base}/facts`, { factCode, value, valueType: 'DATE' })
      ).json()) as { id: string };
      expect((await post(page.request, csrf, `${base}/facts/${fact.id}/confirm`)).status()).toBe(
        201,
      );
    }

    const snapshotRes = await post(page.request, csrf, `${base}/input-snapshots`);
    expect(snapshotRes.status(), await snapshotRes.text()).toBe(201);
    const snapshot = (await snapshotRes.json()) as { id: string };

    let etag = (await page.request.get(base)).headers()['etag'] ?? '"1"';
    for (const status of ['COLLECTING', 'PROCESSING', 'READY_FOR_REVIEW']) {
      const transition = await page.request.patch(base, {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/json', 'if-match': etag },
        data: { status },
      });
      expect(transition.status(), await transition.text()).toBe(200);
      etag = transition.headers()['etag'] ?? etag;
    }

    const runRes = await post(page.request, csrf, `${base}/calculations`, {
      ruleReleaseCode: RELEASE,
      snapshotId: snapshot.id,
      mode: 'FINAL',
    });
    expect(runRes.status(), await runRes.text()).toBe(201);
    const run = (await runRes.json()) as {
      id: string;
      status: string;
      resultStatus: string;
      output?: { totalIncome: string; incomeByHead: Record<string, string> };
    };
    expect(run.status).toBe('SUCCEEDED');
    expect(run.resultStatus).toBe('STATUTORY');
    // 20,00,000 x 6% + 5,00,000 x 8% = 1,60,000.
    expect(run.output?.incomeByHead['BUSINESS_PROFESSION']).toBe('160000.00');

    const reviewerContext = await browser.newContext({
      storageState: storageState('dev-reviewer'),
    });
    const reviewerPage = await reviewerContext.newPage();
    try {
      await reviewerPage.goto('/');
      const reviewerCsrf = await csrfToken(reviewerPage);
      const approval = await post(
        reviewerPage.request,
        reviewerCsrf,
        `${base}/calculations/${run.id}/approvals`,
        { decision: 'APPROVED', note: 'Statutory computation checked by the reviewer' },
      );
      expect(approval.status(), await approval.text()).toBe(201);

      const draftView = (await (
        await page.request.get(`${base}/calculations/${run.id}/return-draft`)
      ).json()) as {
        formCode: string;
        validation?: { issues?: Array<{ pointer: string; message: string }> };
      };
      expect(draftView.formCode).toBe('ITR-4');

      const freeze = await post(
        page.request,
        csrf,
        `${base}/calculations/${run.id}/return-packages`,
      );
      expect([200, 201], await freeze.text()).toContain(freeze.status());
      const frozen = (await freeze.json()) as {
        id: string;
        kind: string;
        formCode: string;
        payloadSha256: string;
      };
      expect(frozen.formCode).toBe('ITR-4');
      expect(frozen.kind).toBe('FILING_PACKAGE');
    } finally {
      await reviewerContext.close();
    }
  });

  test.describe('reviewer', () => {
    test.use({ storageState: storageState('dev-reviewer') });

    test('sees why Express is not available, then signs off and downloads in one click', async ({
      page,
      browser,
    }) => {
      test.setTimeout(120_000);
      const adminContext = await browser.newContext({ storageState: storageState('dev-admin') });
      const adminPage = await adminContext.newPage();
      try {
        await adminPage.goto('/');
        const adminCsrf = await csrfToken(adminPage);

        // Policy off: the strict flow shows, with the reason.
        await setPolicy(adminPage.request, adminCsrf, { expressModeEnabled: false });
        await page.goto(`/cases/${caseId}/canvas`);
        await page.getByRole('button', { name: /^Review & Sign/ }).click();
        const dialog = page.getByRole('dialog', { name: 'Review & Sign' });
        const reasons = dialog.getByRole('list', { name: 'Why Express is not available' });
        await expect(reasons).toContainText('Express Mode is switched off for this firm');
        await expect(dialog.getByRole('button', { name: /Express: sign off/ })).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: 'Sign off' })).toBeVisible();

        // A limit below the return's total income keeps it strict.
        await setPolicy(adminPage.request, adminCsrf, {
          expressModeEnabled: true,
          expressIncomeLimit: '100000',
        });
        await page.reload();
        await page.getByRole('button', { name: /^Review & Sign/ }).click();
        await expect(
          page
            .getByRole('dialog', { name: 'Review & Sign' })
            .getByRole('list', { name: 'Why Express is not available' }),
        ).toContainText('at or above the firm Express Mode limit');

        // A workable limit: one click signs off against the payload hash and downloads.
        await setPolicy(adminPage.request, adminCsrf, { expressIncomeLimit: '5000000' });
        await page.reload();
        await page.getByRole('button', { name: /^Review & Sign/ }).click();
        const open = page.getByRole('dialog', { name: 'Review & Sign' });
        const downloadPromise = page.waitForEvent('download');
        await open.getByRole('button', { name: /Express: sign off and download/ }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toMatch(/^return-package-ITR-4-v\d+\.json$/);
        await expect(open.getByText(/Downloaded return-package-ITR-4/)).toBeVisible();
        await expect(open.getByText('Sign-off: approved')).toBeVisible();
      } finally {
        await setPolicy(adminContext.request, await csrfToken(adminPage), {
          expressModeEnabled: false,
        }).catch(() => undefined);
        await adminContext.close();
      }
    });
  });
});

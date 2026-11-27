import { randomBytes } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { csrfToken, storageState } from './helpers';

/**
 * Client to downloadable ITR-4 JSON: a s.44AD business on the AY 2026-27 release
 * (ACT1961.AY2026-27.R1), FINAL run, statutory approval by a second person, frozen FILING_PACKAGE,
 * validation, hash-bound approval, download. Synthetic data; amounts are owner-unverified.
 */
const RUN = randomBytes(3).toString('hex').toUpperCase();
const PAN = `ABCDE${String(1000 + (parseInt(randomBytes(2).toString('hex'), 16) % 9000))}G`;
const RELEASE = 'ACT1961.AY2026-27.R1';

async function post(request: APIRequestContext, csrf: string, url: string, data?: unknown) {
  return request.post(url, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json' },
    ...(data === undefined ? {} : { data }),
  });
}

test.describe('ITR-4 presumptive client-to-JSON journey', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('a s.44AD business becomes an approved, downloadable ITR-4 JSON', async ({
    page,
    browser,
  }) => {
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
      displayName: `ITR-4 Journey ${RUN}`,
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
    const caseId = ((await caseRes.json()) as { id: string }).id;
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
      expect(
        frozen.kind,
        JSON.stringify(draftView.validation?.issues?.map((issue) => issue.pointer)),
      ).toBe('FILING_PACKAGE');
      expect(frozen.formCode).toBe('ITR-4');

      const validated = await post(
        reviewerPage.request,
        reviewerCsrf,
        `/api/v1/return-packages/${frozen.id}/validate`,
      );
      expect(validated.status(), await validated.text()).toBe(200);
      const approved = await post(
        reviewerPage.request,
        reviewerCsrf,
        `/api/v1/return-packages/${frozen.id}/approve`,
        {
          decision: 'APPROVE',
          note: 'Approved against the frozen payload hash',
          payloadSha256: frozen.payloadSha256,
        },
      );
      expect(approved.status(), await approved.text()).toBe(200);

      const download = await reviewerPage.request.get(
        `/api/v1/return-packages/${frozen.id}/download`,
      );
      expect(download.status(), await download.text()).toBe(200);
      expect(download.headers()['x-payload-sha256']).toBe(frozen.payloadSha256);
      const json = (await download.json()) as {
        ITR: {
          ITR4: {
            PersonalInfo: { PAN: string };
            IncomeDeductions: { IncomeFromBusinessProf: number };
          };
        };
      };
      expect(json.ITR.ITR4.PersonalInfo.PAN).toBe(PAN);
      expect(json.ITR.ITR4.IncomeDeductions.IncomeFromBusinessProf).toBe(160000);
    } finally {
      await reviewerContext.close();
    }
  });
});

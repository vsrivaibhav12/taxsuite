import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { csrfToken, state, storageState } from './helpers';

/**
 * Client to downloadable ITR-2 JSON (a house property loss to carry forward) on the AY 2026-27 release (ACT1961.AY2026-27.R1):
 * FINAL run, statutory approval by a second person, frozen FILING_PACKAGE, validation,
 * hash-bound filing approval, download. Synthetic data; amounts are owner-unverified,
 * and the JSON carries no software ID unless TAXSUITE_SW_CREATED_BY is configured.
 */
const RUN = randomBytes(3).toString('hex').toUpperCase();
const PAN = `ABCDE${String(1000 + (parseInt(randomBytes(2).toString('hex'), 16) % 9000))}F`.replace(
  'ABCDE',
  'ABCPE',
);
const RELEASE = 'ACT1961.AY2026-27.R1';

async function post(
  request: APIRequestContext,
  csrf: string,
  url: string,
  data?: unknown,
  extra: Record<string, string> = {},
) {
  return request.post(url, {
    headers: { 'x-csrf-token': csrf, 'content-type': 'application/json', ...extra },
    ...(data === undefined ? {} : { data }),
  });
}

test.describe('statutory client-to-JSON journey', () => {
  test.use({ storageState: storageState('dev-preparer') });

  test('a house property loss to carry forward becomes an approved, downloadable ITR-2 JSON', async ({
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

    // Client with PAN, email and mobile, then the return identity.
    const clientRes = await post(page.request, csrf, '/api/v1/clients', {
      clientKind: 'INDIVIDUAL',
      displayName: `ITR-2 Journey ${RUN}`,
      legalName: 'Sharma',
      pan: PAN,
      email: 'asha.journey@example.test',
      mobile: '+91 98765 43210',
    });
    expect(clientRes.status(), await clientRes.text()).toBe(201);
    const client = (await clientRes.json()) as { id: string };
    const identityRes = await page.request.put(`/api/v1/clients/${client.id}/taxpayer-identity`, {
      headers: { 'x-csrf-token': csrf, 'content-type': 'application/json', 'if-match': '*' },
      data: {
        firstName: 'Asha',
        surnameOrOrgName: 'Sharma',
        dateOfBirth: '1985-04-12',
        fatherName: 'Ravi Sharma',
        employerCategory: 'OTH',
        address: {
          residenceNo: '12',
          localityOrArea: 'MG Road',
          cityOrTownOrDistrict: 'Bengaluru',
          stateCode: '15',
          countryCode: '91',
          pinCode: '560001',
        },
        mobileCountryCode: '91',
        bankAccounts: [
          {
            ifscCode: 'HDFC0001234',
            bankName: 'Example Bank',
            accountNo: '123456789012',
            accountType: 'SB',
            useForRefund: true,
          },
        ],
      },
    });
    expect(identityRes.status(), await identityRes.text()).toBe(200);

    // Case, Form 16, confirmed facts, schedules.
    const caseRes = await post(page.request, csrf, '/api/v1/tax-cases', {
      clientId: client.id,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
      assignedReviewerId: reviewer!.userId,
      caseSetup: { schemaVersion: 1, incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'] },
    });
    expect(caseRes.status(), await caseRes.text()).toBe(201);
    const caseId = ((await caseRes.json()) as { id: string }).id;
    const base = `/api/v1/tax-cases/${caseId}`;

    const pdf = readFileSync(state.fixtures.form16Path);
    const intent = (await (
      await post(page.request, csrf, `${base}/documents/upload-intents`, {
        filename: `form16-journey-${RUN}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        documentType: 'FORM_16',
      })
    ).json()) as { documentId: string; uploadUrl: string; uploadToken: string };
    const stored = (await (
      await page.request.put(intent.uploadUrl, {
        headers: { 'x-csrf-token': csrf, 'content-type': 'application/octet-stream' },
        data: pdf,
      })
    ).json()) as { sha256: string };
    const registered = await post(
      page.request,
      csrf,
      `${base}/documents`,
      {
        documentType: 'FORM_16',
        filename: `form16-journey-${RUN}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: pdf.length,
        uploadToken: intent.uploadToken,
        sha256: stored.sha256,
      },
      { 'idempotency-key': `journey-${RUN}` },
    );
    expect(registered.status()).toBe(202);

    const extraction = (await (
      await page.request.get(`/api/v1/documents/${intent.documentId}/extraction`)
    ).json()) as { runs: Array<{ facts: Array<{ id: string; factCode: string }> }> };
    for (const code of ['TDS_DEDUCTED', 'SALARY_TAXABLE']) {
      const fact = extraction.runs[0]?.facts.find((entry) => entry.factCode === code);
      expect(fact).toBeTruthy();
      const review = await post(
        page.request,
        csrf,
        `/api/v1/documents/${intent.documentId}/extracted-facts/${fact!.id}/review`,
        { decision: 'ACCEPT', note: 'Checked against the synthetic Form 16' },
      );
      expect(review.status()).toBe(201);
    }

    const writes: Array<[string, unknown]> = [
      [
        `${base}/income-items`,
        {
          headCode: 'SALARY',
          sourceName: 'Journey Employer',
          grossAmount: '1500000.00',
          exemptAmount: '0.00',
          sourceDocumentId: intent.documentId,
          sourceReference: 'Form 16 Part B',
          details: {
            employerName: 'Journey Employer',
            employerTan: 'BLRA12345B',
            employerAddress: {
              addrDetail: '1 MG Road',
              cityOrTownOrDistrict: 'Bengaluru',
              stateCode: '15',
              pinCode: '560001',
            },
          },
        },
      ],
      [
        `${base}/income-items`,
        {
          headCode: 'HOUSE_PROPERTY',
          subheadCode: 'LET_OUT',
          sourceName: 'Flat in Pune',
          grossAmount: '120000.00',
          exemptAmount: '0.00',
          sourceReference: 'Rent agreement',
          details: {
            propertyType: 'LET_OUT',
            interestOnBorrowedCapital: '400000.00',
            tenantName: 'Ravi Kumar',
            address: {
              addrDetail: '14 Park Street',
              cityOrTownOrDistrict: 'Pune',
              stateCode: '27',
              countryCode: '91',
              pinCode: '411001',
            },
            loan: {
              lender: 'B',
              lenderName: 'Example Bank',
              accountNo: 'LN12345',
              loanDate: '2020-06-15',
              totalLoanAmount: '3000000.00',
              outstandingAmount: '2500000.00',
            },
          },
        },
      ],
      [
        `${base}/tax-credits`,
        {
          creditType: 'TDS',
          deductorOrBank: 'Journey Employer',
          amountClaimed: '100000.00',
          sourceDocumentId: intent.documentId,
        },
      ],
      [`${base}/elections`, { electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' }],
    ];
    for (const [url, data] of writes) {
      const response = await post(page.request, csrf, url, data);
      expect(response.status(), await response.text()).toBe(201);
    }
    for (const [factCode, value] of [
      ['ITR_DUE_DATE', '2026-07-31'],
      ['ITR_FILING_DATE', '2026-07-31'],
      ['RESIDENTIAL_STATUS', 'RES'],
      ['SEVENTH_PROVISO_139', 'N'],
      ['HELD_UNLISTED_EQ_SHARES', 'N'],
      ['FII_FPI', 'N'],
      ['FOREIGN_ASSETS', 'NO'],
    ]) {
      const fact = (await (
        await post(page.request, csrf, `${base}/facts`, {
          factCode,
          value,
          valueType: factCode.startsWith('ITR_') ? 'DATE' : 'STRING',
        })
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

    // FINAL run on the statutory release.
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
      output?: { totalIncome: string; interest: { status: string } };
    };
    expect(run.status).toBe('SUCCEEDED');
    expect(run.resultStatus).toBe('STATUTORY');
    expect(run.output?.interest.status).toBe('COMPUTED');

    // The reviewer approves the run; the preparer freezes the draft; the reviewer signs the hash.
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

      const freeze = await post(
        page.request,
        csrf,
        `${base}/calculations/${run.id}/return-packages`,
      );
      expect([200, 201], await freeze.text()).toContain(freeze.status());
      const frozen = (await freeze.json()) as {
        id: string;
        kind: string;
        payloadSha256: string;
      };
      const draftView = (await (
        await page.request.get(`${base}/calculations/${run.id}/return-draft`)
      ).json()) as { validation?: { issues?: Array<{ pointer: string; message: string }> } };
      const detail = frozen as unknown as {
        formCode?: string;
        validationIssueCount?: number;
        resultStatus?: string;
        gates?: Array<{ id: string; status: string; detail: string }>;
        mapping?: Array<{ path: string; status: string }>;
      };
      expect(detail.formCode).toBe('ITR-2');
      expect(
        frozen.kind,
        JSON.stringify({
          issues: detail.validationIssueCount,
          result: detail.resultStatus,
          pointers: draftView.validation?.issues?.map((issue) => issue.pointer),
          gates: detail.gates,
          gaps: detail.mapping?.filter((entry) => !entry.status.startsWith('MAPPED')),
        }),
      ).toBe('FILING_PACKAGE');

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
          ITR2: {
            PartA_GEN1: { PersonalInfo: { PAN: string } };
            'PartB-TI': { TotalIncome: number };
            ScheduleCFL: {
              TotalLossCFSummary: { LossSummaryDetail: { TotalHPPTILossCF: number } };
            };
          };
        };
      };
      expect(json.ITR.ITR2.PartA_GEN1.PersonalInfo.PAN).toBe(PAN);
      expect(json.ITR.ITR2['PartB-TI'].TotalIncome).toBeGreaterThan(0);
      expect(json.ITR.ITR2.ScheduleCFL.TotalLossCFSummary.LossSummaryDetail.TotalHPPTILossCF).toBe(
        116000,
      );
    } finally {
      await reviewerContext.close();
    }
  });
});

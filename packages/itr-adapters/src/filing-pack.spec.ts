import type { TaxComputationOutput } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { buildFilingPack, buildRegimeComparison, payloadSha256 } from './filing-pack';
import type { ItrDraftResult } from './itr1-ay2026-27';

function computation(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
  return {
    caseId: '00000000-0000-4000-8000-00000000ca5e',
    ruleRelease: {
      id: '1d48adc8-aa7e-4748-b7b6-e81f29249268',
      releaseCode: 'ACT1961.AY2026-27.R1',
      framework: 'ACT_1961',
      engineCompatibility: '^0.1.0',
      sourceManifestHash: 'b'.repeat(64),
      status: 'RELEASED',
    },
    engineVersion: '0.1.0',
    computationMode: 'FINAL',
    snapshotId: '00000000-0000-4000-8000-00000000d1ff',
    snapshotSha256: 'a'.repeat(64),
    selectedRegimeCode: 'NEW',
    regimeComparison: [
      {
        regimeCode: 'NEW',
        applied: true,
        totalIncome: '1225000.00',
        taxBeforeInterest: '85800.00',
      },
      {
        regimeCode: 'OLD',
        applied: false,
        totalIncome: '1150000.00',
        taxBeforeInterest: '70200.00',
      },
    ],
    incomeByHead: { SALARY: '1225000.00' },
    grossTotalIncome: '1225000.00',
    deductionsAllowed: '0.00',
    totalIncome: '1225000.00',
    normalRateTax: '82500.00',
    specialRateTax: '0.00',
    rebate: '0.00',
    surcharge: '0.00',
    cess: '3300.00',
    interest: { status: 'COMPUTED', total: '0.00', components: [] },
    grossTaxLiability: '85800.00',
    taxCreditsAllowed: '85800.00',
    netPayableOrRefund: '0.00',
    trace: [
      {
        sequence: 1,
        lineCode: 'GTI.NEW',
        label: 'GTI',
        amount: '1225000.00',
        method: 'sum',
        explanation: 'x',
        sourceFactIds: [],
      },
    ],
    warnings: [],
    computedAt: '2026-11-28T00:00:00Z',
    ...overrides,
  } as TaxComputationOutput;
}

const draft = (payload: Record<string, unknown> = { a: 1, b: { c: 2 } }): ItrDraftResult => ({
  adapterVersion: 'x',
  formCode: 'ITR-1',
  assessmentYear: '2026-27',
  payload,
  mapping: [],
  engineeringOnly: false,
});

describe('payload hash', () => {
  it('ignores key order and changes with content', () => {
    expect(payloadSha256({ a: 1, b: 2 })).toBe(payloadSha256({ b: 2, a: 1 }));
    expect(payloadSha256({ a: 1 })).not.toBe(payloadSha256({ a: 2 }));
    expect(payloadSha256({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('regime comparison', () => {
  it('shows the applied regime and what the cheaper one would save', () => {
    const report = buildRegimeComparison(computation());
    expect(report.appliedRegimeCode).toBe('NEW');
    expect(report.lowestRegimeCode).toBe('OLD');
    expect(report.appliedMinusLowest).toBe('15600.00');
    expect(report.note).toContain('not a reason to change the regime');
  });
});

describe('filing pack', () => {
  it('is ready for review when final, complete and error-free, and carries the payload hash', () => {
    const pack = buildFilingPack({
      computation: computation(),
      draft: draft(),
      validationIssues: [
        {
          code: 'PORTAL_RULE_B2',
          message: 'no Aadhaar',
          severity: 'WARNING',
          path: '/ITR/ITR1/PersonalInfo',
        },
      ],
      gapPaths: [],
      generatedAt: '2026-11-28T10:00:00Z',
      ownerVerified: false,
    });
    expect(pack.readiness).toBe('READY_FOR_REVIEW');
    expect(pack.payloadSha256).toBe(payloadSha256({ a: 1, b: { c: 2 } }));
    expect(pack.markdown).toContain(pack.payloadSha256);
    expect(pack.markdown).toContain('owner-unverified');
    expect(pack.markdown).toContain('| NEW | Yes |');
    expect(pack.markdown).toContain('OLD would cost 15600.00 less');
    expect(pack.markdown).toContain('0 error(s) and 1 warning(s)');
  });

  it('is blocked by errors, gaps, a preview run or missing interest', () => {
    const pack = buildFilingPack({
      computation: computation({
        computationMode: 'PREVIEW',
        interest: { status: 'NOT_COMPUTED', components: [] },
      }),
      draft: draft(),
      validationIssues: [{ code: 'PORTAL_RULE_168', message: 'bad', severity: 'ERROR' }],
      gapPaths: ['/ITR/ITR1/PersonalInfo/DOB'],
      generatedAt: '2026-11-28T10:00:00Z',
      ownerVerified: true,
    });
    expect(pack.readiness).toBe('BLOCKED');
    expect(pack.blockers).toHaveLength(4);
    expect(pack.markdown).not.toContain('owner-unverified');
    expect(pack.markdown).toContain('/ITR/ITR1/PersonalInfo/DOB');
  });

  it('gives a different hash when the payload changes', () => {
    const base = {
      computation: computation(),
      validationIssues: [],
      gapPaths: [],
      generatedAt: 'x',
      ownerVerified: false,
    };
    const one = buildFilingPack({ ...base, draft: draft({ a: 1 }) });
    const two = buildFilingPack({ ...base, draft: draft({ a: 2 }) });
    expect(one.payloadSha256).not.toBe(two.payloadSha256);
  });
});

describe('presumptive section of the filing pack', () => {
  const withPresumptive = computation({
    selectedRegimeDetail: {
      salaryGross: '0.00',
      standardDeduction: '0.00',
      professionalTax: '0.00',
      deductionsAllowedByCode: {},
      deductionsClaimedByCode: {},
      houseProperty: {
        properties: [],
        broughtForward: [],
        incomeBeforeSetOff: '0.00',
        broughtForwardSetOff: '0.00',
        lossSetOffAgainstOtherHeads: '0.00',
        lossCarriedForward: '0.00',
        contribution: '0.00',
      },
      presumptive: {
        income: '160000.00',
        lines: [
          {
            itemId: '00000000-0000-4000-8000-0000000000b1',
            scheme: 'S44AD',
            natureOfBusiness: 'Retail trade',
            receiptsDigital: '2000000.00',
            receiptsOther: '500000.00',
            totalReceipts: '2500000.00',
            presumptiveIncome: '160000.00',
            incomeAtDigitalRate: '120000.00',
            incomeAtOtherRate: '40000.00',
            declaredIncome: '175000.00',
            vehicles: [],
          },
        ],
      },
    },
  } as Partial<TaxComputationOutput>);

  it('adds a presumptive table and the amount declared above the deemed minimum', () => {
    const pack = buildFilingPack({
      computation: withPresumptive,
      draft: draft(),
      validationIssues: [],
      gapPaths: [],
      generatedAt: 'x',
      ownerVerified: false,
    });
    expect(pack.presumptive).toEqual([
      expect.objectContaining({
        scheme: 'S44AD',
        aboveMinimum: '15000.00',
        presumptiveIncome: '160000.00',
      }),
    ]);
    expect(pack.markdown).toContain('## Presumptive income');
    expect(pack.markdown).toContain('| S44AD | Retail trade | 2500000.00');
  });

  it('has no presumptive section for a case without presumptive income', () => {
    const pack = buildFilingPack({
      computation: computation(),
      draft: draft(),
      validationIssues: [],
      gapPaths: [],
      generatedAt: 'x',
      ownerVerified: false,
    });
    expect(pack.presumptive).toEqual([]);
    expect(pack.markdown).not.toContain('## Presumptive income');
  });
});

import type { TaxCaseInput } from '@taxsuite/domain';
import type { RuleBundle, TaxEngineRequest } from '../interfaces';
import { CalculationTraceBuilder } from '../trace';
import { IssueCollector } from './blockers';
import { RuleParameterReader } from './parameters';

/**
 * SYNTHETIC TEST DATA ONLY.
 *
 * These parameters exist to prove arithmetic and pipeline behaviour. They are
 * not statutory values and must never be promoted to a CA golden case or a
 * released rule package. Every synthetic citation says so explicitly.
 */
export const SYNTHETIC_RELEASE_CODE = 'ENGINE-TEST-NON-STATUTORY';

const SYNTHETIC_PARAMETERS: Record<string, unknown> = {
  'REGIME.COMPARISON_CODES': ['OLD', 'NEW'],
  'REGIME.TIE_BREAK': 'OLD',
  'SALARY.STANDARD_DEDUCTION.OLD': '50000.00',
  'SALARY.STANDARD_DEDUCTION.NEW': '75000.00',
  'SALARY.PROFESSIONAL_TAX_CAP': '2500.00',
  'TAX.SLABS.OLD': [
    { from: '0', to: '250000', rate: '0' },
    { from: '250000', to: '500000', rate: '0.05' },
    { from: '500000', to: '1000000', rate: '0.20' },
    { from: '1000000', to: null, rate: '0.30' },
  ],
  'TAX.SLABS.NEW': [
    { from: '0', to: '300000', rate: '0' },
    { from: '300000', to: '700000', rate: '0.05' },
    { from: '700000', to: '1000000', rate: '0.10' },
    { from: '1000000', to: '1200000', rate: '0.15' },
    { from: '1200000', to: '1500000', rate: '0.20' },
    { from: '1500000', to: null, rate: '0.30' },
  ],
  'REBATE.OLD.THRESHOLD': '500000.00',
  'REBATE.OLD.MAX_AMOUNT': '12500.00',
  'REBATE.OLD.MARGINAL_RELIEF': false,
  'REBATE.NEW.THRESHOLD': '700000.00',
  'REBATE.NEW.MAX_AMOUNT': '25000.00',
  'REBATE.NEW.MARGINAL_RELIEF': true,
  'SURCHARGE.BANDS.OLD': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: null, rate: '0.15' },
  ],
  'SURCHARGE.BANDS.NEW': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: null, rate: '0.15' },
  ],
  'SURCHARGE.MARGINAL_RELIEF': true,
  'CESS.RATE': '0.04',
  'DEDUCTION.ALLOWED.OLD': ['80C', '80D', '80TTA'],
  'DEDUCTION.ALLOWED.NEW': ['80CCD2'],
  'DEDUCTION.80C.CAP': '150000.00',
  'DEDUCTION.80D.CAP': '25000.00',
  'DEDUCTION.80TTA.CAP': '10000.00',
  'DEDUCTION.80TTA.BASE': 'BANK_INTEREST',
  'DEDUCTION.80CCD2.CAP': '1000000.00',
  'CREDITS.APPLIED_TYPES': ['TDS', 'TCS', 'ADVANCE_TAX', 'SELF_ASSESSMENT_TAX'],
  'CREDITS.REFUND_EXCESS': true,
  /**
   * Zero-rate instructions exercise the interest pipeline without asserting a
   * statutory rate. Positive-interest arithmetic is tested with explicit
   * overrides in interest.spec.ts.
   */
  'INTEREST.PROVISIONS': [
    {
      code: 'S234A',
      label: 'Synthetic late-filing interest',
      trigger: 'LATE_FILING',
      ratePerMonth: '0',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      legalProvision: 'TEST-ONLY S234A (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
    {
      code: 'S234B',
      label: 'Synthetic shortfall interest',
      trigger: 'TAX_SHORTFALL',
      ratePerMonth: '0',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      legalProvision: 'TEST-ONLY S234B (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
    {
      code: 'S234C',
      label: 'Synthetic instalment interest',
      trigger: 'INSTALMENT_SHORTFALL',
      ratePerMonth: '0',
      baseMethodology: 'GROSS_TAX',
      monthCounting: 'PART_MONTH_AS_FULL',
      instalments: [
        { dueDate: '2025-06-15', cumulativePercent: '15' },
        { dueDate: '2025-09-15', cumulativePercent: '45' },
        { dueDate: '2025-12-15', cumulativePercent: '75' },
        { dueDate: '2026-03-15', cumulativePercent: '100' },
      ],
      legalProvision: 'TEST-ONLY S234C (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
  ],
};

export function syntheticBundle(overrides: Record<string, unknown> = {}): RuleBundle {
  const parameters = { ...SYNTHETIC_PARAMETERS, ...overrides };
  return {
    release: {
      id: '00000000-0000-4000-8000-000000000001',
      releaseCode: SYNTHETIC_RELEASE_CODE,
      framework: 'ACT_1961',
      engineCompatibility: '^0.1.0',
      sourceManifestHash: '0'.repeat(64),
      status: 'RELEASED',
    },
    parameters,
    parameterSources: Object.fromEntries(
      Object.keys(parameters).map((code) => [
        code,
        {
          legalProvision: `TEST-ONLY ${code} (not statutory)`,
          sourceId: 'SYNTHETIC',
          effectiveFrom: '2025-04-01',
          effectiveTo: '2026-03-31',
          description: 'Synthetic engineering parameter; never a legal source.',
        },
      ]),
    ),
    sourceReferences: [
      {
        title: 'SYNTHETIC ENGINE TEST DATA - NOT LAW',
        effectiveFrom: '2025-04-01',
        effectiveTo: '2026-03-31',
      },
    ],
  };
}

export function testContext(bundle: RuleBundle = syntheticBundle()) {
  const issues = new IssueCollector();
  const trace = new CalculationTraceBuilder();
  const reader = new RuleParameterReader(bundle, '2026-03-31', issues);
  return { bundle, issues, trace, reader };
}

export function syntheticInput(overrides: Partial<TaxCaseInput> = {}): TaxCaseInput {
  return {
    case: {
      id: '00000000-0000-4000-8000-0000000000c1',
      firmId: '00000000-0000-4000-8000-0000000000f1',
      clientId: '00000000-0000-4000-8000-0000000000a1',
      taxPeriod: {
        id: '00000000-0000-4000-8000-0000000000p1',
        framework: 'ACT_1961',
        periodKind: 'FINANCIAL_YEAR',
        periodCode: 'AY2026-27',
        periodStart: '2025-04-01',
        periodEnd: '2026-03-31',
        assessmentYearLabel: 'AY 2026-27',
      },
      purpose: 'ORIGINAL',
      status: 'READY_FOR_REVIEW',
      version: 1,
    },
    facts: [
      {
        id: '00000000-0000-4000-8000-0000000000a2',
        caseId: '00000000-0000-4000-8000-0000000000c1',
        factCode: 'ITR_DUE_DATE',
        value: '2026-07-31',
        status: 'CONFIRMED',
        provenance: {},
        version: 1,
      },
      {
        id: '00000000-0000-4000-8000-0000000000a3',
        caseId: '00000000-0000-4000-8000-0000000000c1',
        factCode: 'ITR_FILING_DATE',
        value: '2026-07-31',
        status: 'CONFIRMED',
        provenance: {},
        version: 1,
      },
    ],
    incomeItems: [
      {
        id: '00000000-0000-4000-8000-0000000000s1',
        headCode: 'SALARY',
        sourceName: 'Employer A',
        grossAmount: '1200000.00',
        exemptAmount: '0.00',
        currencyCode: 'INR',
        details: { employerName: 'Employer A', professionalTax: '2400.00' },
      },
      {
        id: '00000000-0000-4000-8000-0000000000o1',
        headCode: 'OTHER_SOURCES',
        subheadCode: 'BANK_INTEREST',
        sourceName: 'Bank',
        grossAmount: '50000.00',
        exemptAmount: '0.00',
        currencyCode: 'INR',
        details: {},
      },
    ],
    capitalTransactions: [],
    deductions: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        provisionCode: '80C',
        claimedAmount: '150000.00',
        evidenceStatus: 'SUPPORTED',
        details: {},
      },
      {
        id: '00000000-0000-4000-8000-0000000000d2',
        provisionCode: '80D',
        claimedAmount: '25000.00',
        evidenceStatus: 'SUPPORTED',
        details: {},
      },
      {
        id: '00000000-0000-4000-8000-0000000000d3',
        provisionCode: '80TTA',
        claimedAmount: '10000.00',
        evidenceStatus: 'SUPPORTED',
        details: {},
      },
    ],
    credits: [
      {
        id: '00000000-0000-4000-8000-0000000000t1',
        creditType: 'TDS',
        amountClaimed: '100000.00',
        details: {},
      },
    ],
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
    ...overrides,
  };
}

export function syntheticRequest(overrides: Partial<TaxEngineRequest> = {}): TaxEngineRequest {
  return {
    input: syntheticInput(),
    rules: syntheticBundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'FINAL',
    snapshot: {
      id: '00000000-0000-4000-8000-0000000000e1',
      sha256: 'a'.repeat(64),
      confirmed: true,
    },
    ...overrides,
  };
}

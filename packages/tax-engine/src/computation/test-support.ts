import type { TaxCaseInput } from '@taxsuite/domain';
import type { RuleBundle, TaxEngineRequest } from '../interfaces';
import { CalculationTraceBuilder } from '../trace';
import { IssueCollector } from './blockers';
import { RuleParameterReader } from './parameters';
import { createEngineeringTestBundle } from '../engineering-test-release';

export function syntheticBundle(overrides: Record<string, unknown> = {}): RuleBundle {
  return createEngineeringTestBundle(overrides);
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

/** The period code real cases carry for FY 2025-26 (AY 2026-27). */
export function withFyPeriodCode(input: TaxCaseInput): TaxCaseInput {
  return {
    ...input,
    case: {
      ...input.case,
      taxPeriod: { ...input.case.taxPeriod, periodCode: 'FY2025-26' },
    },
  };
}

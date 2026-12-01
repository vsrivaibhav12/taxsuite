import { describe, expect, it } from 'vitest';
import { SNAPSHOT_SCHEMA, buildTaxCaseInput } from './computations';
import type { TaxCaseRecord, TaxPeriodRecord } from './tax-cases';

/**
 * A deduction claim's details (80D split, 80G category and cash part, 80CCD(2) Basic + DA, 80E loan
 * period) must survive from the frozen snapshot into the engine's input; the engine reads its limits
 * from them. A snapshot frozen before details existed gives the engine an empty object.
 */
const period = {
  id: '00000000-0000-4000-8000-0000000000b1',
  framework: 'ACT_1961',
  periodKind: 'FINANCIAL_YEAR',
  periodCode: 'FY2025-26',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
} as unknown as TaxPeriodRecord;
const record = {
  id: '00000000-0000-4000-8000-0000000000c1',
  firmId: '00000000-0000-4000-8000-0000000000f1',
  clientId: '00000000-0000-4000-8000-0000000000a1',
  taxPeriodId: period.id,
  periodCode: period.periodCode,
  framework: period.framework,
  purpose: 'ORIGINAL',
  status: 'READY_FOR_REVIEW',
  selectedRegimeCode: null,
  version: 1,
} as unknown as TaxCaseRecord;

function payload(deductionClaims: unknown[]) {
  return {
    schemaVersion: SNAPSHOT_SCHEMA,
    caseId: record.id,
    periodCode: record.periodCode,
    framework: record.framework,
    completeness: { status: 'COMPLETE', override: { used: false } },
    confirmedFacts: [],
    incomeItems: [],
    deductionClaims,
    taxCredits: [],
    taxElections: [],
    lossBalances: [],
  };
}

describe('deduction details in the engine input', () => {
  it('carries the details of a claim from the snapshot', () => {
    const input = buildTaxCaseInput(
      record,
      period,
      payload([
        {
          id: '00000000-0000-4000-8000-0000000000d1',
          provisionCode: 'SEC_80D',
          claimedAmount: '40000.00',
          evidenceStatus: 'NOT_REVIEWED',
          details: {
            selfFamilyPremium: '20000.00',
            parentsPremium: '20000.00',
            parentsSenior: true,
          },
        },
      ]),
    );
    expect(input.deductions[0]?.details).toEqual({
      selfFamilyPremium: '20000.00',
      parentsPremium: '20000.00',
      parentsSenior: true,
    });
  });

  it('gives an empty object for a snapshot frozen before details existed', () => {
    const input = buildTaxCaseInput(
      record,
      period,
      payload([
        {
          id: '00000000-0000-4000-8000-0000000000d2',
          provisionCode: 'SEC_80C',
          claimedAmount: '150000.00',
          evidenceStatus: 'NOT_REVIEWED',
        },
      ]),
    );
    expect(input.deductions[0]?.details).toEqual({});
  });
});

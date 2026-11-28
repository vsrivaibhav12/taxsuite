import type { TaxComputationOutput } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { checkDifferentialInvariants, DIFFERENTIAL_INVARIANTS } from './differential-invariants';

const BASE_DETAIL = {
  salaryGross: '600000.00',
  standardDeduction: '75000.00',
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
  presumptive: { lines: [], income: '0.00' },
};

function baseOutput(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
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
        totalIncome: '500000.00',
        taxBeforeInterest: '0.00',
      },
      {
        regimeCode: 'OLD',
        applied: false,
        totalIncome: '550000.00',
        taxBeforeInterest: '15000.00',
      },
    ],
    selectedRegimeDetail: {
      salaryGross: '600000.00',
      standardDeduction: '75000.00',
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
      presumptive: { lines: [], income: '0.00' },
    },
    incomeByHead: { SALARY: '525000.00' },
    grossTotalIncome: '525000.00',
    deductionsAllowed: '0.00',
    totalIncome: '500000.00',
    normalRateTax: '5000.00',
    specialRateTax: '0.00',
    rebate: '5000.00',
    surcharge: '0.00',
    cess: '0.00',
    interest: { status: 'NOT_COMPUTED', components: [] },
    trace: [],
    warnings: [],
    computedAt: '2026-11-27T00:00:00Z',
    ...overrides,
  };
}

describe('differential invariants', () => {
  it('exports exactly five invariants', () => {
    expect(DIFFERENTIAL_INVARIANTS).toHaveLength(5);
    const codes = DIFFERENTIAL_INVARIANTS.map((invariant) => invariant.code);
    expect(new Set(codes).size).toBe(5);
  });

  it('passes a clean owner-unverified AY 2026-27 output', () => {
    const result = checkDifferentialInvariants(baseOutput());
    expect(result.passed).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('rejects negative total income', () => {
    const output = baseOutput({
      regimeComparison: [
        { regimeCode: 'NEW', applied: true, totalIncome: '-1.00', taxBeforeInterest: '0.00' },
      ],
    });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ invariantCode: 'TOTAL_INCOME_NON_NEGATIVE', regimeCode: 'NEW' }),
    );
  });

  it('rejects negative tax before interest', () => {
    const output = baseOutput({
      regimeComparison: [
        { regimeCode: 'NEW', applied: true, totalIncome: '0.00', taxBeforeInterest: '-10.00' },
      ],
    });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({
        invariantCode: 'TAX_BEFORE_INTEREST_NON_NEGATIVE',
        regimeCode: 'NEW',
      }),
    );
  });

  it('rejects deductions that exceed gross total income', () => {
    const output = baseOutput({ deductionsAllowed: '600000.00', grossTotalIncome: '525000.00' });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ invariantCode: 'DEDUCTIONS_CAPPED_BY_GTI' }),
    );
  });

  it('rejects a standard deduction above gross salary', () => {
    const output = baseOutput({
      selectedRegimeDetail: {
        ...BASE_DETAIL,
        salaryGross: '50000.00',
        standardDeduction: '75000.00',
      },
    });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ invariantCode: 'STANDARD_DEDUCTION_CAPPED' }),
    );
  });

  it('rejects a standard deduction above the regime cap', () => {
    const output = baseOutput({
      selectedRegimeCode: 'OLD',
      selectedRegimeDetail: {
        ...BASE_DETAIL,
        salaryGross: '1000000.00',
        standardDeduction: '75000.00',
      },
    });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ invariantCode: 'STANDARD_DEDUCTION_CAPPED' }),
    );
  });

  it('rejects cess that is not 4% of tax after rebate plus surcharge', () => {
    const output = baseOutput({
      normalRateTax: '100000.00',
      rebate: '0.00',
      surcharge: '0.00',
      cess: '3000.00',
    });
    const result = checkDifferentialInvariants(output);
    expect(result.passed).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ invariantCode: 'CESS_RATE' }),
    );
  });
});

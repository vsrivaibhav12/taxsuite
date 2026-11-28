import { describe, expect, it } from 'vitest';
import type { TaxComputationOutput } from '@taxsuite/domain';
import { findPanLikeValues } from '../fixture-manifest';
import { checkDifferentialInvariants } from './differential-invariants';
import {
  compareScenario,
  normalizeComparableAmount,
  parseItrWalaPin,
  type DifferentialScenario,
} from './itr-wala';
import {
  createItrWalaFuzzScenarios,
  ITR_WALA_DIFFERENTIAL_SCENARIOS,
  runTaxSuiteScenario,
} from './itr-wala-scenarios';

const COMMIT = '4aa32fbded6545c16b8da25f9f5f67246ceb03ca';

function pinValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'itr-wala',
    repository: 'https://github.com/karanb192/itr-wala.git',
    commit: COMMIT,
    license: 'MIT',
    licenseFile: 'LICENSE',
    attribution: 'itr-wala by Karan Bansal, MIT License',
    checkoutDir: '.dev/reference/itr-wala',
    ...overrides,
  };
}

describe('itr-wala pin', () => {
  it('accepts the committed development-reference pin shape', () => {
    expect(parseItrWalaPin(pinValue())).toMatchObject({
      id: 'itr-wala',
      commit: COMMIT,
      license: 'MIT',
      checkoutDir: '.dev/reference/itr-wala',
    });
  });

  it('rejects a moving branch name instead of a commit', () => {
    expect(() => parseItrWalaPin(pinValue({ commit: 'main' }))).toThrow(/40-character/);
  });

  it('rejects a checkout outside the workspace', () => {
    expect(() => parseItrWalaPin(pinValue({ checkoutDir: '../itr-wala' }))).toThrow(
      /workspace-relative/,
    );
  });
});

describe('comparable amounts', () => {
  it('normalizes decimal strings and integer JSON numbers without floating arithmetic', () => {
    expect(normalizeComparableAmount('1200000.00', 'test')).toBe('1200000');
    expect(normalizeComparableAmount('1200000.0100', 'test')).toBe('1200000.01');
    expect(normalizeComparableAmount(1200000, 'test')).toBe('1200000');
  });

  it('rejects fractional JSON numbers for rupee comparisons', () => {
    expect(() => normalizeComparableAmount(1.5, 'test')).toThrow(/safe integer/);
  });
});

describe('scenario comparison', () => {
  const scenario: DifferentialScenario = {
    id: 'TEST',
    description: 'Synthetic comparison test',
    referenceInput: {},
    comparisons: [
      {
        field: 'totalIncome',
        ours: () => '1200000.00',
        reference: () => 1200000,
      },
    ],
  };
  const output = {} as TaxComputationOutput;

  it('reports an exact match after normalization', () => {
    expect(compareScenario(scenario, output, {}).status).toBe('MATCH');
  });

  it('reports the field-level difference', () => {
    const different: DifferentialScenario = {
      ...scenario,
      comparisons: [
        {
          field: 'totalIncome',
          ours: () => '1200000.00',
          reference: () => 1200010,
        },
      ],
    };
    expect(compareScenario(different, output, {})).toMatchObject({
      status: 'DIFF',
      mismatches: [{ field: 'totalIncome', ours: '1200000', reference: '1200010' }],
    });
  });

  it('reports an adjudicated reference limitation separately from a failure', () => {
    const expected: DifferentialScenario = {
      ...scenario,
      comparisons: [
        {
          field: 'totalIncome',
          ours: () => '1200000.00',
          reference: () => 1200010,
        },
      ],
      expectedMismatches: [
        {
          field: 'totalIncome',
          ours: '1200000',
          reference: '1200010',
          reason: 'Synthetic adjudicated difference for the comparison mechanism test.',
        },
      ],
    };
    expect(compareScenario(expected, output, {})).toMatchObject({
      status: 'EXPECTED_DIFF',
      mismatches: [],
      expectedMismatches: [{ field: 'totalIncome', ours: '1200000', reference: '1200010' }],
    });
  });

  it('fails when a declared expected difference disappears', () => {
    const expected: DifferentialScenario = {
      ...scenario,
      expectedMismatches: [
        {
          field: 'totalIncome',
          ours: '1200000',
          reference: '1200010',
          reason: 'Synthetic missing-difference mechanism test.',
        },
      ],
    };
    expect(compareScenario(expected, output, {})).toMatchObject({
      status: 'DIFF',
      mismatches: [
        {
          field: 'expected:totalIncome',
          ours: 'no difference observed',
          reference: 'expected 1200000 vs 1200010',
        },
      ],
    });
  });
});

describe('itr-wala differential scenarios', () => {
  it('uses unique synthetic cases with no PAN-shaped values', () => {
    const ids = ITR_WALA_DIFFERENTIAL_SCENARIOS.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(findPanLikeValues(JSON.stringify(ITR_WALA_DIFFERENTIAL_SCENARIOS))).toEqual([]);
  });

  it('computes every overlapping case with the owner-unverified AY 2026-27 release', () => {
    for (const scenario of ITR_WALA_DIFFERENTIAL_SCENARIOS) {
      const output = runTaxSuiteScenario(scenario);
      expect(output.ruleRelease.releaseCode).toBe('ACT1961.AY2026-27.R1');
      expect(output.regimeComparison?.map((entry) => entry.regimeCode)).toEqual(['OLD', 'NEW']);
    }
  });

  it('satisfies the five differential invariants on every explicit scenario', () => {
    for (const scenario of ITR_WALA_DIFFERENTIAL_SCENARIOS) {
      const output = runTaxSuiteScenario(scenario);
      const invariantResult = checkDifferentialInvariants(output);
      expect(invariantResult.passed).toBe(true);
      expect(invariantResult.violations).toEqual([]);
    }
  });

  it('maps old-regime deduction claims into the reference input', () => {
    const deductions = ITR_WALA_DIFFERENTIAL_SCENARIOS.find(
      (scenario) => scenario.id === 'AY2026-OLD-REGIME-DEDUCTIONS',
    );
    expect(deductions?.referenceInput['deductions']).toEqual({ '80c': 150000, '80d': 25000 });
  });

  it('keeps the rebate and marginal-relief anchor cases explicit', () => {
    const [nilRebate, marginalRelief] = ITR_WALA_DIFFERENTIAL_SCENARIOS;
    expect(runTaxSuiteScenario(nilRebate!).regimeComparison).toContainEqual({
      regimeCode: 'NEW',
      applied: true,
      totalIncome: '1200000.00',
      taxBeforeInterest: '0.00',
    });
    expect(runTaxSuiteScenario(marginalRelief!).regimeComparison).toContainEqual({
      regimeCode: 'NEW',
      applied: true,
      totalIncome: '1225000.00',
      taxBeforeInterest: '26000.00',
    });
  });
});

describe('itr-wala fuzz scenario generator', () => {
  it('is deterministic for the same seed', () => {
    const strip = (scenarios: ReturnType<typeof createItrWalaFuzzScenarios>) =>
      scenarios.map(({ comparisons: _comparisons, ...scenario }) => scenario);
    const first = strip(createItrWalaFuzzScenarios(10, 12345));
    const second = strip(createItrWalaFuzzScenarios(10, 12345));
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('keeps generated cases inside the adjudicated overlap', () => {
    for (const scenario of createItrWalaFuzzScenarios(50, 20261127)) {
      const income = scenario.referenceInput['income'] as Record<string, unknown>;
      const salary = income['salary'] as Record<string, unknown>;
      expect(salary['professional_tax']).toBeLessThanOrEqual(2500);

      const referenceDeductions = (scenario.referenceInput['deductions'] ?? {}) as Record<
        string,
        number
      >;
      expect(referenceDeductions['80d'] ?? 0).toBeLessThanOrEqual(25000);

      const otherSources = income['other_sources'] as Record<string, unknown>;
      const savingsInterest = Number(otherSources['savings_interest'] ?? 0);
      const taxSuite80tta = scenario.taxSuiteInput.deductions.find(
        (deduction) => deduction.provisionCode === '80TTA',
      );
      if (taxSuite80tta) {
        expect(Number(taxSuite80tta.claimedAmount)).toBe(Math.min(10000, savingsInterest));
      }

      const inputIds = [
        ...scenario.taxSuiteInput.incomeItems.map((item) => item.id),
        ...scenario.taxSuiteInput.deductions.map((deduction) => deduction.id),
      ];
      expect(new Set(inputIds).size).toBe(inputIds.length);
    }
  });

  it('computes generated cases with the AY 2026-27 release', () => {
    for (const scenario of createItrWalaFuzzScenarios(25, 20261127)) {
      const output = runTaxSuiteScenario(scenario);
      expect(output.ruleRelease.releaseCode).toBe('ACT1961.AY2026-27.R1');
      expect(output.regimeComparison?.map((entry) => entry.regimeCode)).toEqual(['OLD', 'NEW']);
    }
  });

  it('satisfies the five differential invariants on generated fuzz cases', () => {
    for (const scenario of createItrWalaFuzzScenarios(25, 20261127)) {
      const output = runTaxSuiteScenario(scenario);
      const invariantResult = checkDifferentialInvariants(output);
      expect(invariantResult.passed).toBe(true);
      expect(invariantResult.violations).toEqual([]);
    }
  });

  it('rejects invalid fuzz parameters', () => {
    expect(() => createItrWalaFuzzScenarios(0)).toThrow(/between 1 and 1000/);
    expect(() => createItrWalaFuzzScenarios(1001)).toThrow(/between 1 and 1000/);
    expect(() => createItrWalaFuzzScenarios(1, -1)).toThrow(/non-negative/);
  });
});

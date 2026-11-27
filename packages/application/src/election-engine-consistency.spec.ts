import { describe, expect, it } from 'vitest';
import {
  ENGINEERING_TEST_RELEASE_CODE,
  computeTaxCase,
  createEngineeringTestBundle,
} from '@taxsuite/tax-engine';
import {
  SNAPSHOT_SCHEMA,
  buildTaxCaseInput,
  ComputationService,
  type ComputationServiceOptions,
} from './computations';
import { validateElectionDeclaration } from './election-definitions';
import type { TaxCaseRecord, TaxPeriodRecord } from './tax-cases';

/**
 * The election form is validated against `ComputationService.listReleases`, and
 * the engine resolves the applied regime from the bundle itself. These tests
 * prove both read the same definition, on synthetic engineering parameters only:
 * a value the validator accepts is mapped by the engine to the very regime the
 * validator reports, and a value the validator refuses is one the engine would
 * not apply either.
 */
const options: ComputationServiceOptions = { allowEngineeringTestRelease: true };
const service = new ComputationService({} as never, {} as never, {} as never, {} as never, options);

const period: TaxPeriodRecord = {
  id: '00000000-0000-4000-8000-0000000000b1',
  framework: 'ACT_1961',
  periodKind: 'FINANCIAL_YEAR',
  periodCode: 'FY2025-26',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
  assessmentYearLabel: 'AY 2026-27',
  taxYearLabel: null,
  isOpenForNewCases: true,
};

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

function payload(selectedValue: unknown) {
  return {
    schemaVersion: SNAPSHOT_SCHEMA,
    caseId: record.id,
    periodCode: record.periodCode,
    framework: record.framework,
    completeness: { status: 'COMPLETE', override: { used: false } },
    confirmedFacts: [
      { id: '00000000-0000-4000-8000-0000000000d1', factCode: 'ITR_DUE_DATE', value: '2026-07-31' },
      {
        id: '00000000-0000-4000-8000-0000000000d2',
        factCode: 'ITR_FILING_DATE',
        value: '2026-07-31',
      },
    ],
    incomeItems: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        headCode: 'SALARY',
        sourceName: 'Synthetic Employer',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Synthetic Employer' },
      },
    ],
    deductionClaims: [],
    taxCredits: [],
    taxElections: [
      {
        id: '00000000-0000-4000-8000-0000000000e2',
        electionCode: 'REGIME_PREFERENCE',
        selectedValue,
      },
    ],
    lossBalances: [],
  };
}

function applied(selectedValue: unknown) {
  const output = computeTaxCase({
    input: buildTaxCaseInput(record, period, payload(selectedValue)),
    rules: createEngineeringTestBundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'PREVIEW',
    snapshot: {
      id: '00000000-0000-4000-8000-0000000000ff',
      sha256: 'a'.repeat(64),
      confirmed: false,
    },
  });
  return output;
}

describe('election validator and engine share one release definition', () => {
  const releases = service.listReleases('ACT_1961');

  it('lists the AY 2026-27 release and the engineering release with their election definitions', () => {
    expect(releases).toHaveLength(2);
    expect(releases[0]?.code).toBe('ACT1961.AY2026-27.R1');
    expect(releases[0]?.statutory).toBe(true);
    expect(releases[1]?.code).toBe(ENGINEERING_TEST_RELEASE_CODE);
    expect(releases[1]?.statutory).toBe(false);
    expect(releases.every((release) => release.elections.length > 0)).toBe(true);
  });

  it('maps every declared value to the regime the engine applies', () => {
    for (const definition of releases[0]?.elections ?? []) {
      for (const value of definition.values) {
        const validated = validateElectionDeclaration(
          {
            electionCode: definition.electionCode,
            selectedValue: value.selectedValue,
            effectiveFrom: null,
            effectiveTo: null,
          },
          {
            framework: 'ACT_1961',
            periodStart: period.periodStart,
            periodEnd: period.periodEnd,
            releases,
          },
        );
        expect(validated.regimeCode).toBe(value.regimeCode);
        const output = applied(value.selectedValue);
        expect(output.selectedRegimeCode).toBe(validated.regimeCode);
        expect(output.warnings.map((warning) => warning.code)).not.toContain(
          'PREVIEW_REGIME_ELECTION_UNKNOWN',
        );
      }
    }
  });

  it('refuses a value the engine would not map either', () => {
    expect(() =>
      validateElectionDeclaration(
        {
          electionCode: 'REGIME_PREFERENCE',
          selectedValue: 'FOREIGN_REGIME',
          effectiveFrom: null,
          effectiveTo: null,
        },
        {
          framework: 'ACT_1961',
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          releases,
        },
      ),
    ).toThrow();
    const output = applied('FOREIGN_REGIME');
    expect(output.warnings.map((warning) => warning.code)).toContain(
      'PREVIEW_REGIME_ELECTION_UNKNOWN',
    );
    // The engine falls back to the release default and says so; it never invents a regime.
    expect(output.selectedRegimeCode).toBe(
      String(createEngineeringTestBundle().parameters['REGIME.DEFAULT_CODE']),
    );
  });

  it('declares the same regime codes the engine compares', () => {
    const compared = createEngineeringTestBundle().parameters[
      'REGIME.COMPARISON_CODES'
    ] as string[];
    for (const definition of releases[0]?.elections ?? []) {
      for (const value of definition.values) expect(compared).toContain(value.regimeCode);
    }
  });
});

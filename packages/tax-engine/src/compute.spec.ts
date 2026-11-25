import { describe, expect, it } from 'vitest';
import type { RuleBundle } from './interfaces';
import type { TaxCaseInput, TaxFact } from '@taxsuite/domain';
import { computeTaxCase } from './compute';
import { ComputationBlockedError } from './computation/blockers';
import { EngineCompatibilityError } from './computation/blockers';
import { RuleRoutingError } from './routing';
import { syntheticBundle, syntheticInput, syntheticRequest } from './computation/test-support';

function omitParameter(bundle: RuleBundle, code: string) {
  const parameters = { ...bundle.parameters };
  const parameterSources = { ...(bundle.parameterSources ?? {}) };
  delete parameters[code];
  delete parameterSources[code];
  return { ...bundle, parameters, parameterSources };
}

function withParameter(bundle: RuleBundle, code: string, value: unknown): RuleBundle {
  return {
    ...bundle,
    parameters: { ...bundle.parameters, [code]: value },
  };
}

function regimeElection(selectedValue: unknown): TaxCaseInput['elections'][number] {
  return {
    id: '00000000-0000-4000-8000-0000000000r1',
    electionCode: 'REGIME_PREFERENCE',
    selectedValue,
  };
}

function confirmedFact(factCode: string, value: unknown): TaxFact {
  return {
    id: '00000000-0000-4000-8000-0000000000r2',
    caseId: '00000000-0000-4000-8000-0000000000c1',
    factCode,
    value,
    status: 'CONFIRMED',
    provenance: {},
    version: 1,
  };
}

function warningCodes(output: ReturnType<typeof computeTaxCase>): string[] {
  return output.warnings.map((warning) => warning.code);
}

describe('computeTaxCase', () => {
  it('computes the salary, interest and TDS scenario across both regimes', () => {
    const output = computeTaxCase(syntheticRequest());

    expect(output.selectedRegimeCode).toBe('NEW');
    expect(output.incomeByHead).toEqual({
      SALARY: '1122600.00',
      OTHER_SOURCES: '50000.00',
    });
    expect(output.grossTotalIncome).toBe('1172600.00');
    expect(output.deductionsAllowed).toBe('0.00');
    expect(output.totalIncome).toBe('1172600.00');
    expect(output.normalRateTax).toBe('75890.00');
    expect(output.specialRateTax).toBe('0.00');
    expect(output.rebate).toBe('0.00');
    expect(output.surcharge).toBe('0.00');
    expect(output.cess).toBe('3035.60');
    expect(output.interest.status).toBe('COMPUTED');
    expect(output.interest.total).toBe('0.00');
    expect(output.interest.components.map((component) => component.code)).toEqual([
      'S234A',
      'S234B',
      'S234C',
    ]);
    expect(output.grossTaxLiability).toBe('78925.60');
    expect(output.taxCreditsAllowed).toBe('100000.00');
    expect(output.netPayableOrRefund).toBe('-21074.40');
    expect(output.warnings.map((warning) => warning.code)).toContain('REFUND_DUE');
  });

  it('produces an identical output for the same snapshot and release', () => {
    expect(computeTaxCase(syntheticRequest())).toEqual(computeTaxCase(syntheticRequest()));
  });

  it('serializes a structured interest summary and omits a total when uncomputed', () => {
    const final = computeTaxCase(syntheticRequest());
    const serialized = JSON.parse(JSON.stringify(final.interest)) as Record<string, unknown>;
    expect(serialized).toMatchObject({ status: 'COMPUTED', total: '0.00' });
    expect((serialized.components as Record<string, unknown>[])[0]).toMatchObject({
      code: 'S234A',
      status: 'COMPUTED_ZERO',
      amount: '0.00',
    });

    const preview = computeTaxCase(
      syntheticRequest({ input: syntheticInput({ facts: [] }), mode: 'PREVIEW' }),
    );
    expect(preview.interest.status).toBe('MISSING_FACTS');
    expect('total' in preview.interest).toBe(false);
    expect(JSON.stringify(preview.interest)).not.toContain('"total"');
    expect(preview.disclaimer).toBe('NOT A TAX RESULT');
    expect(preview.warnings.map((warning) => warning.code)).toContain(
      'PREVIEW_INTEREST_FACT_MISSING',
    );
    expect(preview.warnings.map((warning) => warning.code)).toContain('INTEREST_UNVERIFIED');
    expect('grossTaxLiability' in preview).toBe(false);
    expect('taxCreditsAllowed' in preview).toBe(false);
    expect('netPayableOrRefund' in preview).toBe(false);
    expect(
      preview.trace.find((line) => line.lineCode === 'TAX.GROSS_LIABILITY')?.amount,
    ).toBeUndefined();
    expect(
      preview.trace.find((line) => line.lineCode === 'PAYABLE.OR_REFUND')?.amount,
    ).toBeUndefined();
  });

  it('never treats an interest rule that cannot be computed as zero', () => {
    const rules = withParameter(syntheticBundle(), 'INTEREST.PROVISIONS', []);
    expect(() => computeTaxCase(syntheticRequest({ rules }))).toThrow(ComputationBlockedError);

    const preview = computeTaxCase(syntheticRequest({ rules, mode: 'PREVIEW' }));
    expect(preview.interest.status).toBe('NOT_COMPUTED');
    expect('total' in preview.interest).toBe(false);
    expect('grossTaxLiability' in preview).toBe(false);
    expect('netPayableOrRefund' in preview).toBe(false);
    const gross = preview.trace.find((line) => line.lineCode === 'TAX.GROSS_LIABILITY');
    expect(gross?.amount).toBeUndefined();
    expect(gross?.explanation).toContain('not asserted');
    expect(warningCodes(preview)).toContain('INTEREST_UNVERIFIED');
  });

  it('applies the released default regime when no election is recorded', () => {
    const output = computeTaxCase(
      syntheticRequest({
        input: syntheticInput({ incomeItems: [], deductions: [], credits: [] }),
      }),
    );
    expect(output.selectedRegimeCode).toBe('NEW');
    expect(output.grossTotalIncome).toBe('0.00');
    expect(output.grossTaxLiability).toBe('0.00');
    const resolution = output.trace.find((line) => line.lineCode === 'REGIME.ELECTION');
    expect(resolution?.explanation).toContain('No regime election is recorded');
    expect(resolution?.explanation).toContain('release default NEW applied');
  });

  it('blocks when a required parameter is missing from the release', () => {
    const rules = omitParameter(syntheticBundle(), 'CREDITS.APPLIED_TYPES');
    expect(() => computeTaxCase(syntheticRequest({ rules }))).toThrow(ComputationBlockedError);
    try {
      computeTaxCase(syntheticRequest({ rules }));
    } catch (error) {
      expect((error as ComputationBlockedError).issues.map((issue) => issue.code)).toContain(
        'MISSING_RULE_PARAMETER',
      );
    }
  });

  it('refuses a release that is not approved or released', () => {
    const bundle = syntheticBundle();
    const rules = {
      ...bundle,
      release: { ...bundle.release, status: 'DRAFT' },
    } as unknown as typeof bundle;
    expect(() => computeTaxCase(syntheticRequest({ rules }))).toThrow(ComputationBlockedError);
  });

  it('blocks an income head that has no released rule', () => {
    const input = syntheticInput({
      incomeItems: [
        ...syntheticInput().incomeItems,
        {
          id: '00000000-0000-4000-8000-0000000000h1',
          headCode: 'HOUSE_PROPERTY',
          grossAmount: '240000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {},
        },
      ],
    });
    expect(() => computeTaxCase(syntheticRequest({ input }))).toThrow(ComputationBlockedError);
  });

  it('blocks capital transactions instead of ignoring them', () => {
    const input: TaxCaseInput = syntheticInput({
      capitalTransactions: [
        {
          id: '00000000-0000-4000-8000-0000000000k1',
          assetClass: 'EQUITY',
          transactionType: 'TRANSFER',
          transferExpenses: '0.00',
          improvementCost: '0.00',
          sttAmount: '0.00',
          details: {},
        },
      ],
    });
    expect(() => computeTaxCase(syntheticRequest({ input }))).toThrow(ComputationBlockedError);
  });

  it('applies the case regime election even though the other regime is cheaper', () => {
    const input = syntheticInput();
    input.case.selectedRegimeCode = 'OLD';
    const output = computeTaxCase(syntheticRequest({ input }));
    expect(output.selectedRegimeCode).toBe('OLD');
    expect(output.grossTaxLiability).toBe('120931.20');
    expect(warningCodes(output)).toContain('REGIME_APPLIED_NOT_LOWEST');
    const resolution = output.trace.find((line) => line.lineCode === 'REGIME.ELECTION');
    expect(resolution?.explanation).toContain('case field selectedRegimeCode=OLD');
    expect(resolution?.explanation).toContain('applied OLD by election');
  });

  it('publishes a structured comparison of every evaluated regime', () => {
    const input = syntheticInput();
    input.case.selectedRegimeCode = 'OLD';
    const output = computeTaxCase(syntheticRequest({ input }));
    const comparison = output.regimeComparison ?? [];
    expect(comparison.map((entry) => entry.regimeCode).sort()).toEqual(['NEW', 'OLD']);
    // Exactly one entry is applied, and it is the elected regime, not the cheaper one.
    expect(comparison.filter((entry) => entry.applied).map((entry) => entry.regimeCode)).toEqual([
      'OLD',
    ]);
    const applied = comparison.find((entry) => entry.applied);
    expect(applied?.totalIncome).toBe(output.totalIncome);
    // The structured figures agree with the existing trace explanation, line for line.
    const traced = output.trace.find((line) => line.lineCode === 'REGIME.COMPARISON');
    for (const entry of comparison) {
      expect(traced?.explanation).toContain(`${entry.regimeCode}: ${entry.taxBeforeInterest}`);
    }
    // Same snapshot and release give the same comparison.
    expect(computeTaxCase(syntheticRequest({ input })).regimeComparison).toEqual(comparison);
  });

  it('applies a recorded regime election instead of the lower liability', () => {
    const input = syntheticInput({ elections: [regimeElection('OLD_REGIME')] });
    const output = computeTaxCase(syntheticRequest({ input }));
    expect(output.selectedRegimeCode).toBe('OLD');
    expect(output.grossTaxLiability).toBe('120931.20');
    const warning = output.warnings.find((item) => item.code === 'REGIME_APPLIED_NOT_LOWEST');
    expect(warning?.message).toContain('does not establish the legally applicable regime');
    expect(warningCodes(output)).not.toContain('ELECTIONS_NOT_APPLIED');
  });

  it('applies a recorded NEW_REGIME election that agrees with the default', () => {
    const input = syntheticInput({ elections: [regimeElection('NEW_REGIME')] });
    const output = computeTaxCase(syntheticRequest({ input }));
    expect(output.selectedRegimeCode).toBe('NEW');
    expect(warningCodes(output)).not.toContain('REGIME_APPLIED_NOT_LOWEST');
  });

  it('blocks FINAL when the case field and the recorded election disagree', () => {
    const input = syntheticInput({ elections: [regimeElection('NEW_REGIME')] });
    input.case.selectedRegimeCode = 'OLD';
    expect(() => computeTaxCase(syntheticRequest({ input }))).toThrow(ComputationBlockedError);
    try {
      computeTaxCase(syntheticRequest({ input }));
    } catch (error) {
      expect((error as ComputationBlockedError).issues.map((issue) => issue.code)).toContain(
        'REGIME_ELECTION_CONFLICT',
      );
    }

    const preview = computeTaxCase(syntheticRequest({ input, mode: 'PREVIEW' }));
    expect(preview.selectedRegimeCode).toBe('NEW');
    expect(warningCodes(preview)).toContain('PREVIEW_REGIME_ELECTION_CONFLICT');
    expect(preview.disclaimer).toBe('NOT A TAX RESULT');
  });

  it('blocks FINAL when the election value is unknown to the release', () => {
    const input = syntheticInput({ elections: [regimeElection('SOMETHING_ELSE')] });
    try {
      computeTaxCase(syntheticRequest({ input }));
      throw new Error('expected the computation to be blocked');
    } catch (error) {
      expect((error as ComputationBlockedError).issues.map((issue) => issue.code)).toContain(
        'REGIME_ELECTION_UNKNOWN',
      );
    }

    const preview = computeTaxCase(syntheticRequest({ input, mode: 'PREVIEW' }));
    expect(preview.selectedRegimeCode).toBe('NEW');
    expect(warningCodes(preview)).toContain('PREVIEW_REGIME_ELECTION_UNKNOWN');
  });

  it('requires the release eligibility facts before applying an election', () => {
    const rules = withParameter(syntheticBundle(), 'REGIME.ELECTIONS', [
      {
        electionCode: 'REGIME_PREFERENCE',
        values: [
          {
            selectedValue: 'OLD_REGIME',
            regimeCode: 'OLD',
            eligibilityFacts: [{ factCode: 'OPT_OUT_ALLOWED', requiredValue: true }],
          },
          { selectedValue: 'NEW_REGIME', regimeCode: 'NEW', eligibilityFacts: [] },
        ],
      },
    ]);
    const election = regimeElection('OLD_REGIME');

    expect(() =>
      computeTaxCase(syntheticRequest({ rules, input: syntheticInput({ elections: [election] }) })),
    ).toThrow(ComputationBlockedError);

    const eligible = computeTaxCase(
      syntheticRequest({
        rules,
        input: syntheticInput({
          elections: [election],
          facts: [...syntheticInput().facts, confirmedFact('OPT_OUT_ALLOWED', true)],
        }),
      }),
    );
    expect(eligible.selectedRegimeCode).toBe('OLD');
    expect(
      eligible.trace.find((line) => line.lineCode === 'REGIME.ELECTION')?.explanation,
    ).toContain('eligibility ELIGIBLE');

    try {
      computeTaxCase(
        syntheticRequest({
          rules,
          input: syntheticInput({
            elections: [election],
            facts: [...syntheticInput().facts, confirmedFact('OPT_OUT_ALLOWED', false)],
          }),
        }),
      );
      throw new Error('expected the computation to be blocked');
    } catch (error) {
      expect((error as ComputationBlockedError).issues.map((issue) => issue.code)).toContain(
        'REGIME_ELECTION_INELIGIBLE',
      );
    }
  });

  it('warns about elections the release does not consume', () => {
    const input = syntheticInput({
      elections: [
        { ...regimeElection('NEW_REGIME'), id: '00000000-0000-4000-8000-0000000000r3' },
        {
          id: '00000000-0000-4000-8000-0000000000r4',
          electionCode: 'SOME_OTHER_OPTION',
          selectedValue: 'YES',
        },
      ],
    });
    const output = computeTaxCase(syntheticRequest({ input }));
    const warning = output.warnings.find((item) => item.code === 'ELECTIONS_NOT_APPLIED');
    expect(warning?.message).toContain('SOME_OTHER_OPTION');
    expect(warning?.message).not.toContain('REGIME_PREFERENCE');
  });

  it('refuses an engine version outside the release range', () => {
    expect(() => computeTaxCase(syntheticRequest({ engineVersion: '0.2.0' }))).toThrow(
      EngineCompatibilityError,
    );
  });

  it('refuses a release from another framework', () => {
    const bundle = syntheticBundle();
    const rules = { ...bundle, release: { ...bundle.release, framework: 'ACT_2025' as const } };
    expect(() => computeTaxCase(syntheticRequest({ rules }))).toThrow(RuleRoutingError);
  });

  it('blocks parameters that are not effective for the case period', () => {
    const bundle = syntheticBundle();
    const parameterSources = {
      ...(bundle.parameterSources ?? {}),
      'CESS.RATE': {
        legalProvision: 'TEST-ONLY CESS.RATE (not statutory)',
        sourceId: 'SYNTHETIC',
        effectiveFrom: '2026-04-01',
        description: 'Effective after the case period.',
      },
    };
    expect(() =>
      computeTaxCase(syntheticRequest({ rules: { ...bundle, parameterSources } })),
    ).toThrow(ComputationBlockedError);
  });
});

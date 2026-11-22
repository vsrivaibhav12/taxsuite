import { describe, expect, it } from 'vitest';
import type { TaxCaseInput } from '@taxsuite/domain';
import { computeTaxCase } from './compute';
import { ComputationBlockedError } from './computation/blockers';
import { EngineCompatibilityError } from './computation/blockers';
import { RuleRoutingError } from './routing';
import { syntheticBundle, syntheticInput, syntheticRequest } from './computation/test-support';

function omitParameter(bundle: ReturnType<typeof syntheticBundle>, code: string) {
  const parameters = { ...bundle.parameters };
  const parameterSources = { ...(bundle.parameterSources ?? {}) };
  delete parameters[code];
  delete parameterSources[code];
  return { ...bundle, parameters, parameterSources };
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
  });

  it('selects the old regime when liabilities tie under the released tie-break', () => {
    const output = computeTaxCase(
      syntheticRequest({
        input: syntheticInput({ incomeItems: [], deductions: [], credits: [] }),
      }),
    );
    expect(output.selectedRegimeCode).toBe('OLD');
    expect(output.grossTotalIncome).toBe('0.00');
    expect(output.grossTaxLiability).toBe('0.00');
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

  it('warns when the case-selected regime is not the lower one', () => {
    const input = syntheticInput();
    input.case.selectedRegimeCode = 'OLD';
    const output = computeTaxCase(syntheticRequest({ input }));
    expect(output.selectedRegimeCode).toBe('NEW');
    expect(output.warnings.map((warning) => warning.code)).toContain('REGIME_SELECTION_DIFFERS');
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

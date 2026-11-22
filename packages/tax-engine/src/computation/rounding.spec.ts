import { describe, expect, it } from 'vitest';
import { computeTaxCase } from '../compute';
import type { RuleBundle } from '../interfaces';
import { parseMoney } from '../money';
import { applyRounding, readRoundingPolicies, roundAtStage } from './rounding';
import { syntheticBundle, syntheticInput, syntheticRequest, testContext } from './test-support';

const APPROVAL = {
  status: 'APPROVED' as const,
  approvedBy: 'Synthetic CA reviewer',
  approvedOn: '2026-01-15',
  evidenceRef: 'TEST-ONLY expected results',
};

function policy(overrides: Record<string, unknown> = {}) {
  return {
    policyId: 'RP-TEST-001',
    policyVersion: 1,
    targetStage: 'TAX_PAYABLE',
    framework: 'ACT_1961',
    periodCode: 'AY2026-27',
    unit: '10',
    method: 'HALF_UP',
    paiseTreatment: 'INCLUDED',
    legalProvision: 'TEST-ONLY rounding (not statutory)',
    sourceId: 'SYNTHETIC',
    effectiveFrom: '2025-04-01',
    effectiveTo: '2026-03-31',
    caApproval: APPROVAL,
    ...overrides,
  };
}

function bundleWith(policies: unknown[]): RuleBundle {
  return syntheticBundle({ 'ROUNDING.POLICIES': policies });
}

function read(bundle: RuleBundle, preview = false) {
  const { reader, issues } = testContext(bundle);
  const policies = readRoundingPolicies({
    reader,
    framework: 'ACT_1961',
    periodCode: 'AY2026-27',
    asOf: '2026-03-31',
    preview,
    issues,
  });
  return { policies, issues };
}

function lateFiling(rate: string) {
  return {
    code: 'S234A',
    label: 'Synthetic late filing',
    trigger: 'LATE_FILING',
    ratePerMonth: rate,
    baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
    monthCounting: 'PART_MONTH_AS_FULL',
    legalProvision: 'TEST-ONLY S234A (not statutory)',
    sourceId: 'SYNTHETIC',
    effectiveFrom: '2025-04-01',
    effectiveTo: '2026-03-31',
  };
}

function datedInput(filing: string) {
  const base = syntheticInput();
  return syntheticInput({
    facts: [
      {
        id: '00000000-0000-4000-8000-0000000000b1',
        caseId: base.case.id,
        factCode: 'ITR_DUE_DATE',
        value: '2026-07-31',
        status: 'CONFIRMED',
        provenance: {},
        version: 1,
      },
      {
        id: '00000000-0000-4000-8000-0000000000b2',
        caseId: base.case.id,
        factCode: 'ITR_FILING_DATE',
        value: filing,
        status: 'CONFIRMED',
        provenance: {},
        version: 1,
      },
    ],
    credits: [],
  });
}

describe('rounding policies', () => {
  it('leaves computation unrounded when the release has no policy', () => {
    const { policies, issues } = read(syntheticBundle());
    expect(policies).toEqual([]);
    expect(issues.hasBlockers()).toBe(false);
  });

  it('accepts a versioned policy with a citation, effective window and CA approval', () => {
    const { policies, issues } = read(bundleWith([policy()]));
    expect(issues.hasBlockers()).toBe(false);
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({
      policyId: 'RP-TEST-001',
      policyVersion: 1,
      targetStage: 'TAX_PAYABLE',
      unit: '10',
      method: 'HALF_UP',
      paiseTreatment: 'INCLUDED',
      caApproval: APPROVAL,
    });
  });

  it('blocks a policy whose CA approval is still pending', () => {
    const { policies, issues } = read(
      bundleWith([policy({ caApproval: { ...APPROVAL, status: 'PENDING' } })]),
    );
    expect(policies).toEqual([]);
    expect(issues.list().map((issue) => issue.code)).toContain('ROUNDING_POLICY_NOT_APPROVED');
  });

  it('records an unapproved policy as a preview warning and does not apply it', () => {
    const { policies, issues } = read(
      bundleWith([policy({ caApproval: { ...APPROVAL, status: 'PENDING' } })]),
      true,
    );
    expect(policies).toEqual([]);
    expect(issues.hasBlockers()).toBe(false);
    expect(issues.list().map((issue) => issue.code)).toContain(
      'PREVIEW_ROUNDING_POLICY_NOT_APPROVED',
    );
  });

  it('rejects an approved policy with incomplete CA evidence', () => {
    const { policies, issues } = read(
      bundleWith([policy({ caApproval: { status: 'APPROVED', approvedBy: 'CA' } })]),
    );
    expect(policies).toEqual([]);
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_ROUNDING_POLICY');
  });

  it('rejects a policy from another framework or period', () => {
    const wrongFramework = read(bundleWith([policy({ framework: 'ACT_2025' })]));
    expect(wrongFramework.policies).toEqual([]);
    expect(wrongFramework.issues.list().map((issue) => issue.code)).toContain(
      'ROUNDING_FRAMEWORK_MISMATCH',
    );

    const wrongPeriod = read(bundleWith([policy({ periodCode: 'TY2026-27' })]));
    expect(wrongPeriod.policies).toEqual([]);
    expect(wrongPeriod.issues.list().map((issue) => issue.code)).toContain(
      'ROUNDING_PERIOD_MISMATCH',
    );
  });

  it('rejects a policy that is not effective on the case period end', () => {
    const { policies, issues } = read(bundleWith([policy({ effectiveFrom: '2026-04-01' })]));
    expect(policies).toEqual([]);
    expect(issues.list().map((issue) => issue.code)).toContain('ROUNDING_POLICY_NOT_EFFECTIVE');
  });

  it('rejects duplicate policies for the same stage and malformed values', () => {
    const duplicate = read(bundleWith([policy(), policy({ policyId: 'RP-TEST-002' })]));
    expect(duplicate.policies).toHaveLength(1);
    expect(duplicate.issues.list().map((issue) => issue.code)).toContain(
      'DUPLICATE_ROUNDING_POLICY',
    );

    const zeroUnit = read(bundleWith([policy({ unit: '0' })]));
    expect(zeroUnit.policies).toEqual([]);
    expect(zeroUnit.issues.list().map((issue) => issue.code)).toContain('INVALID_ROUNDING_POLICY');

    const unknownStage = read(bundleWith([policy({ targetStage: 'SOMEWHERE' })]));
    expect(unknownStage.policies).toEqual([]);
    expect(unknownStage.issues.list().map((issue) => issue.code)).toContain(
      'INVALID_ROUNDING_POLICY',
    );
  });

  it('rounds a half-unit boundary deterministically', () => {
    const rounded = read(bundleWith([policy({ unit: '10' })])).policies[0]!;
    expect(applyRounding(rounded, parseMoney('1172604.99')).toFixed(2)).toBe('1172600.00');
    expect(applyRounding(rounded, parseMoney('1172605.00')).toFixed(2)).toBe('1172610.00');
    expect(applyRounding(rounded, parseMoney('-1172605.00')).toFixed(2)).toBe('-1172610.00');
  });

  it('separates paise treatment from the rounding increment', () => {
    const included = read(bundleWith([policy({ unit: '1' })])).policies[0]!;
    const discarded = read(bundleWith([policy({ unit: '1', paiseTreatment: 'DISCARDED' })]))
      .policies[0]!;
    expect(applyRounding(included, parseMoney('1234.56')).toFixed(2)).toBe('1235.00');
    expect(applyRounding(discarded, parseMoney('1234.56')).toFixed(2)).toBe('1234.00');
  });

  it('supports a hundred-rupee interest-base increment with full internal precision', () => {
    const hundred = read(bundleWith([policy({ unit: '100' })])).policies[0]!;
    expect(applyRounding(hundred, parseMoney('100049.99')).toFixed(2)).toBe('100000.00');
    expect(applyRounding(hundred, parseMoney('100050.00')).toFixed(2)).toBe('100100.00');
  });

  it('rounds the selected regime tax payable before comparing and crediting', () => {
    const output = computeTaxCase(
      syntheticRequest({ rules: bundleWith([policy({ unit: '10' })]) }),
    );
    expect(output.selectedRegimeCode).toBe('NEW');
    expect(output.grossTaxLiability).toBe('78930.00');
    expect(output.netPayableOrRefund).toBe('-21070.00');
    expect(output.trace.map((line) => line.lineCode)).toContain('ROUNDING.TAX_PAYABLE.NEW');
    expect(output.trace.map((line) => line.lineCode)).toContain('ROUNDING.TAX_PAYABLE.OLD');
  });

  it('rounds total income before applying slabs', () => {
    const output = computeTaxCase(
      syntheticRequest({
        rules: bundleWith([policy({ targetStage: 'TOTAL_INCOME', unit: '1000' })]),
      }),
    );
    expect(output.selectedRegimeCode).toBe('NEW');
    expect(output.totalIncome).toBe('1173000.00');
    expect(output.normalRateTax).toBe('75950.00');
    expect(output.cess).toBe('3038.00');
    expect(output.trace.map((line) => line.lineCode)).toContain('ROUNDING.TOTAL_INCOME.NEW');
  });

  it('rounds the refund or payable stage after credits', () => {
    const output = computeTaxCase(
      syntheticRequest({
        rules: bundleWith([policy({ targetStage: 'REFUND_OR_PAYABLE', unit: '100' })]),
      }),
    );
    expect(output.netPayableOrRefund).toBe('-21100.00');
    expect(output.trace.map((line) => line.lineCode)).toContain('ROUNDING.REFUND_OR_PAYABLE');
  });

  it('rounds the interest base before month counting', () => {
    const rules = syntheticBundle({
      'INTEREST.PROVISIONS': [lateFiling('0.01')],
      'ROUNDING.POLICIES': [policy({ targetStage: 'INTEREST_BASE', unit: '100' })],
    });
    const output = computeTaxCase(syntheticRequest({ input: datedInput('2026-10-15'), rules }));
    // 78925.60 rounds to a 78900 base; 78900 x 1% x 3 months = 2367.00.
    expect(output.interest.status).toBe('COMPUTED');
    expect(output.interest.total).toBe('2367.00');
    expect(output.trace.map((line) => line.lineCode)).toContain('ROUNDING.INTEREST_BASE.S234A');
  });

  it('does not apply an unapproved policy in preview mode', () => {
    const output = computeTaxCase(
      syntheticRequest({
        mode: 'PREVIEW',
        rules: bundleWith([policy({ caApproval: { ...APPROVAL, status: 'PENDING' } })]),
      }),
    );
    expect(output.disclaimer).toBe('NOT A TAX RESULT');
    expect(output.grossTaxLiability).toBe('78925.60');
    expect(output.warnings.map((warning) => warning.code)).toContain(
      'PREVIEW_ROUNDING_POLICY_NOT_APPROVED',
    );
  });

  it('is deterministic for identical release and snapshot', () => {
    const request = syntheticRequest({ rules: bundleWith([policy()]) });
    expect(computeTaxCase(request)).toEqual(computeTaxCase(request));
  });

  it('shows the policy and approval in the rounding trace', () => {
    const { trace } = testContext();
    const parsed = read(bundleWith([policy()])).policies;
    roundAtStage({
      policies: parsed,
      stage: 'TAX_PAYABLE',
      amount: parseMoney('78925.60'),
      trace,
    });
    const line = trace.build().find((candidate) => candidate.lineCode === 'ROUNDING.TAX_PAYABLE');
    expect(line?.amount).toBe('78930.00');
    expect(line?.legalProvision).toBe('TEST-ONLY rounding (not statutory)');
    expect(line?.explanation).toContain('RP-TEST-001 v1');
    expect(line?.explanation).toContain('Synthetic CA reviewer');
  });
});

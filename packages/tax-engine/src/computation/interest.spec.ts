import { describe, expect, it } from 'vitest';
import { parseMoney } from '../money';
import { computeInterest } from './interest';
import { testContext, syntheticBundle, syntheticInput } from './test-support';
import type { RuleBundle } from '../interfaces';

const TAX = parseMoney('100000');

function withProvisions(provisions: unknown[]): RuleBundle {
  const base = syntheticBundle();
  return {
    ...base,
    parameters: { ...base.parameters, 'INTEREST.PROVISIONS': provisions },
  };
}

function lateFiling(rate = '0.01') {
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

function shortfall(rate = '0.01') {
  return { ...lateFiling(rate), code: 'S234B', trigger: 'TAX_SHORTFALL' };
}

function instalments(rate = '0.01') {
  return {
    ...lateFiling(rate),
    code: 'S234C',
    trigger: 'INSTALMENT_SHORTFALL',
    baseMethodology: 'GROSS_TAX',
    instalments: [
      { dueDate: '2025-06-15', cumulativePercent: '15' },
      { dueDate: '2025-09-15', cumulativePercent: '45' },
      { dueDate: '2025-12-15', cumulativePercent: '75' },
      { dueDate: '2026-03-15', cumulativePercent: '100' },
    ],
  };
}

function datedInput(due: string, filing: string, credits = syntheticInput().credits) {
  const base = syntheticInput();
  return syntheticInput({
    facts: [
      {
        id: '00000000-0000-4000-8000-0000000000b1',
        caseId: base.case.id,
        factCode: 'ITR_DUE_DATE',
        value: due,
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
    credits,
  });
}

function run(bundle: RuleBundle, input = datedInput('2026-07-31', '2026-10-15'), preview = false) {
  const { reader, trace, issues } = testContext(bundle);
  const result = computeInterest({
    input,
    taxBeforeInterest: TAX,
    reader,
    trace,
    issues,
    preview,
  });
  return { result, issues, trace };
}

describe('interest', () => {
  it('never reports a silent zero when the release has no interest rule', () => {
    const base = syntheticBundle();
    const parameters = { ...base.parameters };
    const parameterSources = { ...(base.parameterSources ?? {}) };
    delete parameters['INTEREST.PROVISIONS'];
    delete parameterSources['INTEREST.PROVISIONS'];
    const { result, issues, trace } = run({ ...base, parameters, parameterSources });

    expect(result.status).toBe('MISSING_RULE');
    expect(result.total).toBeUndefined();
    expect(issues.list().map((issue) => issue.code)).toContain('INTEREST_RULE_MISSING');
    expect(trace.build()[0]?.method).toContain('no interest instruction');
  });

  it('reports missing facts instead of assuming dates', () => {
    const input = syntheticInput({ facts: [] });
    const { result, issues } = run(syntheticBundle(), input);
    expect(result.status).toBe('MISSING_FACTS');
    expect(result.total).toBeUndefined();
    expect(issues.list().map((issue) => issue.code)).toContain('INTEREST_FACT_MISSING');
  });

  it('computes late-filing interest from the snapshot dates', () => {
    const { result, issues } = run(
      withProvisions([lateFiling()]),
      datedInput('2026-07-31', '2026-10-15', []),
    );
    const component = result.components[0];

    expect(issues.hasBlockers()).toBe(false);
    expect(result.status).toBe('COMPUTED');
    expect(result.total?.toFixed(2)).toBe('3000.00');
    expect(component?.status).toBe('COMPUTED');
    expect(component?.months).toBe(3);
    expect(component?.baseAmount).toBe('100000.00');
  });

  it('computes zero when the return was filed by the due date', () => {
    const { result } = run(withProvisions([lateFiling()]), datedInput('2026-07-31', '2026-07-31'));
    expect(result.status).toBe('COMPUTED');
    expect(result.total?.toFixed(2)).toBe('0.00');
    expect(result.components[0]?.status).toBe('COMPUTED_ZERO');
  });

  it('derives the shortfall base from dated advance-tax payments', () => {
    const input = datedInput('2026-07-31', '2026-10-15', [
      {
        id: '00000000-0000-4000-8000-0000000000t1',
        creditType: 'TDS',
        amountClaimed: '10000.00',
        paymentDate: '2026-05-01',
        details: {},
      },
      {
        id: '00000000-0000-4000-8000-0000000000t2',
        creditType: 'ADVANCE_TAX',
        amountClaimed: '20000.00',
        paymentDate: '2026-06-15',
        details: {},
      },
    ]);
    const { result } = run(withProvisions([shortfall()]), input);
    expect(result.total?.toFixed(2)).toBe('2100.00');
    expect(result.components[0]?.baseAmount).toBe('70000.00');
  });

  it('computes instalment shortfalls up to each due date, counting months to filing', () => {
    const input = datedInput('2026-07-31', '2026-10-15', [
      {
        id: '00000000-0000-4000-8000-0000000000t3',
        creditType: 'ADVANCE_TAX',
        amountClaimed: '30000.00',
        paymentDate: '2025-09-01',
        details: {},
      },
    ]);
    const { result } = run(withProvisions([instalments()]), input);
    // Tax 100000: 15% = 15000 due Jun-15 (16 months unpaid), 45% = 45000 due
    // Sep-15 less the 30000 paid Sep-1 (15000 short, 13 months), 75% due Dec-15
    // (45000 short, 10 months) and 100% due Mar-15 (70000 short, 7 months).
    // 15000*16 + 15000*13 + 45000*10 + 70000*7 = 1375000 x 1% = 13750.
    expect(result.total?.toFixed(2)).toBe('13750.00');
    expect(result.components[0]?.status).toBe('COMPUTED');
  });

  it('blocks when an advance-tax payment has no date', () => {
    const input = datedInput('2026-07-31', '2026-10-15', [
      {
        id: '00000000-0000-4000-8000-0000000000t4',
        creditType: 'ADVANCE_TAX',
        amountClaimed: '20000.00',
        details: {},
      },
    ]);
    const { result, issues } = run(withProvisions([shortfall()]), input);
    expect(result.status).toBe('MISSING_FACTS');
    expect(issues.list().map((issue) => issue.code)).toContain('INTEREST_FACT_MISSING');
  });

  it('keeps a partial result without asserting a total', () => {
    const grossLateFiling = {
      ...lateFiling(),
      code: 'S234F',
      baseMethodology: 'GROSS_TAX',
    };
    const input = datedInput('2026-07-31', '2026-10-15', [
      {
        id: '00000000-0000-4000-8000-0000000000t5',
        creditType: 'ADVANCE_TAX',
        amountClaimed: '20000.00',
        details: {},
      },
    ]);
    const { result } = run(withProvisions([grossLateFiling, shortfall()]), input);

    expect(result.status).toBe('MISSING_FACTS');
    expect(result.total).toBeUndefined();
    expect(result.components.map((component) => component.status)).toEqual([
      'COMPUTED',
      'MISSING_FACTS',
    ]);
    expect(result.components[0]?.amount).toBe('3000.00');
    expect(result.components[1]?.amount).toBeUndefined();
  });

  it('records a preview-only uncomputed interest as a warning, never a zero', () => {
    const { result, issues, trace } = run(syntheticBundle(), syntheticInput({ facts: [] }), true);

    expect(result.status).toBe('MISSING_FACTS');
    expect(result.total).toBeUndefined();
    const recorded = issues.list();
    expect(recorded.every((issue) => issue.severity !== 'BLOCKER')).toBe(true);
    expect(recorded.map((issue) => issue.code)).toContain('PREVIEW_INTEREST_FACT_MISSING');
    expect(trace.build().at(-1)?.amount).toBeUndefined();
  });

  it('blocks a malformed instruction instead of computing zero', () => {
    const { result, issues } = run(
      withProvisions([{ ...lateFiling(), ratePerMonth: 'not-a-rate' }]),
    );
    expect(result.status).toBe('MISSING_RULE');
    expect(result.total).toBeUndefined();
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_INTEREST_INSTRUCTION');
  });

  it('blocks an instruction that is not effective on the case period', () => {
    const { result, issues } = run(
      withProvisions([{ ...lateFiling(), effectiveFrom: '2026-04-01' }]),
    );
    expect(result.status).toBe('MISSING_RULE');
    expect(issues.list().map((issue) => issue.code)).toContain(
      'INTEREST_INSTRUCTION_NOT_EFFECTIVE',
    );
  });

  it('does not use a wall-clock date: identical inputs give identical output', () => {
    const bundle = withProvisions([lateFiling(), shortfall()]);
    const first = run(bundle);
    const second = run(bundle);
    expect(second.result).toEqual(first.result);
    expect(second.trace.build()).toEqual(first.trace.build());
  });
});

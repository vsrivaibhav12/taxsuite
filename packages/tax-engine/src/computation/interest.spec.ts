import { describe, expect, it } from 'vitest';
import { formatDecimal } from '../money';
import { computeInterest } from './interest';
import { syntheticBundle, testContext } from './test-support';

describe('interest', () => {
  it('reports zero when the release has no interest assessment', () => {
    const { reader, trace, issues } = testContext();
    const result = computeInterest({ reader, trace, issues });
    expect(formatDecimal(result.total)).toBe('0.00');
    expect(trace.build()[0]?.method).toContain('no interest assessment');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('computes an explicit released assessment', () => {
    const base = syntheticBundle();
    const parameters = {
      ...base.parameters,
      'INTEREST.ASSESSMENTS': [
        { code: '234B', base: '100000', rate_per_month: '0.01', months: '3' },
      ],
    };
    const parameterSources = {
      ...(base.parameterSources ?? {}),
      'INTEREST.ASSESSMENTS': {
        legalProvision: 'TEST-ONLY 234B (not statutory)',
        sourceId: 'SYNTHETIC',
        effectiveFrom: '2025-04-01',
        effectiveTo: '2026-03-31',
        description: 'Synthetic interest assessment.',
      },
    };
    const { reader, trace, issues } = testContext({ ...base, parameters, parameterSources });
    const result = computeInterest({ reader, trace, issues });
    expect(formatDecimal(result.total)).toBe('3000.00');
    expect(formatDecimal(result.byCode['234B'] ?? result.total)).toBe('3000.00');
  });

  it('blocks a malformed assessment', () => {
    const base = syntheticBundle();
    const parameters = {
      ...base.parameters,
      'INTEREST.ASSESSMENTS': [
        { code: '234B', base: '100000', rate_per_month: '0.01', months: '3.5' },
      ],
    };
    const parameterSources = {
      ...(base.parameterSources ?? {}),
      'INTEREST.ASSESSMENTS': {
        legalProvision: 'TEST-ONLY 234B (not statutory)',
        sourceId: 'SYNTHETIC',
        effectiveFrom: '2025-04-01',
        effectiveTo: '2026-03-31',
        description: 'Synthetic interest assessment.',
      },
    };
    const { reader, trace, issues } = testContext({ ...base, parameters, parameterSources });
    computeInterest({ reader, trace, issues });
    expect(issues.list().map((issue) => issue.code)).toContain('INVALID_INTEREST_ASSESSMENT');
  });
});

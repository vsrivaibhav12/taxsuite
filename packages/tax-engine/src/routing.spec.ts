import type { TaxPeriod } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import {
  assertFrameworkPeriod,
  assertReleaseMatchesCase,
  isEffectiveOn,
  parseIsoDate,
  RuleRoutingError,
  selectApprovedRelease,
  type EffectiveRuleRelease,
  validateTaxPeriod,
} from './routing';

const period: TaxPeriod = {
  id: 'period-1',
  framework: 'ACT_1961',
  periodKind: 'FINANCIAL_YEAR',
  periodCode: 'FY2025-26',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
  assessmentYearLabel: 'AY 2026-27',
};

function release(overrides: Partial<EffectiveRuleRelease> = {}): EffectiveRuleRelease {
  return {
    id: 'release-1',
    releaseCode: 'R-2025-01',
    framework: 'ACT_1961',
    periodCode: 'FY2025-26',
    effectiveFrom: '2025-04-01',
    status: 'APPROVED',
    engineCompatibility: '>=1.0.0',
    sourceManifestHash: 'a'.repeat(64),
    ...overrides,
  };
}

describe('rule routing', () => {
  it('accepts only the statutory framework/period pairing', () => {
    expect(() => assertFrameworkPeriod('ACT_1961', 'FINANCIAL_YEAR')).not.toThrow();
    expect(() => assertFrameworkPeriod('ACT_2025', 'TAX_YEAR')).not.toThrow();
    expect(() => assertFrameworkPeriod('ACT_1961', 'TAX_YEAR')).toThrowError(RuleRoutingError);
    expect(() => assertFrameworkPeriod('ACT_2025', 'FINANCIAL_YEAR')).toThrowError(
      RuleRoutingError,
    );
  });

  it('validates period dates and calendar correctness', () => {
    expect(() => validateTaxPeriod(period)).not.toThrow();
    expect(() => parseIsoDate('2025-02-29')).toThrowError(/calendar date/);
    expect(() => parseIsoDate('31-03-2026')).toThrowError(RuleRoutingError);
    expect(() =>
      validateTaxPeriod({ ...period, periodStart: '2026-04-01', periodEnd: '2025-03-31' }),
    ).toThrowError(/precede/);
  });

  it('treats effective windows as inclusive', () => {
    expect(isEffectiveOn('2025-04-01', '2025-04-01')).toBe(true);
    expect(isEffectiveOn('2026-03-31', '2025-04-01', '2026-03-31')).toBe(true);
    expect(isEffectiveOn('2026-04-01', '2025-04-01', '2026-03-31')).toBe(false);
  });

  it('selects the latest approved release deterministically', () => {
    const selected = selectApprovedRelease(
      [
        release({ releaseCode: 'R-1', effectiveFrom: '2025-04-01' }),
        release({ releaseCode: 'R-2', effectiveFrom: '2025-10-01' }),
        release({ releaseCode: 'R-3', effectiveFrom: '2025-12-01', status: 'DRAFT' }),
      ],
      { framework: 'ACT_1961', periodCode: 'FY2025-26', asOf: '2026-03-31' },
    );
    expect(selected.releaseCode).toBe('R-2');
  });

  it('fails when no approved release covers the date', () => {
    expect(() =>
      selectApprovedRelease([release({ effectiveFrom: '2026-04-01' })], {
        framework: 'ACT_1961',
        periodCode: 'FY2025-26',
        asOf: '2026-03-31',
      }),
    ).toThrowError(/No approved rule release/);
  });

  it('fails rather than choosing between releases with the same effective date', () => {
    expect(() =>
      selectApprovedRelease([release({ releaseCode: 'R-A' }), release({ releaseCode: 'R-B' })], {
        framework: 'ACT_1961',
        periodCode: 'FY2025-26',
        asOf: '2026-03-31',
      }),
    ).toThrowError(/share effectiveFrom/);
  });

  it('refuses a release from a different framework or period', () => {
    expect(() => assertReleaseMatchesCase(release(), period)).not.toThrow();
    expect(() => assertReleaseMatchesCase(release({ framework: 'ACT_2025' }), period)).toThrowError(
      RuleRoutingError,
    );
  });
});

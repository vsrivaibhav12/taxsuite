import { describe, expect, it } from 'vitest';
import { validateRuleRelease } from './release-validation';
import { compareReleases } from './versioning';
import type { RuleRelease } from './release-validation';

const SOURCE_ID = 'LAW-1961-ACT-CONSOLIDATED-FA2026';
const RULE_ID = 'ACT1961.AY2026-27.SALARY-STANDARD-DEDUCTION';
const RULE_RELEASE = 'RL-ACT1961-AY2026-27-001';
const HASH = 'a'.repeat(64);

function release(overrides: Record<string, unknown> = {}): RuleRelease {
  return {
    release_id: 'ACT1961.AY2026-27.RL-001',
    release_code: RULE_RELEASE,
    framework: 'ACT_1961',
    period_kind: 'ASSESSMENT_YEAR',
    period_code: 'AY2026-27',
    effective_from: '2025-04-01',
    effective_to: '2026-03-31',
    engine_compatibility: '^0.1.0',
    status: 'DRAFT',
    created_at: '2026-11-21T00:00:00Z',
    rule_ids: [RULE_ID],
    legal_sources: [
      {
        source_id: SOURCE_ID,
        instrument: 'Income-tax Act, 1961',
        provision: 'Section 16(ia)',
        publication_date: '2026-03-29',
        effective_from: '2025-04-01',
        effective_to: null,
        source_url: 'https://www.incometaxindia.gov.in/',
        source_sha256: HASH,
      },
    ],
    parameters: {
      'SALARY.STANDARD_DEDUCTION.OLD': {
        kind: 'DECIMAL',
        value: '50000.00',
        legal_provision: 'Section 16(ia)',
        source_id: SOURCE_ID,
        effective_from: '2025-04-01',
        effective_to: '2026-03-31',
        description: 'Standard deduction for the old regime.',
      },
    },
    review: {
      prepared_by: 'Engineering',
      prepared_at: '2026-11-21T00:00:00Z',
      approvals: [],
    },
    ...overrides,
  } as RuleRelease;
}

function approvedRelease(overrides: Record<string, unknown> = {}): RuleRelease {
  return release({
    status: 'APPROVED',
    review: {
      prepared_by: 'Engineering',
      prepared_at: '2026-11-21T00:00:00Z',
      approvals: [
        {
          role: 'CA_REVIEWER',
          reviewer: 'CA Reviewer',
          reviewed_at: '2026-11-21T00:00:00Z',
          scope: 'RELEASE',
        },
      ],
    },
    ...overrides,
  });
}

describe('rule release validation', () => {
  it('accepts an internally consistent draft', () => {
    expect(validateRuleRelease(release())).toEqual([]);
  });

  it('rejects a framework and period-kind mismatch', () => {
    const issues = validateRuleRelease(release({ period_kind: 'TAX_YEAR' }));
    expect(issues.map((issue) => issue.path)).toContain('/period_kind');
  });

  it('requires the release id to belong to its framework and period', () => {
    const issues = validateRuleRelease(release({ release_id: 'ACT2025.TY2026-27.RL-001' }));
    expect(issues.map((issue) => issue.path)).toContain('/release_id');
  });

  it('rejects a JSON number as a DECIMAL parameter', () => {
    const document = release();
    (document.parameters['SALARY.STANDARD_DEDUCTION.OLD'] as { value: unknown }).value = 50000;
    const issues = validateRuleRelease(document);
    expect(issues.some((issue) => issue.path.endsWith('/value'))).toBe(true);
  });

  it('rejects a parameter that cites a source absent from legal_sources', () => {
    const document = release();
    (document.parameters['SALARY.STANDARD_DEDUCTION.OLD'] as { source_id: string }).source_id =
      'MISSING-SOURCE';
    const issues = validateRuleRelease(document);
    expect(issues.some((issue) => issue.message.includes('not in legal_sources'))).toBe(true);
  });

  it('rejects a parameter that takes effect before the release', () => {
    const document = release();
    (
      document.parameters['SALARY.STANDARD_DEDUCTION.OLD'] as { effective_from: string }
    ).effective_from = '2025-01-01';
    const issues = validateRuleRelease(document);
    expect(issues.some((issue) => issue.message.includes('before the release'))).toBe(true);
  });

  it('refuses to release a rule that has no rule file', () => {
    const issues = validateRuleRelease(approvedRelease(), {
      ruleReleaseIds: {},
      ruleStatuses: {},
    });
    expect(issues.some((issue) => issue.message.includes('no rule file'))).toBe(true);
  });

  it('requires the rule to record the release code once approved', () => {
    const issues = validateRuleRelease(approvedRelease(), {
      ruleReleaseIds: { [RULE_ID]: 'RL-OTHER' },
      ruleStatuses: { [RULE_ID]: 'IMPLEMENTED' },
    });
    expect(issues.some((issue) => issue.message.includes('records release RL-OTHER'))).toBe(true);
  });

  it('requires an approved release to carry a CA sign-off on the release itself', () => {
    const issues = validateRuleRelease(release({ status: 'APPROVED' }));
    expect(issues.length).toBeGreaterThan(0);
  });

  it('requires released bundles to name a CA-approved golden fixture', () => {
    const issues = validateRuleRelease(release({ status: 'RELEASED' }));
    expect(issues.length).toBeGreaterThan(0);
  });

  it('checks the recorded hash against the archived source bytes', () => {
    const matching = validateRuleRelease(release(), {
      archivedSourceHashes: { [SOURCE_ID]: HASH },
    });
    expect(matching).toEqual([]);

    const mismatched = validateRuleRelease(release(), {
      archivedSourceHashes: { [SOURCE_ID]: 'b'.repeat(64) },
    });
    expect(mismatched.some((issue) => issue.path.endsWith('/source_sha256'))).toBe(true);

    const missing = validateRuleRelease(release(), { archivedSourceHashes: {} });
    expect(missing.some((issue) => issue.message.includes('not archived'))).toBe(true);
  });

  it('compares releases and flags every material change for CA review', () => {
    const before = release({ status: 'RELEASED' });
    const after = release({
      release_id: 'ACT1961.AY2026-27.RL-002',
      release_code: 'RL-ACT1961-AY2026-27-002',
      status: 'DRAFT',
      parameters: {
        ...release().parameters,
        'CESS.RATE': {
          kind: 'DECIMAL',
          value: '0.04',
          legal_provision: 'Section 2 of the Finance Act',
          source_id: SOURCE_ID,
          effective_from: '2025-04-01',
          effective_to: '2026-03-31',
          description: 'Cess rate.',
        },
      },
    });
    const comparison = compareReleases(before, after);
    expect(comparison.requiresCaReview).toBe(true);
    expect(comparison.parameters.map((change) => change.code)).toEqual(['CESS.RATE']);
    expect(comparison.parameters[0]?.kind).toBe('ADDED');
  });

  it('does not require review when only the release identifier changes', () => {
    const before = release();
    const after = release({ release_id: 'ACT1961.AY2026-27.RL-002' });
    expect(compareReleases(before, after).requiresCaReview).toBe(false);
  });
});

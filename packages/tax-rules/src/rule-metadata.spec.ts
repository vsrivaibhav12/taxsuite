import { describe, expect, it } from 'vitest';
import { validateRuleMetadata } from './rule-metadata.js';

const HASH = '0'.repeat(64);

function baseRule(): Record<string, unknown> {
  return {
    rule_id: 'ACT1961.AY2026-27.SYNTHETIC_SCHEMA_CHECK',
    rule_name: 'Synthetic schema check (not tax law)',
    subject: 'synthetic_schema_check',
    framework: 'ACT_1961',
    period_kind: 'ASSESSMENT_YEAR',
    period_code: 'AY2026-27',
    effective_from: '2026-04-01',
    effective_to: null,
    rule_release_id: 'RR-SYNTHETIC-1',
    person_categories: [],
    conditions: [],
    legal_sources: [
      {
        source_id: 'SYNTHETIC-TEST-SOURCE',
        instrument: 'Synthetic instrument (not law)',
        provision: 'Test only',
        publication_date: '2026-03-01',
        effective_from: '2026-04-01',
        effective_to: null,
        source_sha256: null,
      },
    ],
    calculation_contract: {
      function_name: 'syntheticFunction',
      inputs: ['amount'],
      outputs: ['result'],
      rounding_mode: 'ROUND_HALF_UP',
      rounding_stage: 'FINAL_ONLY',
    },
    form_sources: [],
    tests: { unit_test_ids: [], golden_fixture_ids: [] },
    status: 'DRAFT',
    review: { reviewer: null, reviewed_at: null, comments: null },
  };
}

function verifiedRule(): Record<string, unknown> {
  const rule = baseRule();
  rule['legal_sources'] = [
    {
      ...(rule['legal_sources'] as Record<string, unknown>[])[0],
      source_sha256: HASH,
    },
  ];
  rule['status'] = 'SOURCE_VERIFIED';
  return rule;
}

function reviewedRule(): Record<string, unknown> {
  const rule = verifiedRule();
  rule['status'] = 'CA_REVIEWED';
  rule['review'] = {
    reviewer: 'CA Reviewer (synthetic test)',
    reviewed_at: '2026-05-01T10:00:00Z',
    comments: null,
  };
  return rule;
}

function releasedRule(): Record<string, unknown> {
  const rule = reviewedRule();
  rule['status'] = 'RELEASED';
  rule['tests'] = {
    unit_test_ids: ['synthetic-unit-1'],
    golden_fixture_ids: ['synthetic-fixture-1'],
  };
  return rule;
}

describe('validateRuleMetadata', () => {
  it('accepts a draft with pending source hashes and no reviewer', () => {
    expect(validateRuleMetadata(baseRule())).toEqual([]);
  });

  it('accepts a reviewed rule with hashes and reviewer', () => {
    expect(validateRuleMetadata(reviewedRule())).toEqual([]);
  });

  it('accepts a released rule with tests and fixtures', () => {
    expect(validateRuleMetadata(releasedRule())).toEqual([]);
  });

  it('rejects mixing Act 1961 with a tax year', () => {
    const rule = baseRule();
    rule['period_kind'] = 'TAX_YEAR';
    rule['period_code'] = 'TY2026-27';
    rule['rule_id'] = 'ACT1961.TY2026-27.SYNTHETIC_SCHEMA_CHECK';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/period_kind',
      message: 'ACT_1961 requires period_kind ASSESSMENT_YEAR',
    });
  });

  it('rejects a rule id from the other framework', () => {
    const rule = baseRule();
    rule['rule_id'] = 'ACT2025.AY2026-27.SYNTHETIC_SCHEMA_CHECK';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/rule_id',
      message: 'rule_id must start with ACT1961.AY2026-27.',
    });
  });

  it('rejects an effective_to before effective_from', () => {
    const rule = baseRule();
    rule['effective_to'] = '2026-03-31';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/effective_to',
      message: 'effective_to must not precede effective_from',
    });
  });

  it('rejects a source that expired before the rule starts', () => {
    const rule = baseRule();
    (rule['legal_sources'] as Record<string, unknown>[])[0]!['effective_to'] = '2026-03-31';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/legal_sources/0/effective_to',
      message: 'legal source expired before the rule takes effect',
    });
  });

  it('rejects source verification without a hash', () => {
    const rule = verifiedRule();
    (rule['legal_sources'] as Record<string, unknown>[])[0]!['source_sha256'] = null;

    expect(validateRuleMetadata(rule).some((issue) => issue.path.endsWith('/source_sha256'))).toBe(
      true,
    );
  });

  it('rejects CA review without a reviewer', () => {
    const rule = reviewedRule();
    rule['review'] = { reviewer: null, reviewed_at: null, comments: null };

    expect(validateRuleMetadata(rule).some((issue) => issue.path.endsWith('/reviewer'))).toBe(true);
  });

  it('rejects release without golden fixtures', () => {
    const rule = releasedRule();
    rule['tests'] = { unit_test_ids: ['synthetic-unit-1'], golden_fixture_ids: [] };

    expect(
      validateRuleMetadata(rule).some((issue) => issue.path.endsWith('/golden_fixture_ids')),
    ).toBe(true);
  });

  it('rejects supersession without a replacement id', () => {
    const rule = releasedRule();
    rule['status'] = 'SUPERSEDED';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/',
      message: 'missing required property "superseded_by"',
    });
  });

  it('rejects an unpinned form schema release', () => {
    const rule = baseRule();
    rule['form_sources'] = [
      {
        form: 'ITR-2',
        schema_release: 'latest',
        schema_sha256: HASH,
        validation_release: 'V1.0',
      },
    ];

    expect(validateRuleMetadata(rule).some((issue) => issue.path.endsWith('/schema_release'))).toBe(
      true,
    );
  });

  it('rejects unknown properties', () => {
    const rule = baseRule();
    rule['tax_rate'] = '30%';

    expect(validateRuleMetadata(rule)).toContainEqual({
      path: '/',
      message: 'unknown property "tax_rate"',
    });
  });
});

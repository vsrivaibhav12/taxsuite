import { describe, expect, it } from 'vitest';
import {
  findPanLikeValues,
  isSafeRelativePath,
  validateFixtureManifest,
} from './fixture-manifest.js';

const HASH = '0'.repeat(64);

function draftManifest(): Record<string, unknown> {
  return {
    fixture_id: 'GOLD-AY2026-ITR-1-001',
    status: 'DRAFT',
    framework: 'ACT_1961',
    period_kind: 'ASSESSMENT_YEAR',
    period_code: 'AY2026-27',
    itr_form: 'ITR-1',
    assessee_classification: 'INDIVIDUAL_RESIDENT',
    permission: {
      internal_use_confirmed: false,
      source_list_ref: null,
      confirmed_by: null,
      confirmed_at: null,
    },
    anonymisation: {
      direct_identifiers_removed: false,
      raw_pan_present: false,
      source_refs_synthetic: false,
      mapping_ref: null,
    },
    sources: [],
    input: { path: null, sha256: null },
    releases: {
      rule_release_ids: [],
      schema_release: null,
      schema_sha256: null,
      validation_release: null,
    },
    expected: {
      computation_path: null,
      computation_sha256: null,
      explanation: null,
      itr_json_path: null,
      itr_json_sha256: null,
      validation_outcome: null,
    },
    review: { reviewer: null, reviewed_at: null, sign_off_ref: null },
  };
}

function anonymisedManifest(): Record<string, unknown> {
  const manifest = draftManifest();
  manifest['status'] = 'ANONYMISED';
  manifest['permission'] = {
    internal_use_confirmed: true,
    source_list_ref: 'restricted://case-source-list/2026',
    confirmed_by: 'CA Product Owner (synthetic test)',
    confirmed_at: '2026-11-15T09:00:00Z',
  };
  manifest['anonymisation'] = {
    direct_identifiers_removed: true,
    raw_pan_present: false,
    source_refs_synthetic: true,
    mapping_ref: 'restricted://fixture-map/GOLD-AY2026-ITR-1-001',
  };
  manifest['sources'] = [{ ref: 'sources/form16.json', kind: 'FORM_16', sha256: HASH }];
  manifest['input'] = { path: 'input.json', sha256: HASH };
  return manifest;
}

function caVerifiedManifest(): Record<string, unknown> {
  const manifest = anonymisedManifest();
  manifest['status'] = 'CA_VERIFIED';
  manifest['expected'] = {
    computation_path: 'expected/computation.json',
    computation_sha256: HASH,
    explanation: 'Synthetic explanation for schema testing only.',
    itr_json_path: null,
    itr_json_sha256: null,
    validation_outcome: null,
  };
  manifest['review'] = {
    reviewer: 'CA Reviewer (synthetic test)',
    reviewed_at: '2026-11-15T10:00:00Z',
    sign_off_ref: 'restricted://sign-off/GOLD-AY2026-ITR-1-001',
  };
  return manifest;
}

function approvedManifest(): Record<string, unknown> {
  const manifest = caVerifiedManifest();
  manifest['status'] = 'APPROVED';
  manifest['releases'] = {
    rule_release_ids: ['RR-SYNTHETIC-1'],
    schema_release: 'V1.0',
    schema_sha256: HASH,
    validation_release: 'V1.0',
  };
  manifest['expected'] = {
    ...(manifest['expected'] as Record<string, unknown>),
    itr_json_path: 'expected/return.json',
    itr_json_sha256: HASH,
    validation_outcome: 'PASS',
  };
  return manifest;
}

describe('validateFixtureManifest', () => {
  it('accepts a draft catalogue entry', () => {
    expect(validateFixtureManifest(draftManifest())).toEqual([]);
  });

  it('accepts an anonymised fixture with permission, hashes and synthetic refs', () => {
    expect(validateFixtureManifest(anonymisedManifest())).toEqual([]);
  });

  it('accepts a CA-verified fixture with computation and sign-off', () => {
    expect(validateFixtureManifest(caVerifiedManifest())).toEqual([]);
  });

  it('accepts an approved fixture with pinned releases and expected JSON', () => {
    expect(validateFixtureManifest(approvedManifest())).toEqual([]);
  });

  it('rejects anonymisation without confirmed internal-use permission', () => {
    const manifest = anonymisedManifest();
    (manifest['permission'] as Record<string, unknown>)['internal_use_confirmed'] = false;

    expect(
      validateFixtureManifest(manifest).some((issue) =>
        issue.path.endsWith('/internal_use_confirmed'),
      ),
    ).toBe(true);
  });

  it('rejects a raw PAN declaration', () => {
    const manifest = anonymisedManifest();
    (manifest['anonymisation'] as Record<string, unknown>)['raw_pan_present'] = true;

    expect(validateFixtureManifest(manifest)).toContainEqual({
      path: '/anonymisation/raw_pan_present',
      message: 'must equal false',
    });
  });

  it('rejects CA verification without reviewer sign-off', () => {
    const manifest = caVerifiedManifest();
    manifest['review'] = { reviewer: null, reviewed_at: null, sign_off_ref: null };

    expect(
      validateFixtureManifest(manifest).some((issue) => issue.path.endsWith('/review/reviewer')),
    ).toBe(true);
  });

  it('rejects approval without pinned rule releases', () => {
    const manifest = approvedManifest();
    manifest['releases'] = {
      rule_release_ids: [],
      schema_release: null,
      schema_sha256: null,
      validation_release: null,
    };

    expect(
      validateFixtureManifest(manifest).some((issue) => issue.path.endsWith('/rule_release_ids')),
    ).toBe(true);
  });

  it('rejects mixing Act 1961 with a tax year', () => {
    const manifest = draftManifest();
    manifest['period_kind'] = 'TAX_YEAR';
    manifest['period_code'] = 'TY2026-27';

    expect(validateFixtureManifest(manifest)).toContainEqual({
      path: '/period_kind',
      message: 'ACT_1961 requires period_kind ASSESSMENT_YEAR',
    });
  });

  it('rejects a fixture id from another period or form', () => {
    const manifest = draftManifest();
    manifest['fixture_id'] = 'GOLD-AY2026-ITR-2-001';

    expect(validateFixtureManifest(manifest)).toContainEqual({
      path: '/fixture_id',
      message: 'fixture_id must start with GOLD-AY2026-ITR-1-',
    });
  });
});

describe('findPanLikeValues', () => {
  it('detects PAN-shaped values', () => {
    expect(findPanLikeValues('client ABCDE1234F filed')).toEqual(['ABCDE1234F']);
  });

  it('ignores ordinary identifiers and amounts', () => {
    expect(findPanLikeValues('invoice INV-2026-0001 amount 123456789012')).toEqual([]);
  });
});

describe('isSafeRelativePath', () => {
  it('accepts nested relative paths', () => {
    expect(isSafeRelativePath('sources/form16.json')).toBe(true);
  });

  it('rejects traversal, absolute and backslash paths', () => {
    expect(isSafeRelativePath('../secret.json')).toBe(false);
    expect(isSafeRelativePath('sources/../../secret.json')).toBe(false);
    expect(isSafeRelativePath('/etc/passwd')).toBe(false);
    expect(isSafeRelativePath('sources\\form16.json')).toBe(false);
  });
});

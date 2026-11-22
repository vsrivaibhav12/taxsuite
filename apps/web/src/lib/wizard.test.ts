import { describe, expect, it } from 'vitest';
import {
  INCOME_CATEGORIES,
  WIZARD_STEPS,
  assignmentProblem,
  buildCasePayload,
  canCreateCase,
  canPrepare,
  canReview,
  incomeCategoryLabel,
  memberName,
  profileDraftFrom,
  profilePayload,
  sameProfileDraft,
  validateProfileDraft,
  type ProfileDraft,
} from './wizard';

const draft = (overrides: Partial<ProfileDraft> = {}): ProfileDraft => ({
  taxpayerCategory: 'Individual',
  residentialStatusDefault: 'Resident',
  citizenshipCountry: 'in',
  passportCountry: '',
  representativeAssessee: false,
  profileJson: { nativeState: 'KA' },
  ...overrides,
});

describe('wizard helpers', () => {
  it('declares the six documented steps in order', () => {
    expect(WIZARD_STEPS.map((step) => step.key)).toEqual([
      'client',
      'profile',
      'period',
      'setup',
      'income',
      'review',
    ]);
  });

  it('allows case creation only for preparer, administrator and partner roles', () => {
    expect(canCreateCase(['TAX_PREPARER'])).toBe(true);
    expect(canCreateCase(['ADMIN'])).toBe(true);
    expect(canCreateCase(['PARTNER'])).toBe(true);
    expect(canCreateCase(['REVIEWER'])).toBe(false);
    expect(canCreateCase(['AUDITOR'])).toBe(false);
    expect(canCreateCase(['READ_ONLY'])).toBe(false);
    expect(canCreateCase([])).toBe(false);
  });

  it('maps assignment eligibility without widening partner rights', () => {
    expect(canPrepare('TAX_PREPARER')).toBe(true);
    expect(canPrepare('ADMIN')).toBe(true);
    expect(canPrepare('PARTNER')).toBe(true);
    expect(canPrepare('REVIEWER')).toBe(false);
    expect(canReview('REVIEWER')).toBe(true);
    expect(canReview('PARTNER')).toBe(true);
    expect(canReview('TAX_PREPARER')).toBe(false);
  });

  it('resolves member names without inventing a person', () => {
    const members = [{ userId: 'u1', displayName: 'Preparer', role: 'TAX_PREPARER' as const }];
    expect(memberName(members, 'u1')).toBe('Preparer');
    expect(memberName(members, 'missing')).toBe('missing');
    expect(memberName(members, null)).toBe('Unassigned');
  });

  it('builds drafts from recorded and unrecorded profiles without losing JSON', () => {
    expect(profileDraftFrom(null)).toMatchObject({
      taxpayerCategory: '',
      citizenshipCountry: '',
      representativeAssessee: false,
      profileJson: {},
    });
    const fromRecorded = profileDraftFrom({
      clientId: 'c1',
      recorded: true,
      taxpayerCategory: 'HUF',
      residentialStatusDefault: 'Non-resident',
      citizenshipCountry: 'IN',
      passportCountry: null,
      representativeAssessee: true,
      profileJson: { nativeState: 'MH' },
    });
    expect(fromRecorded).toEqual({
      taxpayerCategory: 'HUF',
      residentialStatusDefault: 'Non-resident',
      citizenshipCountry: 'IN',
      passportCountry: '',
      representativeAssessee: true,
      profileJson: { nativeState: 'MH' },
    });
  });

  it('normalizes the full replacement payload and preserves profileJson', () => {
    expect(profilePayload(draft())).toEqual({
      taxpayerCategory: 'Individual',
      residentialStatusDefault: 'Resident',
      citizenshipCountry: 'IN',
      passportCountry: null,
      representativeAssessee: false,
      profileJson: { nativeState: 'KA' },
    });
  });

  it('rejects non-ISO country codes and over-long labels', () => {
    expect(validateProfileDraft(draft({ citizenshipCountry: 'IND' }))).toEqual({
      citizenshipCountry: 'Use the two-letter ISO country code, for example IN.',
    });
    const long = 'x'.repeat(61);
    expect(validateProfileDraft(draft({ taxpayerCategory: long }))).toHaveProperty(
      'taxpayerCategory',
    );
    expect(validateProfileDraft(draft({ passportCountry: '' }))).toEqual({});
  });

  it('detects real profile changes only', () => {
    const base = draft();
    expect(sameProfileDraft(base, draft({ citizenshipCountry: 'IN' }))).toBe(true);
    expect(sameProfileDraft(base, draft({ taxpayerCategory: 'HUF' }))).toBe(false);
  });

  it('omits unassigned preparer and reviewer from the create payload', () => {
    expect(
      buildCasePayload({
        clientId: 'c1',
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
        preparerId: null,
        reviewerId: null,
      }),
    ).toEqual({ clientId: 'c1', periodCode: 'FY2025-26', purpose: 'ORIGINAL' });
    expect(
      buildCasePayload({
        clientId: 'c1',
        periodCode: 'TY2026-27',
        purpose: 'ORIGINAL',
        preparerId: 'p1',
        reviewerId: 'r1',
      }),
    ).toEqual({
      clientId: 'c1',
      periodCode: 'TY2026-27',
      purpose: 'ORIGINAL',
      assignedPreparerId: 'p1',
      assignedReviewerId: 'r1',
    });
  });

  it('records selected income source categories as versioned case setup', () => {
    expect(
      buildCasePayload({
        clientId: 'c1',
        periodCode: 'TY2026-27',
        purpose: 'ORIGINAL',
        preparerId: null,
        reviewerId: null,
        incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'],
      }),
    ).toEqual({
      clientId: 'c1',
      periodCode: 'TY2026-27',
      purpose: 'ORIGINAL',
      caseSetup: { schemaVersion: 1, incomeSourceCategories: ['SALARY', 'HOUSE_PROPERTY'] },
    });
    expect(
      buildCasePayload({
        clientId: 'c1',
        periodCode: 'TY2026-27',
        purpose: 'ORIGINAL',
        preparerId: null,
        reviewerId: null,
        incomeSourceCategories: [],
      }),
    ).not.toHaveProperty('caseSetup');
  });

  it('refuses to build a payload before client and period exist', () => {
    expect(() =>
      buildCasePayload({
        clientId: null,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
        preparerId: null,
        reviewerId: null,
      }),
    ).toThrow(/client/i);
    expect(() =>
      buildCasePayload({
        clientId: 'c1',
        periodCode: null,
        purpose: 'ORIGINAL',
        preparerId: null,
        reviewerId: null,
      }),
    ).toThrow(/period/i);
  });

  it('blocks self-review but permits an unassigned reviewer', () => {
    expect(assignmentProblem('p1', 'p1')).toMatch(/different person/);
    expect(assignmentProblem('p1', 'r1')).toBeNull();
    expect(assignmentProblem('p1', null)).toBeNull();
    expect(assignmentProblem(null, null)).toBeNull();
  });

  it('keeps income category codes unique and labelable', () => {
    const codes = INCOME_CATEGORIES.map((category) => category.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(incomeCategoryLabel('SALARY')).toBe('Salary');
    expect(incomeCategoryLabel('UNKNOWN')).toBe('UNKNOWN');
  });
});

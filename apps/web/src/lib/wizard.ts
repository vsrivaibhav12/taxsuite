import type { components } from '@taxsuite/api-client';

export type FirmMember = components['schemas']['FirmMember'];
export type TaxpayerProfile = components['schemas']['TaxpayerProfile'];
export type TaxpayerProfileInput = components['schemas']['TaxpayerProfileInput'];
export type TaxCaseCreate = components['schemas']['TaxCaseCreate'];
export type CasePurpose = TaxCaseCreate['purpose'];
export type IncomeHead = components['schemas']['IncomeHead'];

export interface WizardStep {
  key: string;
  title: string;
  hint: string;
}

export const WIZARD_STEPS: readonly WizardStep[] = Object.freeze([
  { key: 'client', title: 'Client', hint: 'Select an existing client master or create one.' },
  {
    key: 'profile',
    title: 'Taxpayer profile',
    hint: 'Client-level reference information shared across tax periods.',
  },
  { key: 'period', title: 'Tax period', hint: 'One open period under one law framework.' },
  { key: 'setup', title: 'Case setup', hint: 'Purpose and permitted preparer/reviewer.' },
  {
    key: 'income',
    title: 'Income sources',
    hint: 'Record the categories expected on this case. No amounts are entered here.',
  },
  {
    key: 'review',
    title: 'Review and create',
    hint: 'Check every selection, then create the case.',
  },
]);

export const CASE_PURPOSES: readonly CasePurpose[] = Object.freeze([
  'ORIGINAL',
  'BELATED',
  'REVISED',
  'UPDATED',
  'RECTIFICATION',
  'REASSESSMENT',
  'OTHER',
]);

/** Case:write is held by preparers, administrators and partners only. */
export const PREPARER_ROLES: ReadonlySet<string> = new Set(['TAX_PREPARER', 'ADMIN', 'PARTNER']);
export const REVIEWER_ROLES: ReadonlySet<string> = new Set(['REVIEWER', 'PARTNER']);

export function canCreateCase(roles: readonly string[]): boolean {
  return roles.some((role) => PREPARER_ROLES.has(role));
}

export function canPrepare(role: string): boolean {
  return PREPARER_ROLES.has(role);
}

export function canReview(role: string): boolean {
  return REVIEWER_ROLES.has(role);
}

export function memberName(members: readonly FirmMember[], userId: string | null): string {
  if (!userId) return 'Unassigned';
  return members.find((member) => member.userId === userId)?.displayName ?? userId;
}

export interface IncomeCategory {
  code: IncomeHead;
  label: string;
  hint: string;
}

/**
 * Head codes accepted by the income-item API. Selecting one in the wizard only
 * records intent for the preparer; it creates no income item, amount or fact.
 */
export const INCOME_CATEGORIES: readonly IncomeCategory[] = Object.freeze([
  { code: 'SALARY', label: 'Salary', hint: 'Salary, allowances and perquisites.' },
  { code: 'HOUSE_PROPERTY', label: 'House property', hint: 'Rent and property income or loss.' },
  {
    code: 'BUSINESS_PROFESSION',
    label: 'Business or profession',
    hint: 'Business or professional receipts.',
  },
  { code: 'CAPITAL_GAINS', label: 'Capital gains', hint: 'Transfers of capital assets.' },
  { code: 'OTHER_SOURCES', label: 'Other sources', hint: 'Interest, dividends and similar.' },
  { code: 'EXEMPT', label: 'Exempt income', hint: 'Income claimed as exempt.' },
  { code: 'AGRICULTURAL', label: 'Agricultural income', hint: 'Agricultural receipts.' },
  { code: 'SPECIAL_RATE', label: 'Special-rate income', hint: 'Income taxed at a special rate.' },
  { code: 'OTHER', label: 'Other', hint: 'Anything not covered above.' },
]);

export function incomeCategoryLabel(code: string): string {
  return INCOME_CATEGORIES.find((category) => category.code === code)?.label ?? code;
}

export interface ProfileDraft {
  taxpayerCategory: string;
  residentialStatusDefault: string;
  citizenshipCountry: string;
  passportCountry: string;
  representativeAssessee: boolean;
  profileJson: Record<string, unknown>;
}

export const EMPTY_PROFILE_DRAFT: ProfileDraft = Object.freeze({
  taxpayerCategory: '',
  residentialStatusDefault: '',
  citizenshipCountry: '',
  passportCountry: '',
  representativeAssessee: false,
  profileJson: {},
});

export function profileDraftFrom(profile: TaxpayerProfile | null): ProfileDraft {
  if (!profile) return { ...EMPTY_PROFILE_DRAFT, profileJson: {} };
  return {
    taxpayerCategory: profile.taxpayerCategory ?? '',
    residentialStatusDefault: profile.residentialStatusDefault ?? '',
    citizenshipCountry: profile.citizenshipCountry ?? '',
    passportCountry: profile.passportCountry ?? '',
    representativeAssessee: profile.representativeAssessee,
    profileJson: { ...profile.profileJson },
  };
}

const COUNTRY_PATTERN = /^[A-Za-z]{2}$/;
export const COUNTRY_CODE_MESSAGE = 'Use the two-letter ISO country code, for example IN.';

function clean(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Normalized full replacement. profileJson is preserved, never rebuilt. */
export function profilePayload(draft: ProfileDraft): TaxpayerProfileInput {
  const citizenship = clean(draft.citizenshipCountry);
  const passport = clean(draft.passportCountry);
  return {
    taxpayerCategory: clean(draft.taxpayerCategory),
    residentialStatusDefault: clean(draft.residentialStatusDefault),
    citizenshipCountry: citizenship ? citizenship.toUpperCase() : null,
    passportCountry: passport ? passport.toUpperCase() : null,
    representativeAssessee: draft.representativeAssessee,
    profileJson: { ...draft.profileJson },
  };
}

export function validateProfileDraft(draft: ProfileDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const citizenship = draft.citizenshipCountry.trim();
  const passport = draft.passportCountry.trim();
  if (citizenship !== '' && !COUNTRY_PATTERN.test(citizenship)) {
    errors.citizenshipCountry = COUNTRY_CODE_MESSAGE;
  }
  if (passport !== '' && !COUNTRY_PATTERN.test(passport)) {
    errors.passportCountry = COUNTRY_CODE_MESSAGE;
  }
  if (draft.taxpayerCategory.trim().length > 60) {
    errors.taxpayerCategory = 'Keep the category to 60 characters or fewer.';
  }
  if (draft.residentialStatusDefault.trim().length > 60) {
    errors.residentialStatusDefault = 'Keep the default status to 60 characters or fewer.';
  }
  return errors;
}

export function sameProfileDraft(a: ProfileDraft, b: ProfileDraft): boolean {
  return JSON.stringify(profilePayload(a)) === JSON.stringify(profilePayload(b));
}

export interface CasePayloadSource {
  clientId: string | null;
  periodCode: string | null;
  purpose: CasePurpose;
  preparerId: string | null;
  reviewerId: string | null;
  incomeSourceCategories?: readonly IncomeHead[];
}

export function buildCasePayload(source: CasePayloadSource): TaxCaseCreate {
  if (!source.clientId) throw new Error('A client must be selected before a case can be created');
  if (!source.periodCode)
    throw new Error('A tax period must be selected before a case can be created');
  const payload: TaxCaseCreate = {
    clientId: source.clientId,
    periodCode: source.periodCode,
    purpose: source.purpose,
  };
  if (source.preparerId) payload.assignedPreparerId = source.preparerId;
  if (source.reviewerId) payload.assignedReviewerId = source.reviewerId;
  if (source.incomeSourceCategories && source.incomeSourceCategories.length > 0) {
    payload.caseSetup = {
      schemaVersion: 1,
      incomeSourceCategories: [...source.incomeSourceCategories],
    };
  }
  return payload;
}

/** Maker-checker: the same person may not hold both assignments. */
export function assignmentProblem(
  preparerId: string | null,
  reviewerId: string | null,
): string | null {
  if (preparerId && reviewerId && preparerId === reviewerId) {
    return 'The reviewer must be a different person from the preparer.';
  }
  return null;
}

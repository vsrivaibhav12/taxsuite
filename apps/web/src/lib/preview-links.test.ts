import { describe, expect, it } from 'vitest';
import { gapKind, groupIssues, linkForIssue, SECTION_LINKS } from './preview-links';

describe('linkForIssue', () => {
  it('links snapshot requirements to the schedule that resolves them', () => {
    expect(linkForIssue('SALARY_INCOME_PRESENT')).toEqual(SECTION_LINKS.income);
    expect(linkForIssue('REGIME_ELECTION_RECORDED')).toEqual(SECTION_LINKS.elections);
    expect(linkForIssue('TDS_CREDIT_PRESENT')).toEqual(SECTION_LINKS.credits);
    expect(linkForIssue('DEDUCTION_EVIDENCE')).toEqual(SECTION_LINKS.deductions);
    expect(linkForIssue('SALARY_TAXABLE_CONFIRMED')).toEqual(SECTION_LINKS.documents);
  });

  it('links engine issues and ignores the PREVIEW_ prefix', () => {
    expect(linkForIssue('SALARY_EXEMPTION_UNSUPPORTED')).toEqual(SECTION_LINKS.income);
    expect(linkForIssue('PREVIEW_FACT_NOT_CONFIRMED')).toEqual(SECTION_LINKS.documents);
    expect(linkForIssue('PREVIEW_CASE_NOT_CONFIRMED')).toEqual(SECTION_LINKS.readiness);
    expect(linkForIssue('DEDUCTION_NOT_ALLOWED')).toEqual(SECTION_LINKS.deductions);
    expect(linkForIssue('REGIME_ELECTION_CONFLICT')).toEqual(SECTION_LINKS.elections);
  });

  it('falls back to the issue path for a generic code', () => {
    expect(linkForIssue('INVALID_INPUT_AMOUNT', 'incomeItems[abc].grossAmount')).toEqual(
      SECTION_LINKS.income,
    );
    expect(linkForIssue('INVALID_INPUT_AMOUNT', 'deductions[abc].claimedAmount')).toEqual(
      SECTION_LINKS.deductions,
    );
    expect(linkForIssue('INVALID_INPUT_AMOUNT', 'credits[abc].amountClaimed')).toEqual(
      SECTION_LINKS.credits,
    );
    expect(linkForIssue('INVALID_INPUT_AMOUNT')).toBeNull();
  });

  it('links the hardening blockers and leaves loss balances without a link', () => {
    expect(linkForIssue('MULTIPLE_EMPLOYERS_UNSUPPORTED')).toEqual(SECTION_LINKS.income);
    expect(linkForIssue('SALARY_EXEMPTION_CLAIM_RECORD_ONLY')).toEqual(SECTION_LINKS.income);
    expect(linkForIssue('LOSS_BALANCES_UNSUPPORTED')).toBeNull();
    expect(gapKind('LOSS_BALANCES_UNSUPPORTED')).toBe('RULE');
  });

  it('offers no link for rule gaps, which are not preparer data', () => {
    for (const code of [
      'MISSING_RULE_PARAMETER',
      'INTEREST_UNVERIFIED',
      'PREVIEW_INTEREST_RULE_MISSING',
      'LOSSES_UNSUPPORTED',
      'CAPITAL_GAINS_UNSUPPORTED',
      'UNKNOWN_CODE',
    ]) {
      expect(linkForIssue(code)).toBeNull();
    }
  });
});

describe('gapKind and grouping', () => {
  it('separates missing, unconfirmed and rule gaps', () => {
    expect(gapKind('SALARY_INCOME_PRESENT')).toBe('MISSING');
    expect(gapKind('PREVIEW_FACT_NOT_CONFIRMED')).toBe('UNCONFIRMED');
    expect(gapKind('DEDUCTION_EVIDENCE')).toBe('UNCONFIRMED');
    expect(gapKind('INTEREST_UNVERIFIED')).toBe('RULE');
    expect(gapKind('MULTIPLE_EMPLOYERS')).toBe('OTHER');
  });

  it('groups every issue exactly once', () => {
    const issues = [
      { code: 'SALARY_INCOME_PRESENT', message: 'a' },
      { code: 'FACT_NOT_CONFIRMED', message: 'b' },
      { code: 'INTEREST_UNVERIFIED', message: 'c' },
      { code: 'MULTIPLE_EMPLOYERS', message: 'd' },
    ];
    const grouped = groupIssues(issues);
    expect(grouped.MISSING).toHaveLength(1);
    expect(grouped.UNCONFIRMED).toHaveLength(1);
    expect(grouped.RULE).toHaveLength(1);
    expect(grouped.OTHER).toHaveLength(1);
  });
});

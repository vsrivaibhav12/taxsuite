/**
 * Maps a snapshot requirement or computation issue to the workspace section a
 * preparer fixes it in, and says whether it is missing information, unconfirmed
 * information or something that is not preparer data at all (a rule gap).
 * It decides nothing about tax: unknown codes simply have no link.
 */
export interface SectionLink {
  anchor: string;
  label: string;
}

export type GapKind = 'MISSING' | 'UNCONFIRMED' | 'RULE' | 'OTHER';

export const SECTION_LINKS = {
  readiness: { anchor: 'drawer-review', label: 'Review' },
  income: { anchor: 'sheet-salary', label: 'Salary and other sources' },
  deductions: { anchor: 'sheet-deductions', label: 'Deductions' },
  credits: { anchor: 'sheet-taxes-credits', label: 'Taxes paid and TDS' },
  elections: { anchor: 'sheet-elections', label: 'Regime and elections' },
  documents: { anchor: 'drawer-ais', label: 'Documents and facts' },
  reconciliations: { anchor: 'drawer-ais', label: 'Reconciliation' },
} as const satisfies Record<string, SectionLink>;

const BY_CODE: Readonly<Record<string, keyof typeof SECTION_LINKS>> = Object.freeze({
  // Snapshot requirements.
  CONFIRMED_FACTS_PRESENT: 'documents',
  SALARY_TAXABLE_CONFIRMED: 'documents',
  INCOME_ITEMS_PRESENT: 'income',
  SALARY_INCOME_PRESENT: 'income',
  INCOME_ITEM_SOURCE: 'income',
  REGIME_ELECTION_RECORDED: 'elections',
  TDS_CREDIT_PRESENT: 'credits',
  DEDUCTION_EVIDENCE: 'deductions',
  // Engine issues.
  SALARY_EXEMPTION_UNSUPPORTED: 'income',
  SALARY_EXEMPTION_CLAIM_RECORD_ONLY: 'income',
  MULTIPLE_EMPLOYERS_UNSUPPORTED: 'income',
  MULTIPLE_EMPLOYERS: 'income',
  DUPLICATE_EMPLOYER: 'income',
  PROFESSIONAL_TAX_CAPPED: 'income',
  NEGATIVE_TAXABLE_INCOME: 'income',
  UNSUPPORTED_INCOME_HEAD: 'income',
  EXEMPT_INCOME_IGNORED: 'income',
  DEDUCTION_NOT_ALLOWED: 'deductions',
  DEDUCTION_UNSUPPORTED: 'deductions',
  DEDUCTION_EVIDENCE_UNRESOLVED: 'deductions',
  INVALID_DEDUCTION_APPROVAL: 'deductions',
  DEDUCTIONS_EXCEED_GTI: 'deductions',
  REGIME_ELECTION_UNKNOWN: 'elections',
  REGIME_ELECTION_CONFLICT: 'elections',
  REGIME_ELECTION_INELIGIBLE: 'elections',
  REGIME_ELIGIBILITY_UNRESOLVED: 'elections',
  ELECTIONS_NOT_APPLIED: 'elections',
  FACT_NOT_CONFIRMED: 'documents',
  FACT_DISPUTED: 'documents',
  FACT_REJECTED_OR_SUPERSEDED: 'documents',
  CASE_NOT_CONFIRMED: 'readiness',
});

const MISSING = new Set([
  'CONFIRMED_FACTS_PRESENT',
  'INCOME_ITEMS_PRESENT',
  'SALARY_INCOME_PRESENT',
  'REGIME_ELECTION_RECORDED',
  'TDS_CREDIT_PRESENT',
]);

const UNCONFIRMED = new Set([
  'SALARY_TAXABLE_CONFIRMED',
  'INCOME_ITEM_SOURCE',
  'DEDUCTION_EVIDENCE',
  'DEDUCTION_EVIDENCE_UNRESOLVED',
  'FACT_NOT_CONFIRMED',
  'FACT_DISPUTED',
  'FACT_REJECTED_OR_SUPERSEDED',
  'CASE_NOT_CONFIRMED',
  'REGIME_ELIGIBILITY_UNRESOLVED',
]);

/** Rule or release gaps are not preparer data and have no schedule to fix. */
function isRuleGap(code: string): boolean {
  return (
    code.startsWith('MISSING_RULE') ||
    code.startsWith('INTEREST') ||
    code === 'UNSOURCED_RULE_PARAMETER' ||
    code === 'PARAMETER_NOT_EFFECTIVE' ||
    code === 'INVALID_RULE_PARAMETER' ||
    code === 'RELEASE_NOT_APPROVED' ||
    code === 'LOSSES_UNSUPPORTED' ||
    code === 'LOSS_BALANCES_UNSUPPORTED' ||
    code === 'CAPITAL_GAINS_UNSUPPORTED'
  );
}

function stripPreview(code: string): string {
  return code.startsWith('PREVIEW_') ? code.slice('PREVIEW_'.length) : code;
}

function linkForPath(path: string | undefined): SectionLink | null {
  if (!path) return null;
  if (path.startsWith('incomeItems')) return SECTION_LINKS.income;
  if (path.startsWith('deductions')) return SECTION_LINKS.deductions;
  if (path.startsWith('credits')) return SECTION_LINKS.credits;
  if (path.startsWith('facts')) return SECTION_LINKS.documents;
  return null;
}

export function linkForIssue(code: string, path?: string): SectionLink | null {
  const base = stripPreview(code);
  const section = BY_CODE[base];
  if (section) return SECTION_LINKS[section];
  if (isRuleGap(base)) return null;
  return linkForPath(path);
}

export function gapKind(code: string): GapKind {
  const base = stripPreview(code);
  if (MISSING.has(base)) return 'MISSING';
  if (UNCONFIRMED.has(base)) return 'UNCONFIRMED';
  if (isRuleGap(base)) return 'RULE';
  return 'OTHER';
}

export const GAP_LABELS: Readonly<Record<GapKind, string>> = Object.freeze({
  MISSING: 'Missing information',
  UNCONFIRMED: 'Unconfirmed information',
  RULE: 'Rule or release gap (not preparer data)',
  OTHER: 'Other',
});

export interface PreviewIssue {
  code: string;
  message: string;
  severity?: string;
  path?: string;
}

export interface GroupedIssues {
  MISSING: PreviewIssue[];
  UNCONFIRMED: PreviewIssue[];
  RULE: PreviewIssue[];
  OTHER: PreviewIssue[];
}

export function groupIssues(issues: readonly PreviewIssue[]): GroupedIssues {
  const grouped: GroupedIssues = { MISSING: [], UNCONFIRMED: [], RULE: [], OTHER: [] };
  for (const issue of issues) grouped[gapKind(issue.code)].push(issue);
  return grouped;
}

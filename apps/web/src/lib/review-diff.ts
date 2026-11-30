import type { components } from '@taxsuite/api-client';

type CalculationRun = components['schemas']['CalculationRun'];

/**
 * "Changes since last review" (item 16). The baseline is the newest earlier run that a reviewer
 * approved, not simply the previous autosave, so a partner sees only what moved since their own
 * sign-off. Pure and read-only: it reads stored run output and never recomputes tax (R6).
 */
export interface AmountChange {
  key: string;
  label: string;
  before: string | null;
  after: string | null;
  /** Trace line code that explains the figure, when one exists. */
  traceLineCode?: string;
}

export interface IssueChange {
  code: string;
  message: string;
  change: 'ADDED' | 'REMOVED';
}

export interface ReviewDiff {
  baselineRunId: string;
  baselineRunSequence: number;
  currentRunId: string;
  currentRunSequence: number;
  /** The reviewer's decision on the baseline is no longer in force when a later run exists. */
  baselineApprovalInvalidated: boolean;
  amounts: AmountChange[];
  heads: AmountChange[];
  issues: IssueChange[];
  /** Same inputs, release and output: nothing for the reviewer to re-read. */
  unchanged: boolean;
}

const HEADLINE: ReadonlyArray<[string, string, string?]> = [
  ['grossTotalIncome', 'Gross total income', 'GTI'],
  ['deductionsAllowed', 'Deductions allowed'],
  ['totalIncome', 'Total income', 'TOTAL_INCOME'],
  ['normalRateTax', 'Tax at slab rates'],
  ['specialRateTax', 'Tax at special rates'],
  ['rebate', 'Rebate (s.87A)', 'REBATE'],
  ['surcharge', 'Surcharge', 'SURCHARGE'],
  ['cess', 'Cess', 'CESS'],
  ['grossTaxLiability', 'Gross tax liability', 'TAX.GROSS_LIABILITY'],
  ['taxCreditsAllowed', 'Credits allowed'],
  ['netPayableOrRefund', 'Net payable / refund', 'PAYABLE.OR_REFUND'],
];

/** The newest run before `current` that carries an APPROVED decision. */
export function lastReviewedRun(
  runs: readonly CalculationRun[],
  current: CalculationRun,
): CalculationRun | null {
  const earlier = runs
    .filter((run) => run.runSequence < current.runSequence && run.output)
    .sort((a, b) => b.runSequence - a.runSequence);
  return (
    earlier.find((run) => run.approvals.some((entry) => entry.decision === 'APPROVED')) ?? null
  );
}

export function diffAgainstLastReview(
  runs: readonly CalculationRun[],
  current: CalculationRun | null,
): ReviewDiff | null {
  if (!current?.output) return null;
  const baseline = lastReviewedRun(runs, current);
  if (!baseline?.output) return null;
  return diffRuns(baseline, current);
}

export function diffRuns(baseline: CalculationRun, current: CalculationRun): ReviewDiff | null {
  const before = baseline.output;
  const after = current.output;
  if (!before || !after) return null;

  const amounts: AmountChange[] = [];
  for (const [key, label, traceLineCode] of HEADLINE) {
    const was = (before as unknown as Record<string, string | undefined>)[key] ?? null;
    const now = (after as unknown as Record<string, string | undefined>)[key] ?? null;
    if (was !== now) {
      amounts.push({
        key,
        label,
        before: was,
        after: now,
        ...(traceLineCode ? { traceLineCode } : {}),
      });
    }
  }
  if (
    before.interest.status !== after.interest.status ||
    before.interest.total !== after.interest.total
  ) {
    amounts.push({
      key: 'interest',
      label: 'Interest',
      before: before.interest.total ?? `(${before.interest.status})`,
      after: after.interest.total ?? `(${after.interest.status})`,
      traceLineCode: 'INTEREST.TOTAL',
    });
  }

  const heads: AmountChange[] = [];
  const headCodes = new Set([
    ...Object.keys(before.incomeByHead),
    ...Object.keys(after.incomeByHead),
  ]);
  for (const code of [...headCodes].sort()) {
    const was = before.incomeByHead[code] ?? null;
    const now = after.incomeByHead[code] ?? null;
    if (was !== now) heads.push({ key: code, label: code, before: was, after: now });
  }

  const issueKey = (item: { code: string; message: string }) => `${item.code}|${item.message}`;
  const beforeIssues = new Map(before.warnings.map((item) => [issueKey(item), item]));
  const afterIssues = new Map(after.warnings.map((item) => [issueKey(item), item]));
  const issues: IssueChange[] = [];
  for (const [key, item] of afterIssues) {
    if (!beforeIssues.has(key))
      issues.push({ code: item.code, message: item.message, change: 'ADDED' });
  }
  for (const [key, item] of beforeIssues) {
    if (!afterIssues.has(key))
      issues.push({ code: item.code, message: item.message, change: 'REMOVED' });
  }

  return {
    baselineRunId: baseline.id,
    baselineRunSequence: baseline.runSequence,
    currentRunId: current.id,
    currentRunSequence: current.runSequence,
    baselineApprovalInvalidated: current.id !== baseline.id,
    amounts,
    heads,
    issues,
    unchanged:
      amounts.length === 0 &&
      heads.length === 0 &&
      issues.length === 0 &&
      baseline.outputSha256 === current.outputSha256,
  };
}

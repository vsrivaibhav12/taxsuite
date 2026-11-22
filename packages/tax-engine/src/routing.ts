import type {
  ISODate,
  LawFramework,
  PeriodKind,
  RuleReleaseRef,
  TaxPeriod,
} from '@taxsuite/domain';

export type RuleReleaseStatus = 'DRAFT' | 'APPROVED' | 'RELEASED' | 'SUPERSEDED' | 'WITHDRAWN';

export interface EffectiveRuleRelease extends Omit<RuleReleaseRef, 'status'> {
  periodCode: string;
  effectiveFrom: ISODate;
  effectiveTo?: ISODate;
  status: RuleReleaseStatus;
}

export interface ReleaseQuery {
  framework: LawFramework;
  periodCode: string;
  /** The date on which the rule must be effective, normally the period end. */
  asOf: ISODate;
}

export class RuleRoutingError extends Error {
  constructor(
    readonly code:
      | 'INVALID_DATE'
      | 'INVALID_PERIOD'
      | 'FRAMEWORK_PERIOD_MISMATCH'
      | 'NO_APPROVED_RELEASE'
      | 'AMBIGUOUS_RELEASE',
    message: string,
  ) {
    super(message);
    this.name = 'RuleRoutingError';
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoDate(value: string, field = 'date'): Date {
  if (!ISO_DATE.test(value)) {
    throw new RuleRoutingError('INVALID_DATE', `${field} must be YYYY-MM-DD, got ${value}`);
  }
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RuleRoutingError('INVALID_DATE', `${field} is not a calendar date: ${value}`);
  }
  return date;
}

/**
 * Act 1961 cases are expressed by financial year; Act 2025 cases by tax year.
 * Mixing them is prohibited (R3).
 */
export function assertFrameworkPeriod(framework: LawFramework, periodKind: PeriodKind): void {
  const valid =
    (framework === 'ACT_1961' && periodKind === 'FINANCIAL_YEAR') ||
    (framework === 'ACT_2025' && periodKind === 'TAX_YEAR');
  if (!valid) {
    throw new RuleRoutingError(
      'FRAMEWORK_PERIOD_MISMATCH',
      `${framework} cannot be paired with ${periodKind}`,
    );
  }
}

export function validateTaxPeriod(period: TaxPeriod): void {
  assertFrameworkPeriod(period.framework, period.periodKind);
  const start = parseIsoDate(period.periodStart, 'periodStart');
  const end = parseIsoDate(period.periodEnd, 'periodEnd');
  if (end < start) {
    throw new RuleRoutingError('INVALID_PERIOD', 'periodEnd must not precede periodStart');
  }
  if (!period.periodCode.trim()) {
    throw new RuleRoutingError('INVALID_PERIOD', 'periodCode is required');
  }
}

export function isEffectiveOn(asOf: ISODate, from: ISODate, to?: ISODate): boolean {
  const date = parseIsoDate(asOf, 'asOf').getTime();
  const start = parseIsoDate(from, 'from').getTime();
  const end = to === undefined ? Number.POSITIVE_INFINITY : parseIsoDate(to, 'to').getTime();
  return date >= start && date <= end;
}

/**
 * Selects the single approved release for a framework, period and date.
 * A release that has been RELEASED is treated as approved: releasing is the
 * final approval step under R7, and it never reverts to APPROVED.
 * Ordering is deterministic: latest effectiveFrom wins; equal effective dates
 * are an ambiguity and fail instead of picking arbitrarily.
 */
export function selectApprovedRelease(
  releases: readonly EffectiveRuleRelease[],
  query: ReleaseQuery,
): EffectiveRuleRelease {
  const asOf = parseIsoDate(query.asOf, 'asOf');

  const candidates = releases
    .filter(
      (release) =>
        (release.status === 'APPROVED' || release.status === 'RELEASED') &&
        release.framework === query.framework &&
        release.periodCode === query.periodCode &&
        parseIsoDate(release.effectiveFrom, 'effectiveFrom') <= asOf &&
        (release.effectiveTo === undefined ||
          asOf <= parseIsoDate(release.effectiveTo, 'effectiveTo')),
    )
    .sort((left, right) => {
      const byDate = right.effectiveFrom.localeCompare(left.effectiveFrom);
      return byDate !== 0 ? byDate : left.releaseCode.localeCompare(right.releaseCode);
    });

  const selected = candidates[0];
  if (!selected) {
    throw new RuleRoutingError(
      'NO_APPROVED_RELEASE',
      `No approved rule release for ${query.framework} ${query.periodCode} on ${query.asOf}`,
    );
  }

  const runnerUp = candidates[1];
  if (runnerUp && runnerUp.effectiveFrom === selected.effectiveFrom) {
    throw new RuleRoutingError(
      'AMBIGUOUS_RELEASE',
      `Releases ${selected.releaseCode} and ${runnerUp.releaseCode} share effectiveFrom ${selected.effectiveFrom}`,
    );
  }

  return selected;
}

export function assertReleaseMatchesCase(
  release: Pick<EffectiveRuleRelease, 'framework' | 'periodCode'>,
  period: Pick<TaxPeriod, 'framework' | 'periodCode'>,
): void {
  if (release.framework !== period.framework || release.periodCode !== period.periodCode) {
    throw new RuleRoutingError(
      'FRAMEWORK_PERIOD_MISMATCH',
      `Release ${release.framework}/${release.periodCode} does not match case ${period.framework}/${period.periodCode}`,
    );
  }
}

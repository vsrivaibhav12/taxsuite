import type { DeductionClaim, TaxCaseInput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

export type AgeCategory = 'GENERAL' | 'SENIOR' | 'SUPER_SENIOR';

export interface DeductionHandlerContext {
  input: TaxCaseInput;
  regime: string;
  ageCategory: AgeCategory;
  bankInterest: Decimal;
  seniorDepositInterest: Decimal;
  grossTotalIncome: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}

export interface HandlerResult {
  claimed: Decimal;
  allowed: Decimal;
  method: string;
  explanation: string;
  sourceFactIds: string[];
}

export function isComplexDeduction(code: string): boolean {
  return (
    code === '80D' || code === '80CCD2' || code === '80TTB' || code === '80E' || code === '80G'
  );
}

export function computeComplexDeduction(
  code: string,
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult | undefined {
  switch (code) {
    case '80D':
      return handle80D(claims, totalClaimed, ctx);
    case '80CCD2':
      return handle80CCD2(claims, totalClaimed, ctx);
    case '80TTB':
      return handle80TTB(claims, totalClaimed, ctx);
    case '80E':
      return handle80E(claims, totalClaimed, ctx);
    case '80G':
      return handle80G(claims, totalClaimed, ctx);
    default:
      return undefined;
  }
}

function sumDetails(claims: DeductionClaim[], fields: string[], issues: IssueCollector): Decimal {
  let total = parseMoney('0');
  for (const claim of claims) {
    for (const field of fields) {
      const raw = claim.details[field];
      if (raw === undefined || raw === null) continue;
      if (typeof raw !== 'string') {
        issues.blocker(
          'INVALID_DEDUCTION_DETAIL',
          `deduction ${claim.provisionCode} detail ${field} must be a decimal string`,
          `deductions[${claim.id}].details.${field}`,
        );
        continue;
      }
      total = total.plus(safeMoney(raw, `deductions[${claim.id}].details.${field}`, issues));
    }
  }
  return total;
}

function booleanDetail(claim: DeductionClaim, field: string): boolean {
  return claim.details[field] === true;
}

function stringDetail(claim: DeductionClaim, field: string): string | undefined {
  const value = claim.details[field];
  return typeof value === 'string' ? value.trim() : undefined;
}

function minPositive(first: Decimal, ...rest: Decimal[]): Decimal {
  let result = first;
  for (const value of rest) {
    if (value.lessThan(result)) result = value;
  }
  return result.isNegative() ? parseMoney('0') : result;
}

function handle80D(
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult {
  const { reader, issues } = ctx;
  const selfFamilyPremium = sumDetails(claims, ['selfFamilyPremium'], issues);
  const parentsPremium = sumDetails(claims, ['parentsPremium'], issues);
  const preventiveCheckup = sumDetails(claims, ['preventiveCheckup'], issues);
  const anySelfFamilySenior =
    ctx.ageCategory !== 'GENERAL' ||
    claims.some((claim) => booleanDetail(claim, 'selfFamilySenior'));
  const parentsSenior = claims.some((claim) => booleanDetail(claim, 'parentsSenior'));

  const selfCap = parseMoney(
    reader.decimal(
      anySelfFamilySenior
        ? 'DEDUCTION.80D.SELF_FAMILY.SENIOR_CAP'
        : 'DEDUCTION.80D.SELF_FAMILY.CAP',
    ),
  );
  const parentCap = parseMoney(
    reader.decimal(
      parentsSenior ? 'DEDUCTION.80D.PARENTS.SENIOR_CAP' : 'DEDUCTION.80D.PARENTS.CAP',
    ),
  );
  const preventiveCap = parseMoney(reader.decimal('DEDUCTION.80D.PREVENTIVE.CAP'));

  // When details are absent, treat the total claim as self/family premium so
  // existing simple 80D claims continue to behave under the non-senior cap.
  const hasDetails = claims.some(
    (claim) =>
      claim.details.selfFamilyPremium !== undefined ||
      claim.details.parentsPremium !== undefined ||
      claim.details.preventiveCheckup !== undefined,
  );
  const effectiveSelfFamily = hasDetails ? selfFamilyPremium : totalClaimed;
  const effectivePreventive = hasDetails
    ? minPositive(preventiveCheckup, preventiveCap)
    : parseMoney('0');

  const selfFamilyPlusPreventive = effectiveSelfFamily.plus(effectivePreventive);
  const allowedSelf = minPositive(selfFamilyPlusPreventive, selfCap);
  // Preventive check-up uses only the room the premium leaves under the self/family cap; the
  // rest flows to the parents' limit.
  const selfRoom = minPositive(selfCap.minus(minPositive(effectiveSelfFamily, selfCap)), selfCap);
  const preventiveUsedForSelf = minPositive(effectivePreventive, selfRoom);
  const remainingPreventive = effectivePreventive.minus(preventiveUsedForSelf);
  const allowedParents = minPositive(parentsPremium.plus(remainingPreventive), parentCap);
  const allowed = minPositive(
    allowedSelf.plus(allowedParents),
    preventiveCap.plus(selfCap).plus(parentCap),
  );

  if (allowedSelf.equals(selfCap) || allowedParents.equals(parentCap)) {
    issues.warning(
      '80D_CAP_APPLIED',
      `80D deduction was capped at the released limit (self/family ${formatDecimal(selfCap)}, parents ${formatDecimal(parentCap)})`,
    );
  }

  return {
    claimed: totalClaimed,
    allowed,
    method:
      'min(self/family premium + preventive check-up, self/family cap) + min(parents premium + remaining preventive, parents cap)',
    explanation: `Self/family ${formatDecimal(effectiveSelfFamily)} (senior=${anySelfFamilySenior}), parents ${formatDecimal(parentsPremium)} (senior=${parentsSenior}), preventive ${formatDecimal(effectivePreventive)}. Allowed ${formatDecimal(allowed)}.`,
    sourceFactIds: claims.map((claim) => claim.id),
  };
}

function handle80CCD2(
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult {
  const { reader, issues } = ctx;
  let basicAndDa = parseMoney('0');
  let employerType: string | undefined;
  for (const claim of claims) {
    const rawBasic = claim.details['basicAndDaAmount'];
    if (rawBasic !== undefined && rawBasic !== null) {
      if (typeof rawBasic !== 'string') {
        issues.blocker(
          'INVALID_DEDUCTION_DETAIL',
          `deduction ${claim.provisionCode} basicAndDaAmount must be a decimal string`,
          `deductions[${claim.id}].details.basicAndDaAmount`,
        );
      } else {
        basicAndDa = basicAndDa.plus(
          safeMoney(rawBasic, `deductions[${claim.id}].details.basicAndDaAmount`, issues),
        );
      }
    }
    const rawType = stringDetail(claim, 'employerType');
    if (rawType) employerType = rawType;
  }

  const normalizedType = (employerType ?? 'OTHER').toUpperCase();
  // Under the new regime every employer's contribution is limited to the 14% rate; the 10% rate
  // for non-government employers applies to the old regime only (Finance (No. 2) Act, 2024).
  const percentParam =
    normalizedType === 'GOVT' || ctx.regime === 'NEW'
      ? 'DEDUCTION.80CCD2.GOVT_LIMIT_PERCENT'
      : 'DEDUCTION.80CCD2.OTHER_LIMIT_PERCENT';
  if (basicAndDa.isZero() && totalClaimed.greaterThan(0)) {
    issues.warning(
      '80CCD2_BASIC_DA_MISSING',
      '80CCD(2) needs the Basic + DA amount to apply the percentage limit; none was supplied, so no deduction is allowed',
    );
  }
  const percent = parseMoney(reader.decimal(percentParam));
  const salaryLimit = basicAndDa.times(percent);
  const overallCap = parseMoney(reader.decimal('DEDUCTION.80CCD2.CAP'));
  const allowed = minPositive(totalClaimed, salaryLimit, overallCap);

  if (employerType === undefined) {
    issues.warning(
      '80CCD2_EMPLOYER_TYPE_MISSING',
      '80CCD(2) employer type was not supplied; the non-government percentage limit was applied',
    );
  }

  return {
    claimed: totalClaimed,
    allowed,
    method: `min(claimed, ${percentParam} of Basic+DA, DEDUCTION.80CCD2.CAP)`,
    explanation: `Employer type ${normalizedType}; Basic+DA ${formatDecimal(basicAndDa)}; salary limit ${formatDecimal(salaryLimit)}; allowed ${formatDecimal(allowed)}.`,
    sourceFactIds: claims.map((claim) => claim.id),
  };
}

function handle80TTB(
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult {
  const { reader, issues, ageCategory, seniorDepositInterest } = ctx;
  if (ageCategory === 'GENERAL') {
    issues.warning(
      '80TTB_NOT_SENIOR',
      '80TTB is available only to resident senior citizens; the claim was excluded',
    );
    return {
      claimed: totalClaimed,
      allowed: parseMoney('0'),
      method: 'age-based exclusion',
      explanation: 'Taxpayer is not a senior citizen; 80TTB is not allowed.',
      sourceFactIds: claims.map((claim) => claim.id),
    };
  }
  const cap = parseMoney(reader.decimal('DEDUCTION.80TTB.CAP'));
  const allowed = minPositive(totalClaimed, cap, seniorDepositInterest);
  return {
    claimed: totalClaimed,
    allowed,
    method: 'min(claimed, DEDUCTION.80TTB.CAP, senior-citizen deposit interest)',
    explanation: `Senior-citizen deposit interest ${formatDecimal(seniorDepositInterest)}; allowed ${formatDecimal(allowed)}.`,
    sourceFactIds: claims.map((claim) => claim.id),
  };
}

function handle80E(
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult {
  const { issues } = ctx;
  let loanYears = 0;
  for (const claim of claims) {
    const years = claim.details['loanPeriodYears'];
    if (typeof years === 'number') loanYears = Math.max(loanYears, years);
  }
  if (loanYears > 8) {
    issues.warning(
      '80E_PERIOD_EXCEEDED',
      '80E interest deduction is generally available for up to eight assessment years; one or more claims exceed that period',
    );
  }
  return {
    claimed: totalClaimed,
    allowed: totalClaimed,
    method: 'interest on education loan (no monetary cap)',
    explanation: `Education-loan interest claimed ${formatDecimal(totalClaimed)}; no statutory cap applies in this release.`,
    sourceFactIds: claims.map((claim) => claim.id),
  };
}

interface DonationCategory {
  code: string;
  deductionPercent: Decimal;
  qualifyingLimitPercent: Decimal;
  cashLimit: Decimal;
}

function read80GCategories(
  reader: RuleParameterReader,
  issues: IssueCollector,
): DonationCategory[] {
  const rows = reader.objects('DEDUCTION.80G.CATEGORIES');
  const categories: DonationCategory[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const code = row['code'];
    if (typeof code !== 'string' || code.trim() === '') {
      issues.blocker(
        'INVALID_RULE_PARAMETER',
        `DEDUCTION.80G.CATEGORIES[${i}] must declare a code`,
        `/parameters/DEDUCTION.80G.CATEGORIES/${i}`,
      );
      continue;
    }
    const deductionPercent = parseDecimalField(
      row['deductionPercent'],
      i,
      'deductionPercent',
      issues,
    );
    const qualifyingLimitPercent = parseDecimalField(
      row['qualifyingLimitPercent'],
      i,
      'qualifyingLimitPercent',
      issues,
    );
    const cashLimit = parseDecimalField(row['cashLimit'], i, 'cashLimit', issues);
    categories.push({ code, deductionPercent, qualifyingLimitPercent, cashLimit });
  }
  return categories;
}

function parseDecimalField(
  value: unknown,
  index: number,
  field: string,
  issues: IssueCollector,
): Decimal {
  if (typeof value !== 'string') {
    issues.blocker(
      'INVALID_RULE_PARAMETER',
      `DEDUCTION.80G.CATEGORIES[${index}].${field} must be a decimal string`,
      `/parameters/DEDUCTION.80G.CATEGORIES/${index}/${field}`,
    );
    return parseMoney('0');
  }
  return safeMoney(value, `/parameters/DEDUCTION.80G.CATEGORIES/${index}/${field}`, issues);
}

function handle80G(
  claims: DeductionClaim[],
  totalClaimed: Decimal,
  ctx: DeductionHandlerContext,
): HandlerResult {
  const { reader, issues, grossTotalIncome } = ctx;
  const categories = read80GCategories(reader, issues);
  const byCode = new Map(categories.map((category) => [category.code, category]));

  let allowed = parseMoney('0');
  let claimed = parseMoney('0');
  const sourceFactIds: string[] = [];

  for (const claim of claims) {
    sourceFactIds.push(claim.id);
    const categoryCode = stringDetail(claim, 'category');
    const category = categoryCode ? byCode.get(categoryCode) : undefined;
    if (!category) {
      issues.warning(
        '80G_CATEGORY_UNKNOWN',
        `80G claim ${claim.id} has no recognised donation category and was excluded`,
        `deductions[${claim.id}].details.category`,
      );
      continue;
    }

    const claimAmount = safeMoney(
      claim.claimedAmount,
      `deductions[${claim.id}].claimedAmount`,
      issues,
    );
    claimed = claimed.plus(claimAmount);

    const doneeName = stringDetail(claim, 'doneeName');
    const doneePan = stringDetail(claim, 'doneePan');
    if (!doneeName && !doneePan) {
      issues.warning(
        '80G_DONEE_EVIDENCE_MISSING',
        `80G claim ${claim.id} lacks donee evidence and was excluded`,
        `deductions[${claim.id}].details`,
      );
      continue;
    }

    const cashAmount = safeMoney(
      (claim.details['cashAmount'] as string | undefined) ?? '0',
      `deductions[${claim.id}].details.cashAmount`,
      issues,
    );
    if (cashAmount.greaterThan(category.cashLimit)) {
      issues.warning(
        '80G_CASH_LIMIT',
        `80G claim ${claim.id} has cash of ${formatDecimal(cashAmount)} above the ${formatDecimal(category.cashLimit)} limit; s.80G(5D) disallows the whole cash donation`,
        `deductions[${claim.id}].details.cashAmount`,
      );
    }
    // s.80G(5D): a cash donation above the limit is disallowed in full, not trimmed to the limit.
    const eligibleCash = cashAmount.greaterThan(category.cashLimit) ? parseMoney('0') : cashAmount;
    const nonCashAmount = claimAmount.minus(cashAmount).isNegative()
      ? parseMoney('0')
      : claimAmount.minus(cashAmount);
    const eligibleAmount = nonCashAmount.plus(eligibleCash);

    let base = eligibleAmount;
    if (category.qualifyingLimitPercent.greaterThan(parseMoney('0'))) {
      const qualifyingLimit = grossTotalIncome.times(category.qualifyingLimitPercent);
      base = minPositive(eligibleAmount, qualifyingLimit);
    }
    const categoryAllowed = base.times(category.deductionPercent);
    allowed = allowed.plus(categoryAllowed);
  }

  return {
    claimed,
    allowed,
    method: 'category-specific deduction percentage after cash limit and qualifying limit',
    explanation: `80G claims ${formatDecimal(claimed)}; allowed after category limits ${formatDecimal(allowed)}.`,
    sourceFactIds,
  };
}

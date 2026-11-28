import { engineDeductionCode, type DeductionClaim, type TaxCaseInput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';
import {
  computeComplexDeduction,
  isComplexDeduction,
  type AgeCategory,
  type DeductionHandlerContext,
} from './deduction-handlers';

export interface DeductionResult {
  totalAllowed: Decimal;
  byCode: Record<string, { claimed: Decimal; allowed: Decimal }>;
}

export interface DeductionComputationContext {
  ageCategory: AgeCategory;
  bankInterest: Decimal;
  seniorDepositInterest: Decimal;
  grossTotalIncome: Decimal;
}

const RELIEF_CODES = new Set(['SEC89']);

/**
 * Chapter VI-A deductions, driven by the allowed-code list and per-section cap
 * of the selected regime. A claim whose evidence is unsupported, or whose code
 * the regime does not allow, is excluded with a warning and remains visible in
 * the trace instead of being netted off silently.
 */
export function computeDeductions(args: {
  input: TaxCaseInput;
  regime: string;
  bankInterest: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
  context?: DeductionComputationContext;
}): DeductionResult {
  const { input, regime, bankInterest, reader, trace, issues } = args;
  const ctx = args.context ?? {
    ageCategory: 'GENERAL',
    bankInterest,
    seniorDepositInterest: parseMoney('0'),
    grossTotalIncome: parseMoney('0'),
  };
  const allowedParameter = `DEDUCTION.ALLOWED.${regime}`;
  const allowedCodes = new Set(reader.stringList(allowedParameter));

  const claimsByCode = new Map<string, DeductionClaim[]>();
  for (const claim of input.deductions) {
    const code = engineDeductionCode(claim.provisionCode);
    if (RELIEF_CODES.has(code)) continue;
    if (!allowedCodes.has(code)) {
      issues.warning(
        'DEDUCTION_NOT_ALLOWED',
        `deduction ${claim.provisionCode} is not allowed under the ${regime} regime and was excluded`,
        `deductions[${claim.id}]`,
      );
      continue;
    }
    if (claim.evidenceStatus === 'UNSUPPORTED') {
      issues.warning(
        'DEDUCTION_UNSUPPORTED',
        `deduction ${claim.provisionCode} has unsupported evidence and was excluded`,
        `deductions[${claim.id}]`,
      );
      continue;
    }
    const existing = claimsByCode.get(code) ?? [];
    existing.push(claim);
    claimsByCode.set(code, existing);
  }

  const byCode: Record<string, { claimed: Decimal; allowed: Decimal }> = {};
  let totalAllowed = parseMoney('0');

  for (const code of [...claimsByCode.keys()].sort()) {
    const claims = claimsByCode.get(code) ?? [];
    const { claimed, allowed } = computeCodeAllowance(code, claims, {
      input,
      regime,
      ageCategory: ctx.ageCategory,
      bankInterest,
      seniorDepositInterest: ctx.seniorDepositInterest,
      grossTotalIncome: ctx.grossTotalIncome,
      reader,
      trace,
      issues,
    });
    byCode[code] = { claimed, allowed };
    totalAllowed = totalAllowed.plus(allowed);

    const capParameter = `DEDUCTION.${code}.CAP`;
    const citation = reader.citation(capParameter);
    trace.add({
      lineCode: `DEDUCTIONS.${code}`,
      label: `Deduction ${code}`,
      amount: formatDecimal(allowed),
      method: isComplexDeduction(code) ? `complex ${code} rule` : `min(claimed, ${capParameter})`,
      legalProvision: citation?.legalProvision,
      ruleParameterCode: isComplexDeduction(code) ? `DEDUCTION.${code}` : capParameter,
      sourceFactIds: claims.map((claim) => claim.id),
      explanation: `Claimed ${formatDecimal(claimed)}; allowed ${formatDecimal(allowed)} under the ${regime} regime.`,
    });
  }

  const groupReduction = applyDeductionGroups(byCode, reader, trace, issues);
  totalAllowed = totalAllowed.minus(groupReduction);

  trace.add({
    lineCode: 'DEDUCTIONS.TOTAL',
    label: 'Total Chapter VI-A deductions',
    amount: formatDecimal(totalAllowed),
    method: `sum of allowed deductions under ${allowedParameter} after group caps`,
    ruleParameterCode: allowedParameter,
    sourceFactIds: input.deductions.map((claim) => claim.id),
    explanation: `Deductions allowed under the ${regime} regime after cap, evidence and group-cap checks.`,
  });

  return { totalAllowed, byCode };
}

function computeCodeAllowance(
  code: string,
  claims: DeductionClaim[],
  ctx: DeductionHandlerContext,
): { claimed: Decimal; allowed: Decimal } {
  const { reader, issues } = ctx;
  let claimed = parseMoney('0');
  for (const claim of claims) {
    const claimedAmount = safeMoney(
      claim.claimedAmount,
      `deductions[${claim.id}].claimedAmount`,
      issues,
    );
    if (claim.approvedAmount !== undefined) {
      const approved = safeMoney(
        claim.approvedAmount,
        `deductions[${claim.id}].approvedAmount`,
        issues,
      );
      if (approved.greaterThan(claimedAmount)) {
        issues.blocker(
          'INVALID_DEDUCTION_APPROVAL',
          `deduction ${claim.id} approves more than was claimed`,
          `deductions[${claim.id}]`,
        );
      }
      claimed = claimed.plus(approved);
    } else {
      claimed = claimed.plus(claimedAmount);
    }
  }

  if (isComplexDeduction(code)) {
    const result = computeComplexDeduction(code, claims, claimed, ctx);
    if (result) return { claimed: result.claimed, allowed: result.allowed };
  }

  const capParameter = `DEDUCTION.${code}.CAP`;
  const cap = parseMoney(reader.decimal(capParameter));
  const baseParameter = `DEDUCTION.${code}.BASE`;
  const base = reader.has(baseParameter) ? reader.string(baseParameter) : '';
  let limit = cap;
  if (base === 'BANK_INTEREST') {
    limit = cap.lessThan(ctx.bankInterest) ? cap : ctx.bankInterest;
  } else if (base === 'SENIOR_DEPOSIT_INTEREST') {
    limit = cap.lessThan(ctx.seniorDepositInterest) ? cap : ctx.seniorDepositInterest;
  } else if (base !== '') {
    issues.blocker(
      'INVALID_RULE_PARAMETER',
      `${baseParameter} has unsupported base ${base}`,
      `/parameters/${baseParameter}`,
    );
  }
  const allowed = claimed.lessThan(limit)
    ? claimed
    : limit.lessThan(parseMoney('0'))
      ? parseMoney('0')
      : limit;
  return { claimed, allowed };
}

interface DeductionGroup {
  groupCode: string;
  capParameter: string;
  codes: string[];
}

function readDeductionGroups(
  reader: RuleParameterReader,
  issues: IssueCollector,
): DeductionGroup[] {
  const rows = reader.objects('DEDUCTION.GROUPS');
  const groups: DeductionGroup[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const groupCode = row['groupCode'];
    const capParameter = row['capParameter'];
    const codes = row['codes'];
    if (
      typeof groupCode !== 'string' ||
      groupCode.trim() === '' ||
      typeof capParameter !== 'string' ||
      capParameter.trim() === '' ||
      !Array.isArray(codes) ||
      codes.some((item) => typeof item !== 'string')
    ) {
      issues.blocker(
        'INVALID_RULE_PARAMETER',
        `DEDUCTION.GROUPS[${i}] must declare groupCode, capParameter and a string[] codes list`,
        `/parameters/DEDUCTION.GROUPS/${i}`,
      );
      continue;
    }
    groups.push({ groupCode, capParameter, codes: codes as string[] });
  }
  return groups;
}

function applyDeductionGroups(
  byCode: Record<string, { claimed: Decimal; allowed: Decimal }>,
  reader: RuleParameterReader,
  trace: CalculationTraceBuilder,
  issues: IssueCollector,
): Decimal {
  let totalReduction = parseMoney('0');
  const groups = readDeductionGroups(reader, issues);
  for (const group of groups) {
    const cap = parseMoney(reader.decimal(group.capParameter));
    const presentCodes = group.codes.filter((code) => byCode[code] !== undefined);
    const groupAllowed = presentCodes.reduce(
      (sum, code) => sum.plus(byCode[code]!.allowed),
      parseMoney('0'),
    );
    if (groupAllowed.lessThanOrEqualTo(cap)) continue;

    let remaining = cap;
    let reduction = parseMoney('0');
    for (const code of group.codes) {
      const entry = byCode[code];
      if (!entry) continue;
      const allowed = entry.allowed.lessThan(remaining) ? entry.allowed : remaining;
      reduction = reduction.plus(entry.allowed.minus(allowed));
      entry.allowed = allowed;
      remaining = remaining.minus(allowed);
    }
    totalReduction = totalReduction.plus(reduction);

    trace.add({
      lineCode: `DEDUCTIONS.GROUP.${group.groupCode}`,
      label: `Deduction group ${group.groupCode}`,
      amount: formatDecimal(reduction),
      method: `aggregate cap ${group.capParameter} across ${group.codes.join(', ')}`,
      ruleParameterCode: group.capParameter,
      explanation: `Group allowed ${formatDecimal(groupAllowed)} exceeded cap ${formatDecimal(cap)}; reduced by ${formatDecimal(reduction)} in code order ${group.codes.join(', ')}.`,
    });
  }
  return totalReduction;
}

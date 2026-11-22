import { engineDeductionCode, type DeductionClaim, type TaxCaseInput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

export interface DeductionResult {
  totalAllowed: Decimal;
  byCode: Record<string, { claimed: Decimal; allowed: Decimal }>;
}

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
}): DeductionResult {
  const { input, regime, bankInterest, reader, trace, issues } = args;
  const allowedParameter = `DEDUCTION.ALLOWED.${regime}`;
  const allowedCodes = new Set(reader.stringList(allowedParameter));

  const claimsByCode = new Map<string, DeductionClaim[]>();
  for (const claim of input.deductions) {
    const code = engineDeductionCode(claim.provisionCode);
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

    const capParameter = `DEDUCTION.${code}.CAP`;
    const cap = parseMoney(reader.decimal(capParameter));
    const baseParameter = `DEDUCTION.${code}.BASE`;
    const base = reader.has(baseParameter) ? reader.string(baseParameter) : '';
    let limit = cap;
    if (base === 'BANK_INTEREST') {
      limit = cap.lessThan(bankInterest) ? cap : bankInterest;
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
    byCode[code] = { claimed, allowed };
    totalAllowed = totalAllowed.plus(allowed);

    const citation = reader.citation(capParameter);
    trace.add({
      lineCode: `DEDUCTIONS.${code}`,
      label: `Deduction ${code}`,
      amount: formatDecimal(allowed),
      method:
        base === 'BANK_INTEREST'
          ? `min(claimed, ${capParameter}, bank interest)`
          : `min(claimed, ${capParameter})`,
      legalProvision: citation?.legalProvision,
      ruleParameterCode: capParameter,
      sourceFactIds: claims.map((claim) => claim.id),
      explanation: `Claimed ${formatDecimal(claimed)}; allowed ${formatDecimal(allowed)} under the ${regime} regime.`,
    });
  }

  trace.add({
    lineCode: 'DEDUCTIONS.TOTAL',
    label: 'Total Chapter VI-A deductions',
    amount: formatDecimal(totalAllowed),
    method: `sum of allowed deductions under ${allowedParameter}`,
    ruleParameterCode: allowedParameter,
    sourceFactIds: input.deductions.map((claim) => claim.id),
    explanation: `Deductions allowed under the ${regime} regime after cap and evidence checks.`,
  });

  return { totalAllowed, byCode };
}

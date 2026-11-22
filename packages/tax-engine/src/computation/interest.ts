import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

export interface InterestResult {
  total: Decimal;
  byCode: Record<string, Decimal>;
}

const ZERO = parseMoney('0');
const INTEGER = /^\d+$/;

/**
 * Interest is only computed from an explicit assessment in the release: a base,
 * a monthly rate and a whole number of months derived by the approved rule.
 * Without that data the engine reports zero rather than inventing a basis.
 */
export function computeInterest(args: {
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): InterestResult {
  const { reader, trace, issues } = args;
  const parameterCode = 'INTEREST.ASSESSMENTS';
  const byCode: Record<string, Decimal> = {};

  if (!reader.has(parameterCode)) {
    trace.add({
      lineCode: 'INTEREST.TOTAL',
      label: 'Interest on tax',
      amount: formatDecimal(ZERO),
      method: 'no interest assessment in the release',
      explanation:
        'The release defines no interest assessment, so no interest has been computed. An approved interest rule is required before any liability is added.',
    });
    return { total: ZERO, byCode };
  }

  const assessments = reader.objects(parameterCode);
  let total = ZERO;
  for (const [index, assessment] of assessments.entries()) {
    const path = `/parameters/${parameterCode}[${index}]`;
    const code = assessment['code'];
    const base = assessment['base'];
    const rate = assessment['rate_per_month'];
    const months = assessment['months'];
    if (
      typeof code !== 'string' ||
      code.trim() === '' ||
      typeof base !== 'string' ||
      typeof rate !== 'string' ||
      typeof months !== 'string' ||
      !INTEGER.test(months)
    ) {
      issues.blocker(
        'INVALID_INTEREST_ASSESSMENT',
        `${parameterCode}[${index}] needs code, decimal base, decimal rate_per_month and integer months`,
        path,
      );
      continue;
    }
    const amount = safeMoney(base, `${parameterCode}[${index}].base`, issues)
      .times(safeMoney(rate, `${parameterCode}[${index}].rate_per_month`, issues))
      .times(parseMoney(months));
    if (amount.isNegative()) {
      issues.blocker('INVALID_INTEREST_ASSESSMENT', `${parameterCode}[${index}] is negative`, path);
      continue;
    }
    byCode[code] = (byCode[code] ?? ZERO).plus(amount);
    total = total.plus(amount);
    const citation = reader.citation(parameterCode);
    trace.add({
      lineCode: `INTEREST.${code}`,
      label: `Interest ${code}`,
      amount: formatDecimal(amount),
      method: `base ${formatDecimal(safeMoney(base, 'base', issues))} x ${formatDecimal(safeMoney(rate, 'rate', issues))} per month x ${months} month(s)`,
      legalProvision: citation?.legalProvision,
      ruleParameterCode: parameterCode,
      explanation: `Interest assessment ${code} supplied by the approved release.`,
    });
  }

  trace.add({
    lineCode: 'INTEREST.TOTAL',
    label: 'Interest on tax',
    amount: formatDecimal(total),
    method: 'sum of released interest assessments',
    ruleParameterCode: parameterCode,
    explanation: 'Interest added to the tax liability under the released assessment.',
  });
  return { total, byCode };
}

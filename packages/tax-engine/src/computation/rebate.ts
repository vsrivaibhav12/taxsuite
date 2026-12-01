import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';

const ZERO = parseMoney('0');

/**
 * Section 87A rebate. The rebate can never exceed the tax before rebate and is
 * sourced entirely from release parameters; a regime without rebate parameters
 * receives no rebate and the trace says so explicitly.
 */
export function computeRebate(args: {
  taxBeforeRebate: Decimal;
  /**
   * Tax at special rates, which the rebate cannot reduce. Marginal relief limits the whole tax
   * (this plus the tax before rebate) to the income above the threshold, and is taken off
   * `taxBeforeRebate` only (assumption A-075, owner-unverified).
   */
  specialRateTax?: Decimal;
  totalIncome: Decimal;
  regime: string;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
  /** Section 87A is for resident individuals; false when the taxpayer is a non-resident. */
  eligible?: boolean;
}): Decimal {
  const { taxBeforeRebate, totalIncome, regime, reader, trace, issues } = args;
  if (args.eligible === false) {
    trace.add({
      lineCode: `REBATE.${regime}`,
      label: `${regime} regime rebate`,
      amount: formatDecimal(ZERO),
      method: 'not a resident individual',
      legalProvision: 'Section 87A',
      explanation: 'The rebate under section 87A is allowed only to a resident individual.',
    });
    return ZERO;
  }
  const specialRateTax = args.specialRateTax ?? ZERO;
  const thresholdCode = `REBATE.${regime}.THRESHOLD`;

  if (!reader.has(thresholdCode)) {
    trace.add({
      lineCode: `REBATE.${regime}`,
      label: `${regime} regime rebate`,
      amount: formatDecimal(ZERO),
      method: 'no rebate parameters in the release',
      explanation: `No section 87A parameters are defined for the ${regime} regime.`,
    });
    return ZERO;
  }

  const threshold = parseMoney(reader.decimal(thresholdCode));
  const maximum = parseMoney(reader.decimal(`REBATE.${regime}.MAX_AMOUNT`));
  const marginal = reader.boolean(`REBATE.${regime}.MARGINAL_RELIEF`, false);
  for (const [code, value] of [
    [thresholdCode, threshold],
    [`REBATE.${regime}.MAX_AMOUNT`, maximum],
  ] as const) {
    if (value.isNegative()) {
      issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must not be negative`,
        `/parameters/${code}`,
      );
    }
  }

  let rebate = ZERO;
  let method: string;
  if (totalIncome.lessThanOrEqualTo(threshold)) {
    rebate = taxBeforeRebate.lessThan(maximum) ? taxBeforeRebate : maximum;
    method = 'min(tax, maximum rebate) when total income is within the threshold';
  } else if (marginal) {
    const excess = totalIncome.minus(threshold);
    const afterRelief = taxBeforeRebate.plus(specialRateTax).minus(excess);
    rebate = afterRelief.gt(0) ? afterRelief : ZERO;
    method =
      'marginal relief: total tax reduced to the income above the threshold, taken off the slab tax';
  } else {
    method = 'total income exceeds the threshold; no rebate';
  }
  if (rebate.greaterThan(taxBeforeRebate)) rebate = taxBeforeRebate;

  const citation = reader.citation(thresholdCode);
  trace.add({
    lineCode: `REBATE.${regime}`,
    label: `${regime} regime rebate`,
    amount: formatDecimal(rebate),
    method,
    legalProvision: citation?.legalProvision,
    ruleParameterCode: thresholdCode,
    explanation:
      `Total income ${formatDecimal(totalIncome)} against threshold ${formatDecimal(threshold)}; ` +
      `tax before rebate ${formatDecimal(taxBeforeRebate)}.`,
  });
  return rebate;
}

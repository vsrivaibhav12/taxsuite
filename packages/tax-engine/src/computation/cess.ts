import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';

const ZERO = parseMoney('0');

/** Health and education cess on the tax plus surcharge, at the released rate. */
export function computeCess(args: {
  taxPlusSurcharge: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): Decimal {
  const { taxPlusSurcharge, reader, trace, issues } = args;
  const parameterCode = 'CESS.RATE';
  const rate = parseMoney(reader.decimal(parameterCode));
  if (rate.isNegative()) {
    issues.blocker(
      'INVALID_RULE_PARAMETER',
      'CESS.RATE must not be negative',
      `/parameters/${parameterCode}`,
    );
  }
  const cess = taxPlusSurcharge.times(rate);
  const citation = reader.citation(parameterCode);
  trace.add({
    lineCode: 'CESS',
    label: 'Health and education cess',
    amount: formatDecimal(cess),
    method: `(tax after rebate + surcharge) x ${formatDecimal(rate)}`,
    legalProvision: citation?.legalProvision,
    ruleParameterCode: parameterCode,
    explanation: `Cess applied to tax and surcharge of ${formatDecimal(taxPlusSurcharge)}.`,
  });
  return cess.isNegative() ? ZERO : cess;
}

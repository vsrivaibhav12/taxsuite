import type { TaxCredit, TaxCaseInput, TaxCreditType } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

export interface CreditResult {
  claimed: Decimal;
  allowed: Decimal;
}

const ZERO = parseMoney('0');

/**
 * Applies confirmed TDS/TCS/advance-tax credits after the liability is known.
 * Only credit types listed by the release are applied; anything else is
 * excluded with a warning, and a reconciliation difference never changes the
 * claimed amount silently.
 */
export function applyTaxCredits(args: {
  input: TaxCaseInput;
  liabilityBeforeCredits: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): CreditResult {
  const { input, liabilityBeforeCredits, reader, trace, issues } = args;
  const allowedTypes = new Set(reader.stringList('CREDITS.APPLIED_TYPES'));
  const refundExcess = reader.boolean('CREDITS.REFUND_EXCESS', true);

  const byType = new Map<TaxCreditType, { credits: TaxCredit[]; claimed: Decimal }>();
  for (const credit of input.credits) {
    if (!allowedTypes.has(credit.creditType)) {
      issues.warning(
        'CREDIT_TYPE_NOT_APPLIED',
        `${credit.creditType} credit ${credit.id} is not applied by this release`,
        `credits[${credit.id}]`,
      );
      continue;
    }
    const claimed = safeMoney(credit.amountClaimed, `credits[${credit.id}].amountClaimed`, issues);
    if (credit.amountMatched !== undefined) {
      const matched = safeMoney(
        credit.amountMatched,
        `credits[${credit.id}].amountMatched`,
        issues,
      );
      if (!matched.equals(claimed)) {
        issues.warning(
          'CREDIT_RECONCILIATION_DIFFERENCE',
          `${credit.creditType} credit ${credit.id} was claimed at ${formatDecimal(claimed)} but matched ${formatDecimal(matched)}; the confirmed claim is used`,
          `credits[${credit.id}]`,
        );
      }
    }
    const entry = byType.get(credit.creditType) ?? { credits: [], claimed: ZERO };
    entry.credits.push(credit);
    entry.claimed = entry.claimed.plus(claimed);
    byType.set(credit.creditType, entry);
  }

  let claimed = ZERO;
  for (const [type, entry] of [...byType.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    claimed = claimed.plus(entry.claimed);
    trace.add({
      lineCode: `CREDITS.${type}`,
      label: `${type} credits`,
      amount: formatDecimal(entry.claimed),
      method: 'sum of confirmed credit amounts',
      sourceFactIds: entry.credits.map((credit) => credit.id),
      explanation: `${entry.credits.length} confirmed ${type} credit(s).`,
    });
  }

  let allowed = claimed;
  if (!refundExcess && claimed.greaterThan(liabilityBeforeCredits)) {
    allowed = liabilityBeforeCredits;
    issues.warning(
      'CREDIT_EXCESS_NOT_REFUNDED',
      `credits of ${formatDecimal(claimed)} exceed the liability; excess is not refunded by this release`,
    );
  }

  trace.add({
    lineCode: 'CREDITS.APPLIED',
    label: 'Tax credits applied',
    amount: formatDecimal(allowed),
    method: refundExcess ? 'confirmed credits' : 'min(confirmed credits, liability)',
    ruleParameterCode: 'CREDITS.APPLIED_TYPES',
    explanation: `Credits of ${formatDecimal(claimed)} claimed; ${formatDecimal(allowed)} applied against the liability.`,
  });

  return { claimed, allowed };
}

import type { TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import { taxableAmount, safeMoney } from './salary';

export interface OtherSourcesComputation {
  taxable: Decimal;
  exempt: Decimal;
  bankInterest: Decimal;
  sourceItemIds: UUID[];
}

/**
 * Bank interest and other income taxed under "Income from other sources".
 * Interest is identified by the confirmed subhead so the deduction module can
 * apply interest-specific limits without guessing from descriptions.
 */
export function computeOtherSourcesIncome(args: {
  input: TaxCaseInput;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): OtherSourcesComputation {
  const { input, trace, issues } = args;
  const items = input.incomeItems.filter((item) => item.headCode === 'OTHER_SOURCES');

  let taxable = parseMoney('0');
  let exempt = parseMoney('0');
  let bankInterest = parseMoney('0');
  const sourceItemIds: UUID[] = [];

  for (const item of items) {
    sourceItemIds.push(item.id);
    const itemTaxable = taxableAmount(item, issues);
    const itemExempt = safeMoney(item.exemptAmount, `incomeItems[${item.id}].exemptAmount`, issues);
    taxable = taxable.plus(itemTaxable);
    exempt = exempt.plus(itemExempt);
    if (isBankInterest(item.subheadCode) || item.details['isBankInterest'] === true) {
      bankInterest = bankInterest.plus(itemTaxable);
    }
  }

  trace.add({
    lineCode: 'OTHER_SOURCES.TAXABLE',
    label: 'Income from other sources',
    amount: formatDecimal(taxable),
    method: 'sum of confirmed other-source income items',
    legalProvision: 'Section 56',
    sourceFactIds: sourceItemIds,
    explanation: `Sum of ${items.length} other-source item(s); bank interest component ${formatDecimal(bankInterest)}.`,
  });

  if (exempt.gt(0)) {
    trace.add({
      lineCode: 'OTHER_SOURCES.EXEMPT',
      label: 'Exempt other-source income',
      amount: formatDecimal(exempt),
      method: 'sum of confirmed exempt amounts, excluded from taxable income',
      legalProvision: 'Section 10',
      sourceFactIds: sourceItemIds,
      explanation: 'Exempt amounts were excluded from taxable other-source income.',
    });
  }

  return { taxable, exempt, bankInterest, sourceItemIds };
}

function isBankInterest(subheadCode: string | undefined): boolean {
  if (!subheadCode) return false;
  const normalised = subheadCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return normalised === 'BANKINTEREST';
}

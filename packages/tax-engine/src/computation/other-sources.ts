import type { TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney, taxableAmount } from './salary';

export interface OtherSourcesComputation {
  taxable: Decimal;
  exempt: Decimal;
  bankInterest: Decimal;
  seniorDepositInterest: Decimal;
  /** Taxable dividend income (subhead DIVIDEND); its surcharge has a separate cap. */
  dividend: Decimal;
  familyPensionDeduction: Decimal;
  sourceItemIds: UUID[];
}

/**
 * Bank interest and other income taxed under "Income from other sources".
 * Interest is identified by the confirmed subhead so the deduction module can
 * apply interest-specific limits without guessing from descriptions. Family
 * pension and senior-citizen deposit interest are separated here because the
 * deductions that attach to them are computed against these bases, not against
 * a generic "other sources" total.
 */
export function computeOtherSourcesIncome(args: {
  input: TaxCaseInput;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
  reader?: RuleParameterReader;
}): OtherSourcesComputation {
  const { input, trace, issues, reader } = args;
  const items = input.incomeItems.filter((item) => item.headCode === 'OTHER_SOURCES');

  let taxable = parseMoney('0');
  let exempt = parseMoney('0');
  let bankInterest = parseMoney('0');
  let seniorDepositInterest = parseMoney('0');
  let dividend = parseMoney('0');
  let familyPensionGross = parseMoney('0');
  const sourceItemIds: UUID[] = [];

  for (const item of items) {
    sourceItemIds.push(item.id);
    if (isWinnings(item)) {
      // Section 115BB taxes these at a flat 30% with no deduction or allowance. That rate, its
      // interaction with the s.87A rebate, the surcharge and the ITR schedule are not modelled, so
      // slab-rate treatment would be wrong. The run stops instead of returning a plausible figure.
      issues.blocker(
        'LOTTERY_WINNINGS_UNSUPPORTED',
        `income item ${item.id} looks like winnings from a lottery, game, race or betting (s.115BB, flat 30%); that treatment is not modelled, so the run is blocked rather than taxing it at slab rates`,
        `/incomeItems/${item.id}`,
      );
    }
    const itemTaxable = taxableAmount(item, issues);
    const itemExempt = safeMoney(item.exemptAmount, `incomeItems[${item.id}].exemptAmount`, issues);
    taxable = taxable.plus(itemTaxable);
    exempt = exempt.plus(itemExempt);
    if (isFamilyPension(item.subheadCode)) {
      familyPensionGross = familyPensionGross.plus(itemTaxable);
    } else {
      if (normalizeSubhead(item.subheadCode) === 'DIVIDEND') {
        dividend = dividend.plus(itemTaxable);
      }
      if (isBankInterest(item.subheadCode) || item.details['isBankInterest'] === true) {
        bankInterest = bankInterest.plus(itemTaxable);
      }
      // s.80TTB covers interest on savings and fixed deposits alike; the handler gates on age.
      if (
        isSeniorDepositInterest(item.subheadCode) ||
        isDepositInterest(item) ||
        item.details['isSeniorCitizenDepositInterest'] === true
      ) {
        seniorDepositInterest = seniorDepositInterest.plus(itemTaxable);
      }
    }
  }

  const familyPensionDeduction = computeFamilyPensionDeduction(familyPensionGross, reader);
  taxable = taxable.minus(familyPensionDeduction);

  trace.add({
    lineCode: 'OTHER_SOURCES.TAXABLE',
    label: 'Income from other sources',
    amount: formatDecimal(taxable),
    method: 'sum of confirmed other-source income items less family-pension deduction',
    legalProvision: 'Section 56',
    sourceFactIds: sourceItemIds,
    explanation: `Sum of ${items.length} other-source item(s); bank interest ${formatDecimal(bankInterest)}; senior deposit interest ${formatDecimal(seniorDepositInterest)}; family pension deduction ${formatDecimal(familyPensionDeduction)}.`,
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

  return {
    taxable,
    exempt,
    bankInterest,
    seniorDepositInterest,
    dividend,
    familyPensionDeduction,
    sourceItemIds,
  };
}

const WINNINGS = /LOTTER|WINNING|GAMBL|BETTING|HORSERACE|CROSSWORD|ONLINEGAM/;

/** An other-source item whose subhead or declared category names lottery, game or betting winnings. */
function isWinnings(item: {
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
}): boolean {
  const category = item.details?.['sourceCategory'];
  const text = `${normalizeSubhead(item.subheadCode ?? undefined)} ${normalizeSubhead(typeof category === 'string' ? category : undefined)}`;
  return WINNINGS.test(text);
}

function normalizeSubhead(subheadCode: string | undefined): string {
  if (!subheadCode) return '';
  return subheadCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

function isBankInterest(subheadCode: string | undefined): boolean {
  return normalizeSubhead(subheadCode) === 'BANKINTEREST';
}

/** Savings-account or fixed-deposit interest, by subhead or by the declared source category. */
function isDepositInterest(item: {
  subheadCode?: string | null;
  details?: Record<string, unknown> | null;
}): boolean {
  const category = item.details?.['sourceCategory'];
  const subhead = normalizeSubhead(item.subheadCode ?? undefined);
  const declared = normalizeSubhead(typeof category === 'string' ? category : undefined);
  return (
    subhead === 'BANKINTEREST' ||
    subhead === 'FIXEDDEPOSITINTEREST' ||
    declared === 'SAVINGSACCOUNTINTEREST' ||
    declared === 'FIXEDDEPOSITINTEREST'
  );
}

function isSeniorDepositInterest(subheadCode: string | undefined): boolean {
  return normalizeSubhead(subheadCode) === 'SENIORDEPOSITINTEREST';
}

function isFamilyPension(subheadCode: string | undefined): boolean {
  return normalizeSubhead(subheadCode) === 'FAMILYPENSION';
}

function computeFamilyPensionDeduction(
  grossPension: Decimal,
  reader: RuleParameterReader | undefined,
): Decimal {
  if (grossPension.lessThanOrEqualTo(parseMoney('0'))) return parseMoney('0');
  const rate = reader
    ? parseMoney(reader.decimal('FAMILY_PENSION.DEDUCTION.RATE'))
    : parseMoney('0.3333333333');
  const cap = reader
    ? parseMoney(reader.decimal('FAMILY_PENSION.DEDUCTION.CAP'))
    : parseMoney('15000.00');
  const calculated = grossPension.times(rate);
  return calculated.lessThan(cap) ? calculated : cap;
}

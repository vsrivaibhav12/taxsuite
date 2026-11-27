import type { IncomeItem, TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

const ZERO = parseMoney('0');
const HUNDRED = parseMoney('100');

export type HousePropertyType = 'SELF_OCCUPIED' | 'LET_OUT' | 'DEEMED_LET_OUT';

const TYPES: ReadonlySet<string> = new Set(['SELF_OCCUPIED', 'LET_OUT', 'DEEMED_LET_OUT']);

export interface HousePropertyLine {
  itemId: UUID;
  propertyType: HousePropertyType;
  /** Gross annual letable value of the whole property (the item's gross amount). */
  annualLetableValue: Decimal;
  rentNotRealized: Decimal;
  localTaxes: Decimal;
  balanceAlv: Decimal;
  /** Share of the property that the assessee owns, in percent. */
  sharePercent: Decimal;
  annualValueOfPropertyOwned: Decimal;
  thirtyPercent: Decimal;
  /** Interest under s.24(b) after the regime's cap and the assessee's share. */
  interestAllowed: Decimal;
  interestClaimed: Decimal;
  /** Arrears of rent and unrealised rent received, after the 30% deduction (s.25A/25B). */
  arrearsAfterDeduction: Decimal;
  income: Decimal;
}

/** One brought-forward house property loss balance and how much of it this year's income used. */
export interface BroughtForwardLossLine {
  lossId: UUID;
  originPeriodCode: string;
  opening: Decimal;
  setOff: Decimal;
  closing: Decimal;
}

/** A brought-forward loss that is too old to set off (s.71B: eight assessment years). */
export interface LapsedLossLine {
  lossId: UUID;
  originPeriodCode: string;
  amount: Decimal;
}

export interface HousePropertyComputation {
  lines: HousePropertyLine[];
  /** Losses beyond the carry-forward limit: not set off and not carried forward. */
  lapsedLosses: LapsedLossLine[];
  /**
   * The balances behind `broughtForwardSetOff`, oldest first. The earliest loss is set off first
   * (assumption A-037); the return reports each year's loss separately.
   */
  broughtForwardLines: BroughtForwardLossLine[];
  /** Sum of the properties before any set-off; negative for a loss. */
  incomeBeforeSetOff: Decimal;
  /** Brought-forward house property loss set off against house property income (s.71B). */
  broughtForwardSetOff: Decimal;
  /** Current-year loss set off against salary and other sources (s.71(3A)). */
  lossSetOffAgainstOtherHeads: Decimal;
  /** Loss left over, to be carried forward (s.71B). */
  lossCarriedForward: Decimal;
  /** What the head adds to gross total income; negative only for the set-off loss. */
  contribution: Decimal;
  sourceItemIds: UUID[];
}

/**
 * The workspace's house property schedule stores some figures under its own names; both spellings
 * are read so an entry made on the canvas computes without a translation step.
 */
const INCOME_YEAR_CODE = /^FY(\d{4})-\d{2}$/;

/** First calendar year of an income-year code such as FY2023-24, or undefined. */
function incomeYearStart(code: string): number | undefined {
  const match = INCOME_YEAR_CODE.exec(code);
  return match ? Number(match[1]) : undefined;
}

const DETAIL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  propertyType: ['occupancyType'],
  interestOnBorrowedCapital: ['housingLoanInterest'],
  localTaxes: ['municipalTaxesPaid'],
  assesseeSharePercent: ['coOwnerSharePercent'],
};

function detailValue(item: IncomeItem, key: string): unknown {
  for (const name of [key, ...(DETAIL_ALIASES[key] ?? [])]) {
    const value = item.details[name];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function detailMoney(
  item: IncomeItem,
  key: string,
  issues: IssueCollector,
  fallback = '0',
): Decimal {
  const raw = detailValue(item, key);
  if (raw === undefined || raw === null || raw === '') return parseMoney(fallback);
  if (typeof raw !== 'string') {
    issues.blocker(
      'INVALID_INPUT_AMOUNT',
      `incomeItems[${item.id}].details.${key} must be a decimal string`,
      `incomeItems[${item.id}].details.${key}`,
    );
    return ZERO;
  }
  return safeMoney(raw, `incomeItems[${item.id}].details.${key}`, issues);
}

/**
 * Income from house property under ss.22-27 with the loss rules of s.71(3A) and s.71B.
 * Every cap and rate is read from the release, per regime, so no limit lives in code.
 */
export function computeHouseProperty(args: {
  input: TaxCaseInput;
  regime: string;
  /** Salary plus other-sources income, the most a current-year loss can be set off against. */
  otherIncome: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): HousePropertyComputation {
  const { input, regime, otherIncome, reader, trace, issues } = args;
  const items = input.incomeItems.filter((item) => item.headCode === 'HOUSE_PROPERTY');
  const empty: HousePropertyComputation = {
    lines: [],
    lapsedLosses: [],
    broughtForwardLines: [],
    incomeBeforeSetOff: ZERO,
    broughtForwardSetOff: ZERO,
    lossSetOffAgainstOtherHeads: ZERO,
    lossCarriedForward: ZERO,
    contribution: ZERO,
    sourceItemIds: [],
  };
  const recorded = input.losses
    .filter((loss) => loss.lossHeadCode === 'HOUSE_PROPERTY')
    .map((loss) => ({
      lossId: loss.id,
      originPeriodCode: loss.originPeriodCode,
      opening: safeMoney(loss.closingAmount, `losses[${loss.id}].closingAmount`, issues),
    }))
    .sort((a, b) => a.originPeriodCode.localeCompare(b.originPeriodCode));

  // s.71B: a loss is carried forward for the eight assessment years that follow the year it
  // arose in, so an income year more than that many years before this one has lapsed.
  const lapsedLosses: LapsedLossLine[] = [];
  const balances: typeof recorded = [];
  if (recorded.length > 0) {
    const limit = parseMoney(reader.decimal('HP.LOSS_CARRY_FORWARD_YEARS')).toNumber();
    const current = incomeYearStart(input.case.taxPeriod.periodCode);
    for (const balance of recorded) {
      const origin = incomeYearStart(balance.originPeriodCode);
      if (current === undefined || origin === undefined) {
        issues.blocker(
          'LOSS_YEAR_UNREADABLE',
          `the age of brought-forward loss ${balance.lossId} cannot be read from period codes ${balance.originPeriodCode} and ${input.case.taxPeriod.periodCode}`,
          `losses[${balance.lossId}].originPeriodCode`,
        );
        balances.push(balance);
      } else if (current - origin > limit) {
        lapsedLosses.push({
          lossId: balance.lossId,
          originPeriodCode: balance.originPeriodCode,
          amount: balance.opening,
        });
        issues.warning(
          'HP_LOSS_LAPSED',
          `brought-forward house property loss of ${balance.originPeriodCode} is older than ${limit} assessment years and cannot be set off (s.71B)`,
          `losses[${balance.lossId}]`,
        );
      } else {
        balances.push(balance);
      }
    }
  }
  const broughtForward = balances.reduce((total, balance) => total.plus(balance.opening), ZERO);
  if (items.length === 0 && broughtForward.isZero()) return { ...empty, lapsedLosses };

  const standardRate = parseMoney(reader.decimal('HP.STANDARD_DEDUCTION_RATE'));
  const selfOccupiedCap = parseMoney(reader.decimal(`HP.SELF_OCCUPIED_INTEREST_CAP.${regime}`));
  const lossCap = parseMoney(reader.decimal(`HP.LOSS_SETOFF_CAP.${regime}`));

  const lines: HousePropertyLine[] = [];
  for (const item of items) {
    const type = String(detailValue(item, 'propertyType') ?? item.subheadCode ?? '');
    if (!TYPES.has(type)) {
      issues.blocker(
        'HOUSE_PROPERTY_TYPE_REQUIRED',
        `house property item ${item.id} needs details.propertyType of SELF_OCCUPIED, LET_OUT or DEEMED_LET_OUT`,
        `incomeItems[${item.id}].details.propertyType`,
      );
      continue;
    }
    const propertyType = type as HousePropertyType;
    const letable = safeMoney(item.grossAmount, `incomeItems[${item.id}].grossAmount`, issues);
    const rentNotRealized = detailMoney(item, 'rentNotRealized', issues);
    const localTaxes = detailMoney(item, 'localTaxes', issues);
    const interestClaimed = detailMoney(item, 'interestOnBorrowedCapital', issues);
    const arrears = detailMoney(item, 'arrearsRentReceived', issues);
    const share = detailMoney(item, 'assesseeSharePercent', issues, '100');
    if (share.lessThanOrEqualTo(ZERO) || share.greaterThan(HUNDRED)) {
      issues.blocker(
        'INVALID_INPUT_AMOUNT',
        `incomeItems[${item.id}].details.assesseeSharePercent must be above 0 and at most 100`,
        `incomeItems[${item.id}].details.assesseeSharePercent`,
      );
    }
    const portion = share.dividedBy(HUNDRED);

    let balanceAlv = ZERO;
    let owned = ZERO;
    let thirty = ZERO;
    let interestAllowed: Decimal;
    let arrearsAfter = ZERO;
    if (propertyType === 'SELF_OCCUPIED') {
      // Annual value is nil; no municipal-tax deduction (portal rule 49); interest is capped.
      const scaled = interestClaimed.times(portion);
      interestAllowed = scaled.lessThan(selfOccupiedCap) ? scaled : selfOccupiedCap;
    } else {
      const reduction = rentNotRealized.plus(localTaxes);
      balanceAlv = letable.minus(reduction);
      if (balanceAlv.isNegative()) balanceAlv = ZERO;
      owned = balanceAlv.times(portion);
      thirty = owned.times(standardRate);
      interestAllowed = interestClaimed.times(portion);
      arrearsAfter = arrears.times(portion).times(parseMoney('1').minus(standardRate));
    }
    const income = owned.minus(thirty).minus(interestAllowed).plus(arrearsAfter);
    lines.push({
      itemId: item.id,
      propertyType,
      annualLetableValue: letable,
      rentNotRealized,
      localTaxes,
      balanceAlv,
      sharePercent: share,
      annualValueOfPropertyOwned: owned,
      thirtyPercent: thirty,
      interestAllowed,
      interestClaimed,
      arrearsAfterDeduction: arrearsAfter,
      income,
    });
    trace.add({
      lineCode: `HOUSE_PROPERTY.${item.id}`,
      label: `House property (${propertyType.toLowerCase().replace(/_/g, ' ')})`,
      amount: formatDecimal(income),
      method:
        propertyType === 'SELF_OCCUPIED'
          ? `0 annual value - interest limited to ${formatDecimal(selfOccupiedCap)}`
          : `annual value ${formatDecimal(owned)} - ${formatDecimal(standardRate.times(HUNDRED))}% - interest + arrears after deduction`,
      legalProvision: 'Sections 22 to 27',
      ruleParameterCode: 'HP.STANDARD_DEDUCTION_RATE',
      sourceFactIds: [item.id],
      explanation: `${regime} regime; interest claimed ${formatDecimal(interestClaimed)}, allowed ${formatDecimal(interestAllowed)}.`,
    });
  }

  const incomeBeforeSetOff = lines.reduce((total, line) => total.plus(line.income), ZERO);

  // s.71B: a brought-forward loss is set off only against house property income.
  let broughtForwardSetOff = ZERO;
  let afterBroughtForward = incomeBeforeSetOff;
  if (incomeBeforeSetOff.greaterThan(ZERO) && broughtForward.greaterThan(ZERO)) {
    broughtForwardSetOff = broughtForward.lessThan(incomeBeforeSetOff)
      ? broughtForward
      : incomeBeforeSetOff;
    afterBroughtForward = incomeBeforeSetOff.minus(broughtForwardSetOff);
  }

  // The earliest year's loss is used first.
  let remainingSetOff = broughtForwardSetOff;
  const broughtForwardLines: BroughtForwardLossLine[] = balances.map((balance) => {
    const used = balance.opening.lessThan(remainingSetOff) ? balance.opening : remainingSetOff;
    remainingSetOff = remainingSetOff.minus(used);
    return { ...balance, setOff: used, closing: balance.opening.minus(used) };
  });

  // s.71(3A): a current-year loss is set off against other heads up to the cap.
  let lossSetOff = ZERO;
  let carriedForward = broughtForward.minus(broughtForwardSetOff);
  if (afterBroughtForward.isNegative()) {
    const loss = afterBroughtForward.negated();
    let room = lossCap;
    if (otherIncome.lessThan(room)) room = otherIncome;
    if (room.isNegative()) room = ZERO;
    lossSetOff = loss.lessThan(room) ? loss : room;
    carriedForward = carriedForward.plus(loss.minus(lossSetOff));
  }

  const contribution = afterBroughtForward.isNegative()
    ? lossSetOff.negated()
    : afterBroughtForward;

  trace.add({
    lineCode: 'HOUSE_PROPERTY.TOTAL',
    label: 'Income from house property',
    amount: formatDecimal(contribution),
    method:
      'sum of properties, brought-forward loss against house property income, current loss up to the cap',
    legalProvision: 'Sections 71(3A) and 71B',
    ruleParameterCode: `HP.LOSS_SETOFF_CAP.${regime}`,
    sourceFactIds: lines.map((line) => line.itemId),
    explanation:
      `Before set-off ${formatDecimal(incomeBeforeSetOff)}; brought-forward loss set off ${formatDecimal(broughtForwardSetOff)}; ` +
      `loss set off against other heads ${formatDecimal(lossSetOff)} (cap ${formatDecimal(lossCap)}); carried forward ${formatDecimal(carriedForward)}.`,
  });

  return {
    lines,
    lapsedLosses,
    broughtForwardLines,
    incomeBeforeSetOff,
    broughtForwardSetOff,
    lossSetOffAgainstOtherHeads: lossSetOff,
    lossCarriedForward: carriedForward,
    contribution,
    sourceItemIds: lines.map((line) => line.itemId),
  };
}

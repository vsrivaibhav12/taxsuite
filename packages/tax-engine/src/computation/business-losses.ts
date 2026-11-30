import type { TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

const ZERO = parseMoney('0');
const INCOME_YEAR_CODE = /^(?:FY|TY)(\d{4})/;

export type BusinessLossKind = 'BUSINESS' | 'SPECULATIVE' | 'DEPRECIATION';

/** Loss head codes this module reads from the case's recorded loss balances. */
export const BUSINESS_LOSS_HEADS: Record<string, BusinessLossKind> = {
  BUSINESS_LOSS: 'BUSINESS',
  SPECULATIVE_LOSS: 'SPECULATIVE',
  // Head codes the web loss form writes.
  BUSINESS_NON_SPECULATIVE: 'BUSINESS',
  BUSINESS_SPECULATIVE: 'SPECULATIVE',
  UNABSORBED_DEPRECIATION: 'DEPRECIATION',
};

export function isBusinessLossHead(lossHeadCode: string): boolean {
  return lossHeadCode in BUSINESS_LOSS_HEADS;
}

function confirmedDate(input: TaxCaseInput, code: string): string | undefined {
  const value = input.facts.find(
    (item) => item.factCode === code && item.status === 'CONFIRMED',
  )?.value;
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

/**
 * Whether this return is filed by the s.139(1) due date, from the confirmed facts ITR_FILING_DATE
 * and ITR_DUE_DATE; 'UNKNOWN' when either is missing (A-108, owner-unverified).
 */
export function filedInTime(input: TaxCaseInput): 'IN_TIME' | 'LATE' | 'UNKNOWN' {
  const filed = confirmedDate(input, 'ITR_FILING_DATE');
  const due = confirmedDate(input, 'ITR_DUE_DATE');
  if (filed === undefined || due === undefined) return 'UNKNOWN';
  return filed <= due ? 'IN_TIME' : 'LATE';
}

export interface BusinessLossBalance {
  lossId: UUID;
  kind: BusinessLossKind;
  originPeriodCode: string;
  opening: Decimal;
  used: Decimal;
  remaining: Decimal;
  lapsed: boolean;
}

/** Reads the recorded business, speculative and unabsorbed-depreciation balances, oldest first. */
export function readBusinessLossBalances(
  input: TaxCaseInput,
  reader: RuleParameterReader,
  issues: IssueCollector,
): BusinessLossBalance[] {
  const recorded = input.losses.filter((loss) => isBusinessLossHead(loss.lossHeadCode));
  if (recorded.length === 0) return [];
  const businessYears = Number(reader.decimal('BP.LOSS_CARRY_FORWARD_YEARS'));
  const speculativeYears = Number(reader.decimal('BP.SPECULATIVE_LOSS_CARRY_FORWARD_YEARS'));
  const current = Number(INCOME_YEAR_CODE.exec(input.case.taxPeriod.periodCode)?.[1] ?? NaN);
  const result: BusinessLossBalance[] = [];
  for (const loss of [...recorded].sort((a, b) =>
    a.originPeriodCode.localeCompare(b.originPeriodCode),
  )) {
    const kind = BUSINESS_LOSS_HEADS[loss.lossHeadCode] as BusinessLossKind;
    const opening = safeMoney(loss.closingAmount, `losses[${loss.id}].closingAmount`, issues);
    const origin = Number(INCOME_YEAR_CODE.exec(loss.originPeriodCode)?.[1] ?? NaN);
    if (Number.isNaN(current) || Number.isNaN(origin)) {
      issues.blocker(
        'LOSS_YEAR_UNREADABLE',
        `the age of brought-forward loss ${loss.id} cannot be read from its period code`,
        `losses[${loss.id}].originPeriodCode`,
      );
      continue;
    }
    // ss.72 and 73: eight and four assessment years; unabsorbed depreciation never lapses (s.32(2)).
    const limit =
      kind === 'BUSINESS' ? businessYears : kind === 'SPECULATIVE' ? speculativeYears : Infinity;
    const lapsed = current - origin > limit;
    if (lapsed) {
      issues.warning(
        'BUSINESS_LOSS_LAPSED',
        `brought-forward ${kind.toLowerCase()} loss of ${loss.originPeriodCode} is older than ${limit} assessment years and cannot be set off`,
        `losses[${loss.id}]`,
      );
    }
    result.push({
      lossId: loss.id,
      kind,
      originPeriodCode: loss.originPeriodCode,
      opening,
      used: ZERO,
      remaining: lapsed ? ZERO : opening,
      lapsed,
    });
  }
  return result;
}

export interface BusinessSettlement {
  /** Business income after depreciation and brought-forward losses (never below zero). */
  businessIncome: Decimal;
  speculativeIncome: Decimal;
  currentYearLoss: Decimal;
  currentYearSpeculativeLoss: Decimal;
  currentYearUnabsorbedDepreciation: Decimal;
  /** The year's business loss set off against other heads (s.71). */
  lossAgainstOtherHeads: Decimal;
  /** Unabsorbed depreciation set off against other heads (s.32(2)). */
  depreciationAgainstOtherHeads: Decimal;
  /** What the business head adds to gross total income: its income less what it absorbs elsewhere. */
  contribution: Decimal;
  broughtForward: BusinessLossBalance[];
  carryForward: {
    businessLoss: Decimal;
    speculativeLoss: Decimal;
    unabsorbedDepreciation: Decimal;
  };
  /** Loss still unabsorbed after other income, so that capital gains would absorb it if present. */
  unabsorbedAgainstGains: Decimal;
  /** Unabsorbed depreciation still available after business income and other heads. */
  depreciationNotAbsorbed: Decimal;
}

const min = (a: Decimal, b: Decimal): Decimal => (a.lessThan(b) ? a : b);

/**
 * Settles the business head: depreciation, the year's loss, brought-forward losses and unabsorbed
 * depreciation, in the order of ss.32(2), 71, 72 and 73 (assumption A-092, owner-unverified).
 * Salary never absorbs a business loss (s.71(2A)); `otherRoom` is the positive income of the
 * other heads that can. Pure: it reads nothing but its arguments.
 */
export function settleBusinessLosses(args: {
  /** Non-speculative income before depreciation, presumptive income included. */
  incomeBeforeDepreciation: Decimal;
  depreciation: Decimal;
  /** Speculative income after depreciation; negative for a speculative loss. */
  speculativeIncome: Decimal;
  balances: BusinessLossBalance[];
  otherRoom: Decimal;
  currentPeriodCode: string;
  /**
   * False when the return is filed after the s.139(1) due date: ss.72(3), 73(4) and 80 then bar
   * carrying the year's business and speculative loss forward (assumption A-108). Unabsorbed
   * depreciation is exempt (s.32(2)); a loss set off in the year is unaffected.
   */
  carryForwardAllowed?: boolean;
}): BusinessSettlement {
  const carryAllowed = args.carryForwardAllowed !== false;
  const balances = args.balances.map((balance) => ({ ...balance }));
  let income = args.incomeBeforeDepreciation.minus(args.depreciation);
  let currentLoss = ZERO;
  let currentDepreciation = ZERO;
  if (income.isNegative()) {
    if (args.incomeBeforeDepreciation.isNegative()) {
      currentLoss = args.incomeBeforeDepreciation.negated();
      currentDepreciation = args.depreciation;
    } else {
      currentDepreciation = args.depreciation.minus(args.incomeBeforeDepreciation);
    }
    income = ZERO;
  }

  let speculative = args.speculativeIncome;
  let speculativeLoss = ZERO;
  if (speculative.isNegative()) {
    speculativeLoss = speculative.negated();
    speculative = ZERO;
  }
  const take = (kind: BusinessLossKind, room: Decimal): Decimal => {
    let remainingRoom = room;
    let taken = ZERO;
    for (const balance of balances.filter((item) => item.kind === kind && !item.lapsed)) {
      if (remainingRoom.isZero()) break;
      const use = min(balance.remaining, remainingRoom);
      balance.used = balance.used.plus(use);
      balance.remaining = balance.remaining.minus(use);
      remainingRoom = remainingRoom.minus(use);
      taken = taken.plus(use);
    }
    return taken;
  };

  // s.71(2A): the year's loss against other heads except salary; the rest is carried forward.
  let otherRoom = args.otherRoom.isNegative() ? ZERO : args.otherRoom;
  const lossAgainstOtherHeads = min(currentLoss, otherRoom);
  otherRoom = otherRoom.minus(lossAgainstOtherHeads);
  const unabsorbedAgainstGains = currentLoss.minus(lossAgainstOtherHeads);
  const businessLossCarried = carryAllowed ? unabsorbedAgainstGains : ZERO;

  // s.73: speculative losses only against speculative income.
  speculative = speculative.minus(take('SPECULATIVE', speculative));
  // s.72: brought-forward business losses against business income only.
  income = income.minus(take('BUSINESS', income));

  // s.32(2): unabsorbed depreciation against business income, then the other heads except salary.
  const depreciationPool = balances
    .filter((balance) => balance.kind === 'DEPRECIATION' && !balance.lapsed)
    .reduce((sum, balance) => sum.plus(balance.remaining), ZERO)
    .plus(currentDepreciation);
  const againstBusiness = min(depreciationPool, income.plus(speculative));
  let leftToUse = againstBusiness;
  const fromIncome = min(leftToUse, income);
  income = income.minus(fromIncome);
  leftToUse = leftToUse.minus(fromIncome);
  speculative = speculative.minus(leftToUse);
  const depreciationAgainstOtherHeads = min(depreciationPool.minus(againstBusiness), otherRoom);
  const depreciationUsed = againstBusiness.plus(depreciationAgainstOtherHeads);
  // Brought-forward balances are used first (oldest first), then the year's own.
  let toAllocate = depreciationUsed;
  for (const balance of balances.filter((item) => item.kind === 'DEPRECIATION' && !item.lapsed)) {
    const use = min(balance.remaining, toAllocate);
    balance.used = balance.used.plus(use);
    balance.remaining = balance.remaining.minus(use);
    toAllocate = toAllocate.minus(use);
  }
  const currentDepreciationCarried = currentDepreciation.minus(toAllocate);

  const unabsorbedDepreciation = balances
    .filter((balance) => balance.kind === 'DEPRECIATION')
    .reduce((sum, balance) => sum.plus(balance.remaining), ZERO)
    .plus(currentDepreciationCarried);
  const carriedBusiness = balances
    .filter((balance) => balance.kind === 'BUSINESS')
    .reduce((sum, balance) => sum.plus(balance.remaining), ZERO)
    .plus(businessLossCarried);
  const carriedSpeculative = balances
    .filter((balance) => balance.kind === 'SPECULATIVE')
    .reduce((sum, balance) => sum.plus(balance.remaining), ZERO)
    .plus(carryAllowed ? speculativeLoss : ZERO);

  return {
    businessIncome: income,
    speculativeIncome: speculative,
    currentYearLoss: currentLoss,
    currentYearSpeculativeLoss: speculativeLoss,
    currentYearUnabsorbedDepreciation: currentDepreciation,
    lossAgainstOtherHeads,
    depreciationAgainstOtherHeads,
    contribution: income
      .plus(speculative)
      .minus(lossAgainstOtherHeads)
      .minus(depreciationAgainstOtherHeads),
    broughtForward: balances,
    carryForward: {
      businessLoss: carriedBusiness,
      speculativeLoss: carriedSpeculative,
      unabsorbedDepreciation,
    },
    unabsorbedAgainstGains,
    depreciationNotAbsorbed: depreciationPool.minus(depreciationUsed),
  };
}

export function describeSettlement(settlement: BusinessSettlement): string {
  return `income ${formatDecimal(settlement.businessIncome)}, speculative ${formatDecimal(settlement.speculativeIncome)}, loss set off elsewhere ${formatDecimal(settlement.lossAgainstOtherHeads)}, depreciation set off elsewhere ${formatDecimal(settlement.depreciationAgainstOtherHeads)}`;
}

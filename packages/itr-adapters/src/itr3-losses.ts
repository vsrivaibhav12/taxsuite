import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { parseMoney, type Decimal } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';
import { ITR3_ZERO_SKELETON } from './itr3-skeleton.generated';

/**
 * The loss schedules of ITR-3 for a business-only return: Schedule CYLA and BFLA (the business
 * row), Schedule CFL (business loss other than speculative and specified) and Schedule UD
 * (unabsorbed depreciation), from the engine's business settlement (assumptions A-108 and A-109,
 * owner-unverified).
 *
 * Not written, and reported by the caller as a gap: any set-off against another head, speculative
 * and specified-business loss, and the s.35 allowance columns, which stay zero.
 */
type Settlement = NonNullable<
  NonNullable<TaxComputationOutput['selectedRegimeDetail']>['businessBooks']
>['settlement'];

const round = (value: Decimal | string): number =>
  (typeof value === 'string' ? parseMoney(value) : value).toDecimalPlaces(0, 4).toNumber();
const sum = (...values: number[]): number => values.reduce((total, value) => total + value, 0);

/** Schedule CFL's rows by whole years before the current assessment year (1 = AY 2025-26). */
const CFL_ROW_BY_YEARS_BACK: Readonly<Record<number, string>> = {
  1: 'LossCFCurrentAssmntYear2026',
  2: 'LossCFCurrentAssmntYear2025',
  3: 'LossCFCurrentAssmntYear2024',
  4: 'LossCFCurrentAssmntYear2023',
  5: 'LossCFCurrentAssmntYear2022',
  6: 'LossCFCurrentAssmntYear2021',
  7: 'LossCFCurrentAssmntYear',
  8: 'LossCFFromPrevYrToAY',
};

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function fact(input: TaxCaseInput, code: string): unknown {
  return input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
}

/** 'FY2024-25' (income year) is assessment year '2025-26'. */
function assessmentYearOf(originPeriodCode: string): string | undefined {
  const match = /^FY(\d{4})-\d{2}$/.exec(originPeriodCode);
  if (!match?.[1]) return undefined;
  const start = Number(match[1]) + 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

export interface LossMappingResult {
  /** Whole-rupee business income left after the brought-forward set-off. */
  businessAfterBroughtForward: number;
  /** Brought-forward business loss and unabsorbed depreciation set off, whole rupees. */
  broughtForwardLossSetOff: number;
  broughtForwardDepreciationSetOff: number;
  /** The year's business loss carried forward, whole rupees (zero for a late return). */
  currentYearLossCarried: number;
}

export function mapBusinessLosses(
  b: DraftBuilder,
  base: string,
  args: {
    input: TaxCaseInput;
    settlement: Settlement;
    /** Schedule BP's income chargeable, as it stands before any loss set-off; negative for a loss. */
    bpIncome: number;
  },
): LossMappingResult {
  const { input, settlement, bpIncome } = args;
  const source = 'engine business settlement';
  const derived = (path: string, value: unknown, note?: string): void =>
    b.set(path, value, 'MAPPED_DERIVED', source, note);

  const positive = Math.max(bpIncome, 0);
  const yearLoss = round(settlement.currentYearLoss);
  const yearDepreciation = round(settlement.currentYearUnabsorbedDepreciation);
  if (bpIncome < 0 && yearLoss + yearDepreciation !== -bpIncome) {
    b.gap(
      `${base}/ScheduleCYLA`,
      'ROUNDING_POLICY_REQUIRED',
      'engine business settlement',
      `Schedule BP shows a loss of ${-bpIncome} but the engine splits it into a loss of ${yearLoss} and unabsorbed depreciation of ${yearDepreciation} from unrounded figures; a rounding policy is needed before filing`,
    );
  }

  const businessBalances = settlement.broughtForward.filter(
    (balance) => balance.kind === 'BUSINESS' && !balance.lapsed,
  );
  const depreciationBalances = settlement.broughtForward.filter(
    (balance) => balance.kind === 'DEPRECIATION',
  );
  const lossSetOff = sum(...businessBalances.map((balance) => round(balance.used)));
  const depreciationSetOff = sum(...depreciationBalances.map((balance) => round(balance.used)));
  const afterBroughtForward = positive - lossSetOff - depreciationSetOff;
  if (afterBroughtForward !== round(settlement.businessIncome)) {
    b.gap(
      `${base}/ScheduleBFLA`,
      'ROUNDING_POLICY_REQUIRED',
      'engine business settlement',
      `The rounded set-off leaves ${afterBroughtForward} of business income while the engine computed ${round(settlement.businessIncome)}; a rounding policy for the schedule is needed before filing`,
    );
  }

  // The year's own loss carried forward: the engine's total less the brought-forward remainder.
  const broughtRemaining = sum(...businessBalances.map((balance) => round(balance.remaining)));
  const carriedTotal = round(settlement.carryForward.businessLoss);
  const currentCarried = Math.max(carriedTotal - broughtRemaining, 0);

  // ---- Schedule CYLA: the business row and the loss totals.
  derived(
    `${base}/ScheduleCYLA`,
    structuredClone(ITR3_ZERO_SKELETON['ScheduleCYLA']),
    'schema-required amounts default to zero',
  );
  derived(
    `${base}/ScheduleCYLA/BusProfExclSpecProf/IncCYLA`,
    {
      IncOfCurYrUnderThatHead: positive,
      HPlossCurYrSetoff: 0,
      OthSrcLossNoRaceHorseSetoff: 0,
      IncOfCurYrAfterSetOff: positive,
    },
    'the income column carries a profit only; a loss is in the totals below (A-109)',
  );
  derived(`${base}/ScheduleCYLA/TotalCurYr/TotBusLoss`, yearLoss);
  derived(`${base}/ScheduleCYLA/TotalLossSetOff/TotBusLossSetoff`, 0);
  derived(`${base}/ScheduleCYLA/LossRemAftSetOff/BalBusLossAftSetoff`, yearLoss);

  // ---- Schedule BFLA: the business row and the totals.
  derived(
    `${base}/ScheduleBFLA`,
    structuredClone(ITR3_ZERO_SKELETON['ScheduleBFLA']),
    'schema-required amounts default to zero',
  );
  derived(`${base}/ScheduleBFLA/BusProfExclSpecProf/IncBFLA`, {
    IncOfCurYrUndHeadFromCYLA: positive,
    BFlossPrevYrUndSameHeadSetoff: lossSetOff,
    BFUnabsorbedDeprSetoff: depreciationSetOff,
    BFAllUs35Cl4Setoff: 0,
    IncOfCurYrAfterSetOffBFLosses: afterBroughtForward,
  });
  derived(`${base}/ScheduleBFLA/TotalBFLossSetOff/TotBFLossSetoff`, lossSetOff);
  derived(`${base}/ScheduleBFLA/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`, depreciationSetOff);
  derived(`${base}/ScheduleBFLA/TotalBFLossSetOff/TotAllUs35cl4Setoff`, 0);
  derived(`${base}/ScheduleBFLA/IncomeOfCurrYrAftCYLABFLA`, afterBroughtForward);

  // ---- Schedule CFL.
  derived(
    `${base}/ScheduleCFL`,
    structuredClone(ITR3_ZERO_SKELETON['ScheduleCFL']),
    'schema-required amounts default to zero',
  );
  const currentStart = Number(/^FY(\d{4})/.exec(input.case.taxPeriod.periodCode)?.[1] ?? '0');
  const rows = new Map<string, { amount: number; origin: string; lossId: string }>();
  for (const balance of businessBalances) {
    const origin = /^FY(\d{4})-\d{2}$/.exec(balance.originPeriodCode)?.[1];
    const back = origin === undefined ? undefined : currentStart - Number(origin);
    const key = back === undefined ? undefined : CFL_ROW_BY_YEARS_BACK[back];
    if (!key) {
      b.gap(
        `${base}/ScheduleCFL/${balance.originPeriodCode}`,
        'NO_SOURCE',
        'loss balances',
        `A business loss from ${balance.originPeriodCode} cannot be placed in Schedule CFL`,
      );
      continue;
    }
    const existing = rows.get(key);
    rows.set(key, {
      amount: (existing?.amount ?? 0) + round(balance.opening),
      origin: balance.originPeriodCode,
      lossId: balance.lossId,
    });
  }
  for (const [key, row] of rows) {
    const detail = `${base}/ScheduleCFL/${key}/CarryFwdLossDetail`;
    derived(`${detail}/BrtFwdBusLoss`, row.amount);
    derived(`${detail}/AdjustAccTax115BACAmt`, 0);
    derived(`${detail}/BusLossOthThanSpecLossCF`, row.amount);
    const recorded = input.losses.find((loss) => loss.id === row.lossId)?.priorReturnFilingDate;
    const filed = isDate(recorded)
      ? recorded
      : fact(input, `LOSS_RETURN_FILING_DATE_${row.origin}`);
    if (isDate(filed)) {
      b.set(`${detail}/DateOfFiling`, filed, 'MAPPED_DIRECT', 'recorded loss filing date');
    } else {
      b.gap(
        `${detail}/DateOfFiling`,
        'NO_SOURCE',
        'loss balances',
        `Confirm the fact LOSS_RETURN_FILING_DATE_${row.origin} (the date the return for that year was filed, YYYY-MM-DD)`,
      );
    }
  }
  const broughtTotal = sum(...[...rows.values()].map((row) => row.amount));
  const summary = (name: string, amount: number, note: string): void =>
    derived(`${base}/ScheduleCFL/${name}/LossSummaryDetail/BusLossOthThanSpecLossCF`, amount, note);
  summary('TotalOfBFLossesEarlierYrs', broughtTotal, 'total of the brought-forward rows');
  summary('AdjTotBFLossInBFLA', lossSetOff, 'brought-forward loss set off in Schedule BFLA');
  summary('CurrentAYloss', currentCarried, "the year's business loss carried forward");
  summary(
    'TotalLossCFSummary',
    Math.max(broughtTotal - lossSetOff + currentCarried, 0),
    'brought forward, less set off, plus the year',
  );

  // ---- Schedule UD.
  const udRows: Array<Record<string, unknown>> = [];
  for (const balance of depreciationBalances) {
    const assessmentYear = assessmentYearOf(balance.originPeriodCode);
    if (!assessmentYear) {
      b.gap(
        `${base}/ITR3ScheduleUD`,
        'NO_SOURCE',
        'loss balances',
        `Unabsorbed depreciation from ${balance.originPeriodCode} has no readable assessment year`,
      );
      continue;
    }
    udRows.push({
      AssYr: assessmentYear,
      AmtBFUD: round(balance.opening),
      AdjustAccTax115BACAmt: 0,
      AmtDeprSOCY: round(balance.used),
      BalCFNY: round(balance.remaining),
      AmtBFUAllow: 0,
      AmtAllowSOCY: 0,
      AllowBalCFNY: 0,
    });
  }
  const column = (field: string): number => sum(...udRows.map((row) => Number(row[field] ?? 0)));
  derived(
    `${base}/ITR3ScheduleUD`,
    {
      CurrAssYr: '2026-27',
      CurBalCFNY: yearDepreciation,
      CurAllowBalCFNY: 0,
      ...(udRows.length > 0 ? { ScheduleUD: udRows } : {}),
      TotBFUDepritAmt: column('AmtBFUD'),
      TotAdjustAccTax115BACAmt: 0,
      TotCurYrdepritSetoffInc: column('AmtDeprSOCY'),
      TotDepritBalCFNY: column('BalCFNY'),
      TotBFUAllowAmt: 0,
      TotCurYrAllowSetoffInc: 0,
      TotalBalCFNY: 0,
    },
    "one row per brought-forward balance; the year's own balance is CurBalCFNY (A-109)",
  );

  return {
    businessAfterBroughtForward: afterBroughtForward,
    broughtForwardLossSetOff: lossSetOff,
    broughtForwardDepreciationSetOff: depreciationSetOff,
    currentYearLossCarried: currentCarried,
  };
}

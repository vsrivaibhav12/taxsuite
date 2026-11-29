import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { parseMoney, type Decimal } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';
import type { Itr2CapitalGainsResult } from './itr2-capital-gains';
import { ITR3_ZERO_SKELETON } from './itr3-skeleton.generated';

/**
 * The loss schedules of ITR-3: Schedules CYLA and BFLA (the business row and the rows of the other
 * heads), Schedule CFL (business loss other than speculative and specified, and house property
 * loss) and Schedule UD (unabsorbed depreciation), from the engine's business settlement and
 * house-property detail (assumptions A-108, A-109 and A-111, owner-unverified).
 *
 * Not written, and reported as a gap: a house-property loss that spills into business income,
 * unabsorbed depreciation set off against another head, speculative and specified-business loss,
 * capital gains, and the s.35 allowance columns, which stay zero.
 */
type Detail = NonNullable<TaxComputationOutput['selectedRegimeDetail']>;
type Settlement = NonNullable<Detail['businessBooks']>['settlement'];
type HouseProperty = Detail['houseProperty'];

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
  /** Current-year losses set off against other heads (Schedule CYLA, whole rupees). */
  currentYearLossSetOff: number;
  /** Brought-forward house property loss set off (Schedule BFLA, whole rupees). */
  houseBroughtForwardSetOff: number;
  /** The year's house property loss carried forward, whole rupees. */
  houseLossCarried: number;
  /** Salary, house property and other sources after both set-offs, whole rupees. */
  otherHeadsAfterSetOff: number;
  /** Brought-forward capital loss set off, and the year's capital loss carried forward. */
  capitalBroughtForwardSetOff: number;
  capitalLossCarried: number;
}

export function mapBusinessLosses(
  b: DraftBuilder,
  base: string,
  args: {
    input: TaxCaseInput;
    settlement: Settlement;
    /** Schedule BP's income chargeable, as it stands before any loss set-off; negative for a loss. */
    bpIncome: number;
    /** The other heads before set-off, whole rupees, and the house-property detail. */
    heads: { salary: number; otherSources: number; houseProperty: HouseProperty };
    /** Listed-equity capital gains as the ITR-2 mapper writes them; absent when there are none. */
    capital?: Itr2CapitalGainsResult;
  },
): LossMappingResult {
  const { input, settlement, bpIncome, heads } = args;
  const capital = args.capital?.mapped ? args.capital : undefined;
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

  // ---- Set-off against the other heads (A-111): a house-property loss goes against salary and
  // then other sources; a business loss goes against house-property income and then other sources.
  const house = heads.houseProperty;
  const houseBefore = parseMoney(house.incomeBeforeSetOff);
  const houseIncome = round(houseBefore.isNegative() ? parseMoney('0') : houseBefore);
  const houseLoss = houseBefore.isNegative() ? round(houseBefore.negated()) : 0;
  const houseSetOff = round(house.lossSetOffAgainstOtherHeads);
  const houseBroughtForward = round(house.broughtForwardSetOff);
  const houseCarried = Math.max(houseLoss - houseSetOff, 0);
  const houseAgainstSalary = Math.min(houseSetOff, heads.salary);
  const houseAgainstOther = Math.min(houseSetOff - houseAgainstSalary, heads.otherSources);
  const houseAfterOther = houseSetOff - houseAgainstSalary - houseAgainstOther;
  const slabGains = capital ? round(capital.stcgApp) : 0;
  const houseOnSlabGains = Math.min(houseAfterOther, slabGains);
  const houseOnGains = capital
    ? {
        stcg20: round(capital.hpSetOff.stcg20),
        stcgApp: round(capital.hpSetOff.stcgApp) + houseOnSlabGains,
        ltcg125: round(capital.hpSetOff.ltcg125),
      }
    : { stcg20: 0, stcgApp: 0, ltcg125: 0 };
  const houseSpill =
    houseAfterOther -
    houseOnSlabGains -
    round(capital?.hpSetOff.stcg20 ?? parseMoney('0')) -
    round(capital?.hpSetOff.stcgApp ?? parseMoney('0')) -
    round(capital?.hpSetOff.ltcg125 ?? parseMoney('0'));
  if (houseSpill > 0) {
    b.gap(
      `${base}/ScheduleCYLA/BusProfExclSpecProf`,
      'NO_SOURCE',
      'house property loss',
      `A house property loss of ${houseSpill} rupees is set off against business income; the order against a brought-forward business loss is not built for ITR-3`,
    );
  }
  const businessOther = round(settlement.lossAgainstOtherHeads);
  const businessAgainstHouse = Math.min(businessOther, houseIncome);
  const businessAgainstOther = Math.min(
    businessOther - businessAgainstHouse,
    heads.otherSources - houseAgainstOther,
  );
  if (businessOther - businessAgainstHouse - businessAgainstOther !== 0) {
    b.gap(
      `${base}/ScheduleCYLA`,
      'ROUNDING_POLICY_REQUIRED',
      'engine business settlement',
      `The business loss set off against other heads (${businessOther}) does not fit in their rounded income; a rounding policy is needed before filing`,
    );
  }
  if (round(settlement.depreciationAgainstOtherHeads) > 0) {
    b.gap(
      `${base}/ScheduleBFLA`,
      'NO_SOURCE',
      'unabsorbed depreciation',
      'Unabsorbed depreciation is set off against another head; that row of Schedules BFLA and UD is not built for ITR-3',
    );
  }
  const salaryAfter = heads.salary - houseAgainstSalary;
  const houseAfterCyla = houseIncome - businessAgainstHouse;
  const houseAfterBroughtForward = houseAfterCyla - houseBroughtForward;
  const otherAfter = heads.otherSources - houseAgainstOther - businessAgainstOther;

  // ---- Schedule CYLA: every head's row and the loss totals.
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
  derived(`${base}/ScheduleCYLA/Salary/IncCYLA`, {
    IncOfCurYrUnderThatHead: heads.salary,
    HPlossCurYrSetoff: houseAgainstSalary,
    OthSrcLossNoRaceHorseSetoff: 0,
    IncOfCurYrAfterSetOff: salaryAfter,
  });
  derived(`${base}/ScheduleCYLA/HP/IncCYLA`, {
    IncOfCurYrUnderThatHead: houseIncome,
    BusLossSetoff: businessAgainstHouse,
    OthSrcLossNoRaceHorseSetoff: 0,
    IncOfCurYrAfterSetOff: houseAfterCyla,
  });
  derived(`${base}/ScheduleCYLA/OthSrcExclRaceHorse/IncCYLA`, {
    IncOfCurYrUnderThatHead: heads.otherSources,
    HPlossCurYrSetoff: houseAgainstOther,
    BusLossSetoff: businessAgainstOther,
    IncOfCurYrAfterSetOff: otherAfter,
  });
  const gainRows: Array<{ head: string; afterCyla: number; after: number }> = [];
  if (capital) {
    const categories = [
      ['STCG20Per', capital.stcg20, houseOnGains.stcg20, capital.afterBf.stcg20],
      ['STCGAppRate', capital.stcgApp, houseOnGains.stcgApp, capital.afterBf.stcgApp],
      ['LTCG12_5Per', capital.ltcg125, houseOnGains.ltcg125, capital.afterBf.ltcg125],
    ] as const;
    for (const [head, income, cut, afterBf] of categories) {
      const incomeRupees = round(income);
      // The slab-rate gains the house loss took are taken off the brought-forward column too.
      const afterBroughtForwardRupees =
        head === 'STCGAppRate' ? round(afterBf) - houseOnSlabGains : round(afterBf);
      if (incomeRupees === 0 && afterBroughtForwardRupees === 0) continue;
      const afterCyla = incomeRupees - cut;
      derived(`${base}/ScheduleCYLA/${head}/IncCYLA`, {
        IncOfCurYrUnderThatHead: incomeRupees,
        HPlossCurYrSetoff: cut,
        BusLossSetoff: 0,
        OthSrcLossNoRaceHorseSetoff: 0,
        IncOfCurYrAfterSetOff: afterCyla,
      });
      gainRows.push({ head, afterCyla, after: afterBroughtForwardRupees });
    }
  }
  derived(`${base}/ScheduleCYLA/TotalCurYr/TotHPlossCurYr`, houseLoss);
  derived(`${base}/ScheduleCYLA/TotalCurYr/TotBusLoss`, yearLoss);
  derived(`${base}/ScheduleCYLA/TotalLossSetOff/TotHPlossCurYrSetoff`, houseSetOff);
  derived(`${base}/ScheduleCYLA/TotalLossSetOff/TotBusLossSetoff`, businessOther);
  derived(`${base}/ScheduleCYLA/LossRemAftSetOff/BalHPlossCurYrAftSetoff`, houseCarried);
  derived(
    `${base}/ScheduleCYLA/LossRemAftSetOff/BalBusLossAftSetoff`,
    Math.max(yearLoss - businessOther, 0),
  );

  // ---- Schedule BFLA: every head's row and the totals.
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
  for (const row of gainRows) {
    derived(`${base}/ScheduleBFLA/${row.head}/IncBFLA`, {
      IncOfCurYrUndHeadFromCYLA: row.afterCyla,
      BFlossPrevYrUndSameHeadSetoff: row.afterCyla - row.after,
      BFUnabsorbedDeprSetoff: 0,
      BFAllUs35Cl4Setoff: 0,
      IncOfCurYrAfterSetOffBFLosses: row.after,
    });
  }
  const capitalBroughtForward = sum(...gainRows.map((row) => row.afterCyla - row.after));
  derived(`${base}/ScheduleBFLA/Salary/IncBFLA`, {
    IncOfCurYrUndHeadFromCYLA: salaryAfter,
    IncOfCurYrAfterSetOffBFLosses: salaryAfter,
  });
  derived(`${base}/ScheduleBFLA/HP/IncBFLA`, {
    IncOfCurYrUndHeadFromCYLA: houseAfterCyla,
    BFlossPrevYrUndSameHeadSetoff: houseBroughtForward,
    BFUnabsorbedDeprSetoff: 0,
    BFAllUs35Cl4Setoff: 0,
    IncOfCurYrAfterSetOffBFLosses: houseAfterBroughtForward,
  });
  derived(`${base}/ScheduleBFLA/OthSrcExclRaceHorse/IncBFLA`, {
    IncOfCurYrUndHeadFromCYLA: otherAfter,
    BFUnabsorbedDeprSetoff: 0,
    BFAllUs35Cl4Setoff: 0,
    IncOfCurYrAfterSetOffBFLosses: otherAfter,
  });
  derived(
    `${base}/ScheduleBFLA/TotalBFLossSetOff/TotBFLossSetoff`,
    lossSetOff + houseBroughtForward + capitalBroughtForward,
  );
  derived(`${base}/ScheduleBFLA/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`, depreciationSetOff);
  derived(`${base}/ScheduleBFLA/TotalBFLossSetOff/TotAllUs35cl4Setoff`, 0);
  const headsAfter =
    salaryAfter + houseAfterBroughtForward + otherAfter + sum(...gainRows.map((row) => row.after));
  derived(`${base}/ScheduleBFLA/IncomeOfCurrYrAftCYLABFLA`, afterBroughtForward + headsAfter);

  // ---- Schedule CFL: one row per assessment year, holding the business and house losses.
  derived(
    `${base}/ScheduleCFL`,
    structuredClone(ITR3_ZERO_SKELETON['ScheduleCFL']),
    'schema-required amounts default to zero',
  );
  const currentStart = Number(/^FY(\d{4})/.exec(input.case.taxPeriod.periodCode)?.[1] ?? '0');
  interface Row {
    origin: string;
    lossIds: string[];
    business: number;
    house: number;
    shortTerm: number;
    longTerm: number;
  }
  const rows = new Map<string, Row>();
  const place = (
    origin: string,
    lossId: string,
    kind: 'business' | 'house' | 'shortTerm' | 'longTerm',
    amount: number,
  ): void => {
    const start = /^FY(\d{4})-\d{2}$/.exec(origin)?.[1];
    const back = start === undefined ? undefined : currentStart - Number(start);
    const key = back === undefined ? undefined : CFL_ROW_BY_YEARS_BACK[back];
    if (!key) {
      b.gap(
        `${base}/ScheduleCFL/${origin}`,
        'NO_SOURCE',
        'loss balances',
        `A loss from ${origin} cannot be placed in Schedule CFL`,
      );
      return;
    }
    const row = rows.get(key) ?? {
      origin,
      lossIds: [],
      business: 0,
      house: 0,
      shortTerm: 0,
      longTerm: 0,
    };
    row.lossIds.push(lossId);
    row[kind] += amount;
    rows.set(key, row);
  };
  for (const balance of businessBalances) {
    place(balance.originPeriodCode, balance.lossId, 'business', round(balance.opening));
  }
  for (const line of house.broughtForward ?? []) {
    place(line.originPeriodCode, line.lossId, 'house', round(line.opening));
  }
  for (const line of capital?.broughtForward ?? []) {
    if (line.lapsed) continue;
    const recorded = input.losses.find(
      (loss) =>
        loss.originPeriodCode === line.originPeriodCode && isDate(loss.priorReturnFilingDate),
    );
    place(
      line.originPeriodCode,
      recorded?.id ?? '',
      line.type === 'SHORT_TERM' ? 'shortTerm' : 'longTerm',
      round(line.opening),
    );
  }
  for (const [key, row] of rows) {
    const detail = `${base}/ScheduleCFL/${key}/CarryFwdLossDetail`;
    if (row.shortTerm > 0) derived(`${detail}/TotalSTCGPTILossCF`, row.shortTerm);
    if (row.longTerm > 0) derived(`${detail}/TotalLTCGPTILossCF`, row.longTerm);
    if (row.business > 0) {
      derived(`${detail}/BrtFwdBusLoss`, row.business);
      derived(`${detail}/AdjustAccTax115BACAmt`, 0);
      derived(`${detail}/BusLossOthThanSpecLossCF`, row.business);
    }
    if (row.house > 0) derived(`${detail}/TotalHPPTILossCF`, row.house);
    const recorded = input.losses.find(
      (loss) => row.lossIds.includes(loss.id) && isDate(loss.priorReturnFilingDate),
    )?.priorReturnFilingDate;
    const filed = recorded ?? fact(input, `LOSS_RETURN_FILING_DATE_${row.origin}`);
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
  const broughtTotal = sum(...[...rows.values()].map((row) => row.business));
  const houseBroughtTotal = sum(...[...rows.values()].map((row) => row.house));
  const shortBroughtTotal = sum(...[...rows.values()].map((row) => row.shortTerm));
  const longBroughtTotal = sum(...[...rows.values()].map((row) => row.longTerm));
  const shortUsed = capital ? round(capital.bfUsed.shortTerm) : 0;
  const longUsed = capital ? round(capital.bfUsed.longTerm) : 0;
  const shortCarried = capital ? round(capital.carryForward.shortTerm) : 0;
  const longCarried = capital ? round(capital.carryForward.longTerm) : 0;
  const capitalColumns: Record<string, [number, number]> = {
    TotalOfBFLossesEarlierYrs: [shortBroughtTotal, longBroughtTotal],
    AdjTotBFLossInBFLA: [shortUsed, longUsed],
    CurrentAYloss: [shortCarried, longCarried],
    TotalLossCFSummary: [
      Math.max(shortBroughtTotal - shortUsed + shortCarried, 0),
      Math.max(longBroughtTotal - longUsed + longCarried, 0),
    ],
  };
  const summary = (name: string, business: number, houseLoss: number, note: string): void => {
    const path = `${base}/ScheduleCFL/${name}/LossSummaryDetail`;
    derived(`${path}/BusLossOthThanSpecLossCF`, business, note);
    derived(`${path}/TotalHPPTILossCF`, houseLoss, note);
    const [shortTerm, longTerm] = capitalColumns[name] ?? [0, 0];
    derived(`${path}/TotalSTCGPTILossCF`, shortTerm, note);
    derived(`${path}/TotalLTCGPTILossCF`, longTerm, note);
  };
  summary(
    'TotalOfBFLossesEarlierYrs',
    broughtTotal,
    houseBroughtTotal,
    'total of the brought-forward rows',
  );
  summary(
    'AdjTotBFLossInBFLA',
    lossSetOff,
    houseBroughtForward,
    'brought-forward loss set off in Schedule BFLA',
  );
  summary('CurrentAYloss', currentCarried, houseCarried, "the year's loss carried forward");
  summary(
    'TotalLossCFSummary',
    Math.max(broughtTotal - lossSetOff + currentCarried, 0),
    Math.max(houseBroughtTotal - houseBroughtForward + houseCarried, 0),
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
    currentYearLossSetOff: houseSetOff + businessOther,
    houseBroughtForwardSetOff: houseBroughtForward,
    houseLossCarried: houseCarried,
    otherHeadsAfterSetOff: headsAfter,
    capitalBroughtForwardSetOff: capitalBroughtForward,
    capitalLossCarried: shortCarried + longCarried,
  };
}

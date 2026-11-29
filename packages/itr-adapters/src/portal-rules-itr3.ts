import type { PortalRuleViolation } from './portal-rules';
import { differs, type Amt } from './rupee';

/**
 * Category A rules of "ITR 3 - Validation Rules for AY 2026-27" (V1.0, 18 June 2026, archived in
 * ITR_3) that the ITR-3 adapter's payload can be checked against: the balance sheet, trading
 * account and profit and loss account arithmetic (rules 52 to 97), Schedule BP and its links to
 * Part A-OI and the depreciation schedules (rules 148 to 159, 240 to 277), Schedules DPM, DOA and
 * DEP (rules 304 to 337) and the links from Schedule BP to Part B-TI. Rule numbers are that
 * document's serials. Schedules the adapter does not write (capital gains, house property, salary,
 * other sources, Chapter VI-A, the tax-paid schedules and loss set-off) are not covered
 * (assumption A-101).
 */
type Json = Record<string, unknown>;

function node(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function at(root: Json | undefined, path: string): unknown {
  return path
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((cursor, key) => node(cursor)?.[key], root);
}

function numberAt(root: Json | undefined, path: string): number | undefined {
  const value = at(root, path);
  return typeof value === 'number' ? value : undefined;
}

export function checkItr3(itr: Json, tolerance: number): PortalRuleViolation[] {
  const out: PortalRuleViolation[] = [];
  const base = '/ITR/ITR3';
  const equal = (
    rule: number,
    pointer: string,
    actual: number | undefined,
    expected: Amt | undefined,
    message: string,
  ): void => {
    if (actual === undefined || expected === undefined) return;
    if (differs(actual, expected, tolerance)) {
      out.push({ rule, pointer, message: `${message} (expected ${expected}, found ${actual})` });
    }
  };
  const sumOf = (root: string, paths: string[]): number | undefined => {
    let total = 0;
    for (const path of paths) {
      const value = numberAt(itr, `${root}/${path}`);
      if (value === undefined) return undefined;
      total += value;
    }
    return total;
  };

  // ---- Part A balance sheet (rules 52 to 60).
  const bs = 'PARTA_BS';
  const source = 'FundSrc';
  const apply = 'FundApply';
  equal(
    52,
    `${base}/${bs}`,
    numberAt(itr, `${bs}/${source}/TotFundSrc`),
    numberAt(itr, `${bs}/${apply}/TotFundApply`),
    'Sources of funds should match total application of funds',
  );
  equal(
    53,
    `${base}/${bs}/${source}/PropFund/TotPropFund`,
    numberAt(itr, `${bs}/${source}/PropFund/TotPropFund`),
    sumOf(`${bs}/${source}/PropFund`, ['PropCap', 'ResrNSurp/TotResrNSurp']),
    "Total of proprietor's fund should be proprietor's capital plus reserves and surplus",
  );
  equal(
    54,
    `${base}/${bs}/${source}/LoanFunds/TotLoanFund`,
    numberAt(itr, `${bs}/${source}/LoanFunds/TotLoanFund`),
    sumOf(`${bs}/${source}/LoanFunds`, ['SecrLoan/TotSecrLoan', 'UnsecrLoan/TotUnSecrLoan']),
    'Total loan funds should be secured plus unsecured loans',
  );
  equal(
    55,
    `${base}/${bs}/${source}/TotFundSrc`,
    numberAt(itr, `${bs}/${source}/TotFundSrc`),
    sumOf(`${bs}/${source}`, [
      'PropFund/TotPropFund',
      'LoanFunds/TotLoanFund',
      'DeferredTax',
      'Advances/TotalAdvances',
    ]),
    "Total of sources of funds should be proprietor's fund, loan funds, deferred tax and advances",
  );
  equal(
    56,
    `${base}/${bs}/${apply}/Investments/TotInvestments`,
    numberAt(itr, `${bs}/${apply}/Investments/TotInvestments`),
    sumOf(`${bs}/${apply}/Investments`, ['LongTermInv/TotLongTermInv', 'TradeInv/TotTradeInv']),
    'Total of investments should be long-term plus short-term investments',
  );
  const current = `${bs}/${apply}/CurrAssetLoanAdv`;
  equal(
    57,
    `${base}/${current}/CurrAsset/TotCurrAsset`,
    numberAt(itr, `${current}/CurrAsset/TotCurrAsset`),
    sumOf(`${current}/CurrAsset`, [
      'Inventories/TotInventries',
      'SndryDebtors',
      'CashOrBankBal/TotCashOrBankBal',
      'OthCurrAsset',
    ]),
    'Total of current assets should be inventories, debtors, cash and bank and other current assets',
  );
  equal(
    58,
    `${base}/${current}/NetCurrAsset`,
    numberAt(itr, `${current}/NetCurrAsset`),
    (numberAt(itr, `${current}/TotCurrAssetLoanAdv`) ?? NaN) -
      (numberAt(itr, `${current}/CurrLiabilitiesProv/TotCurrLiabilitiesProvision`) ?? NaN),
    'Net current assets should be current assets, loans and advances less current liabilities and provisions',
  );
  equal(
    59,
    `${base}/${bs}/${apply}/TotFundApply`,
    numberAt(itr, `${bs}/${apply}/TotFundApply`),
    sumOf(`${bs}/${apply}`, [
      'FixedAsset/TotFixedAsset',
      'Investments/TotInvestments',
      `CurrAssetLoanAdv/NetCurrAsset`,
      'MiscAdjust/TotMiscAdjust',
    ]),
    'Total application of funds should be fixed assets, investments, net current assets and miscellaneous',
  );
  equal(
    60,
    `${base}/${bs}/${source}/Advances/TotalAdvances`,
    numberAt(itr, `${bs}/${source}/Advances/TotalAdvances`),
    sumOf(`${bs}/${source}/Advances`, ['FromPrsn', 'FromOthers']),
    'Total advances should be those from related persons plus those from others',
  );

  // ---- Part A trading account (rules 72, 73, 75, 79).
  const trading = 'TradingAccount';
  equal(
    73,
    `${base}/${trading}/DirectExpenses`,
    numberAt(itr, `${trading}/DirectExpenses`),
    (numberAt(itr, `${trading}/CarriageInward`) ?? 0) +
      (numberAt(itr, `${trading}/PowerAndFuel`) ?? 0) +
      sumItems(at(itr, `${trading}/OtherIncDtls`)),
    'Total direct expenses should be carriage inward, power and fuel and other direct expenses',
  );
  equal(
    75,
    `${base}/${trading}/GrossProfitFrmBusProf`,
    numberAt(itr, `${trading}/GrossProfitFrmBusProf`),
    (numberAt(itr, `${trading}/TardingAccTotCred`) ?? NaN) -
      (numberAt(itr, `${trading}/OpngStckOfFinishedStcks`) ?? 0) -
      (numberAt(itr, `${trading}/Purchases`) ?? 0) -
      (numberAt(itr, `${trading}/DirectExpenses`) ?? 0) -
      (numberAt(itr, `${trading}/DutyTaxPay/ExciseCustomsVAT/TotExciseCustomsVAT`) ?? 0) -
      (numberAt(itr, `${trading}/GoodsCostPrdcdFrmMA`) ?? 0),
    'Gross profit should be total credits less opening stock, purchases, direct expenses, duties and goods produced',
  );

  // ---- Part A profit and loss account (rules 82, 84, 92, 94 to 97).
  const pl = 'PARTA_PL';
  equal(
    82,
    `${base}/${pl}/CreditsToPL/TotCreditsToPL`,
    numberAt(itr, `${pl}/CreditsToPL/TotCreditsToPL`),
    (numberAt(itr, `${pl}/CreditsToPL/GrossProfitTrnsfFrmTrdAcc`) ?? NaN) +
      (numberAt(itr, `${pl}/CreditsToPL/OthIncome/TotOthIncome`) ?? NaN),
    'Total credits to profit and loss should be gross profit plus other income',
  );
  const employee = `${pl}/DebitsToPL/EmployeeComp`;
  equal(
    84,
    `${base}/${employee}/TotEmployeeComp`,
    numberAt(itr, `${employee}/TotEmployeeComp`),
    sumOf(employee, [
      'SalsWages',
      'Bonus',
      'MedExpReimb',
      'LeaveEncash',
      'LeaveTravelBenft',
      'ContToSuperAnnFund',
      'ContToPF',
      'ContToGratFund',
      'ContToOthFund',
      'OthEmpBenftExpdr',
    ]),
    'Compensation to employees should be the sum of its items',
  );
  equal(
    94,
    `${base}/${pl}/DebitsToPL/PBT`,
    numberAt(itr, `${pl}/DebitsToPL/PBT`),
    (numberAt(itr, `${pl}/DebitsToPL/PBIDTA`) ?? NaN) -
      (numberAt(itr, `${pl}/DebitsToPL/InterestExpdrtDtls/InterestExpdr`) ?? NaN) -
      (numberAt(itr, `${pl}/DebitsToPL/DepreciationAmort`) ?? NaN),
    'Net profit before taxes should be PBIDTA less interest and depreciation',
  );
  equal(
    95,
    `${base}/${pl}/TaxProvAppr/ProfitAfterTax`,
    numberAt(itr, `${pl}/TaxProvAppr/ProfitAfterTax`),
    (numberAt(itr, `${pl}/DebitsToPL/PBT`) ?? NaN) -
      (numberAt(itr, `${pl}/TaxProvAppr/ProvForCurrTax`) ?? NaN) -
      (numberAt(itr, `${pl}/TaxProvAppr/ProvDefTax`) ?? NaN),
    'Profit after tax should be profit before tax less the tax provisions',
  );
  equal(
    97,
    `${base}/${pl}/TaxProvAppr/ProprietorAccBalTrf`,
    numberAt(itr, `${pl}/TaxProvAppr/ProprietorAccBalTrf`),
    (numberAt(itr, `${pl}/TaxProvAppr/AmtAvlAppr`) ?? NaN) -
      (numberAt(itr, `${pl}/TaxProvAppr/TrfToReserves`) ?? NaN),
    "Balance carried to the proprietor's account should be the amount available less transfers",
  );

  // ---- Schedule BP (rules 244 to 262, 269) and its links to Part A-OI (251 to 260).
  const bp = 'ITR3ScheduleBP/BusinessIncOthThanSpec';
  const bpPath = (field: string): string =>
    `${base}/ITR3ScheduleBP/BusinessIncOthThanSpec/${field}`;
  equal(
    246,
    bpPath('AdjustedPLOthThanSpecBus'),
    numberAt(itr, `${bp}/AdjustedPLOthThanSpecBus`),
    (numberAt(itr, `${bp}/BalancePLOthThanSpecBus`) ?? NaN) +
      (numberAt(itr, `${bp}/TotExpDebPL`) ?? NaN),
    'A10 should be A6 plus A9',
  );
  equal(
    247,
    bpPath('DepreciationAllowITAct32/TotDeprAllowITAct'),
    numberAt(itr, `${bp}/DepreciationAllowITAct32/TotDeprAllowITAct`),
    sumOf(`${bp}/DepreciationAllowITAct32`, [
      'DepreciationAllowUs32_1_ii',
      'DepreciationAllowUs32_1_i',
    ]),
    'A12iii should be A12i plus A12ii',
  );
  equal(
    248,
    bpPath('AdjustPLAfterDeprOthSpecInc'),
    numberAt(itr, `${bp}/AdjustPLAfterDeprOthSpecInc`),
    (numberAt(itr, `${bp}/AdjustedPLOthThanSpecBus`) ?? NaN) +
      (numberAt(itr, `${bp}/DepreciationDebPLCosAct`) ?? NaN) -
      (numberAt(itr, `${bp}/DepreciationAllowITAct32/TotDeprAllowITAct`) ?? NaN),
    'A13 should be A10 plus A11 less A12iii',
  );
  equal(
    262,
    bpPath('PLAftAdjDedBusOthThanSpec'),
    numberAt(itr, `${bp}/PLAftAdjDedBusOthThanSpec`),
    (numberAt(itr, `${bp}/AdjustPLAfterDeprOthSpecInc`) ?? NaN) +
      (numberAt(itr, `${bp}/TotAfterAddToPLDeprOthSpecInc`) ?? NaN) -
      (numberAt(itr, `${bp}/TotDeductionAmts`) ?? NaN),
    'A34 should be A13 plus A26 less A33',
  );
  const oi = 'PARTA_OI';
  equal(
    251,
    bpPath('AmtDebPLDisallowUs36'),
    numberAt(itr, `${bp}/AmtDebPLDisallowUs36`),
    numberAt(itr, `${oi}/AmtDisallUs36/TotAmtDisallUs36`),
    'A14 should equal the total disallowable under s.36 in Part A-OI',
  );
  equal(
    252,
    bpPath('AmtDebPLDisallowUs37'),
    numberAt(itr, `${bp}/AmtDebPLDisallowUs37`),
    numberAt(itr, `${oi}/AmtDisallUs37/TotAmtDisallUs37`),
    'A15 should equal the total disallowable under s.37 in Part A-OI',
  );
  equal(
    253,
    bpPath('AmtDebPLDisallowUs40'),
    numberAt(itr, `${bp}/AmtDebPLDisallowUs40`),
    numberAt(itr, `${oi}/AmtDisallUs40/TotAmtDisallUs40`),
    'A16 should equal the total disallowable under s.40 in Part A-OI',
  );
  equal(
    254,
    bpPath('AmtDebPLDisallowUs40A'),
    numberAt(itr, `${bp}/AmtDebPLDisallowUs40A`),
    numberAt(itr, `${oi}/AmtDisallUs40A/TotAmtDisallUs40A`),
    'A17 should equal the total disallowable under s.40A in Part A-OI',
  );
  equal(
    255,
    bpPath('AmtDebPLDisallowUs43B'),
    numberAt(itr, `${bp}/AmtDebPLDisallowUs43B`),
    numberAt(itr, `${oi}/AmtDisall43B/AmtUs43B/TotAmtUs43b`),
    'A18 should equal the total disallowable under s.43B in Part A-OI',
  );
  equal(
    259,
    bpPath('AmtDisallUs40NowAllow'),
    numberAt(itr, `${bp}/AmtDisallUs40NowAllow`),
    numberAt(itr, `${oi}/AmtDisallUs40/AmtDisallUs40PyNowAll`),
    'A29 should equal item 8B of Part A-OI',
  );
  equal(
    260,
    bpPath('AmtDisallUs43BNowAllow'),
    numberAt(itr, `${bp}/AmtDisallUs43BNowAllow`),
    numberAt(itr, `${oi}/AmtDisallUs43BPyNowAll/AmtUs43B/TotAmtUs43b`),
    'A30 should equal item 10i of Part A-OI',
  );
  equal(
    277,
    bpPath('ExpDebToPLExemptIncDisAllwUs14A'),
    numberAt(itr, `${bp}/ExpDebToPLExemptIncDisAllwUs14A`),
    numberAt(itr, `${oi}/AmountOfExpDisAllwUs14A`),
    'Item 8b should equal item 16 of Part A-OI',
  );
  equal(
    237,
    bpPath('ProfBfrTaxPL'),
    numberAt(itr, `${bp}/ProfBfrTaxPL`),
    numberAt(itr, `${pl}/DebitsToPL/PBT`),
    'Profit before tax in Schedule BP should equal the profit and loss account',
  );
  equal(
    271,
    bpPath('DepreciationDebPLCosAct'),
    numberAt(itr, `${bp}/DepreciationDebPLCosAct`),
    numberAt(itr, `${pl}/DebitsToPL/DepreciationAmort`),
    'Depreciation debited in Schedule BP should equal the profit and loss account',
  );
  equal(
    240,
    bpPath('DepreciationAllowITAct32/DepreciationAllowUs32_1_ii'),
    numberAt(itr, `${bp}/DepreciationAllowITAct32/DepreciationAllowUs32_1_ii`),
    numberAt(itr, 'ScheduleDEP/SummaryFromDeprSch/TotalDepreciation'),
    'Depreciation allowable should equal item 6 of Schedule DEP',
  );
  equal(
    269,
    `${base}/ITR3ScheduleBP/IncChrgUnHdProftGain`,
    numberAt(itr, 'ITR3ScheduleBP/IncChrgUnHdProftGain'),
    (numberAt(itr, `${bp}/NetPLBusOthThanSpec7A7B7C`) ?? NaN) +
      (numberAt(itr, 'ITR3ScheduleBP/SpecBusinessInc/AdjustedPLFrmSpecuBus') ?? 0) +
      (numberAt(itr, 'ITR3ScheduleBP/SpecifiedBusinessInc/PLFrmSpecifiedBus') ?? 0),
    'D should be A37 plus B42 plus C48',
  );

  // ---- Part A-OI totals (rules 153 to 157).
  equal(
    153,
    `${base}/${oi}/AmtDisallUs36/TotAmtDisallUs36`,
    numberAt(itr, `${oi}/AmtDisallUs36/TotAmtDisallUs36`),
    sumValues(node(at(itr, `${oi}/AmtDisallUs36`)), 'TotAmtDisallUs36'),
    'Total disallowable under s.36 should be the sum of its items',
  );
  equal(
    155,
    `${base}/${oi}/AmtDisallUs40/TotAmtDisallUs40`,
    numberAt(itr, `${oi}/AmtDisallUs40/TotAmtDisallUs40`),
    sumValues(node(at(itr, `${oi}/AmtDisallUs40`)), 'TotAmtDisallUs40', ['AmtDisallUs40PyNowAll']),
    'Total disallowable under s.40 should be the sum of its items',
  );
  equal(
    156,
    `${base}/${oi}/AmtDisallUs40A/TotAmtDisallUs40A`,
    numberAt(itr, `${oi}/AmtDisallUs40A/TotAmtDisallUs40A`),
    sumValues(node(at(itr, `${oi}/AmtDisallUs40A`)), 'TotAmtDisallUs40A'),
    'Total disallowable under s.40A should be the sum of its items',
  );

  // ---- Depreciation schedules (rules 304 to 308, 316 to 321, 325 to 327).
  for (const [schedule, rows] of [
    ['ScheduleDPM', collectRows(node(at(itr, 'ScheduleDPM')))],
    ['ScheduleDOA', collectRows(node(at(itr, 'ScheduleDOA')))],
  ] as const) {
    const isDpm = schedule === 'ScheduleDPM';
    for (const row of rows) {
      const first = row.node['WDVFirstDay'];
      const adjustment = row.node['AdjustmentSec115BAC'];
      const additions = row.node['AdditionsGrThan180Days'];
      const realised = row.node['RealizationTotalPeriod'];
      const fullBase = row.node['FullRateDeprAmt'];
      if (
        typeof first === 'number' &&
        typeof additions === 'number' &&
        typeof realised === 'number' &&
        typeof fullBase === 'number'
      ) {
        equal(
          isDpm ? 304 : 316,
          `${base}/${schedule}/${row.path}/FullRateDeprAmt`,
          fullBase,
          Math.max(
            0,
            first + (typeof adjustment === 'number' ? adjustment : 0) + additions - realised,
          ),
          'The amount for depreciation at full rate should be the opening value plus additions less realisation',
        );
      }
      const half = row.node['HalfRateDeprAmt'];
      const lessThan = row.node['AdditionsLessThan180Days'];
      const realisedHalf = row.node['RealizationPeriodLessThan180days'];
      if (
        typeof half === 'number' &&
        typeof lessThan === 'number' &&
        typeof realisedHalf === 'number'
      ) {
        equal(
          isDpm ? 305 : 317,
          `${base}/${schedule}/${row.path}/HalfRateDeprAmt`,
          half,
          Math.max(0, lessThan - realisedHalf),
          'The amount for depreciation at half rate should be additions less realisation',
        );
      }
      const total = row.node['TotalDepreciation'];
      const atFull = row.node['DepreciationAtFullRate'];
      const atHalf = row.node['DepreciationAtHalfRate'];
      if (typeof total === 'number' && typeof atFull === 'number' && typeof atHalf === 'number') {
        equal(
          isDpm ? 306 : 318,
          `${base}/${schedule}/${row.path}/TotalDepreciation`,
          total,
          atFull + atHalf,
          'Total depreciation should be depreciation at full and half rates',
        );
      }
      const last = row.node['WDVLastDay'];
      if (
        typeof last === 'number' &&
        typeof fullBase === 'number' &&
        typeof half === 'number' &&
        typeof total === 'number'
      ) {
        equal(
          isDpm ? 308 : 321,
          `${base}/${schedule}/${row.path}/WDVLastDay`,
          last,
          Math.max(0, fullBase + half - total),
          'The written-down value on the last day should be the bases less depreciation',
        );
      }
    }
  }
  const dep = 'ScheduleDEP/SummaryFromDeprSch';
  equal(
    325,
    `${base}/ScheduleDEP/SummaryFromDeprSch/PlantMachinerySummary/TotPlntMach`,
    numberAt(itr, `${dep}/PlantMachinerySummary/TotPlntMach`),
    sumValues(node(at(itr, `${dep}/PlantMachinerySummary`)), 'TotPlntMach'),
    'Total depreciation on plant and machinery should be the sum of its blocks',
  );
  equal(
    326,
    `${base}/ScheduleDEP/SummaryFromDeprSch/BuildingSummary/TotBuildng`,
    numberAt(itr, `${dep}/BuildingSummary/TotBuildng`),
    sumValues(node(at(itr, `${dep}/BuildingSummary`)), 'TotBuildng'),
    'Total depreciation on buildings should be the sum of its blocks',
  );
  equal(
    327,
    `${base}/ScheduleDEP/SummaryFromDeprSch/TotalDepreciation`,
    numberAt(itr, `${dep}/TotalDepreciation`),
    (numberAt(itr, `${dep}/PlantMachinerySummary/TotPlntMach`) ?? 0) +
      (numberAt(itr, `${dep}/BuildingSummary/TotBuildng`) ?? 0) +
      (numberAt(itr, `${dep}/FurnitureSummary`) ?? 0) +
      (numberAt(itr, `${dep}/IntangibleAssetSummary`) ?? 0) +
      (numberAt(itr, `${dep}/ShipsSummary`) ?? 0),
    'Total depreciation should be the sum of the summaries',
  );

  // ---- Links to Part B-TI (rules 561 and the Part B-TI identities).
  equal(
    561,
    `${base}/ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrUnderThatHead`,
    numberAt(itr, 'ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrUnderThatHead'),
    numberAt(itr, 'ITR3ScheduleBP/BusinessIncOthThanSpec/NetPLBusOthThanSpec7A7B7C'),
    'Business income in Schedule CYLA should equal A37 of Schedule BP',
  );
  const ti = 'PartB-TI';
  equal(
    930,
    `${base}/${ti}/ProfBusGain/ProfGainNoSpecBus`,
    numberAt(itr, `${ti}/ProfBusGain/ProfGainNoSpecBus`),
    numberAt(itr, 'ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrAfterSetOff'),
    'Business income in Part B-TI should be the income left after set-off in Schedule CYLA',
  );
  return out;
}

function sumItems(rows: unknown): number {
  if (!Array.isArray(rows)) return 0;
  return rows.reduce<number>((total, row) => {
    const amount = node(row)?.['Amount'];
    return total + (typeof amount === 'number' ? amount : 0);
  }, 0);
}

/** The sum of every numeric field of a section except its total and the named exclusions. */
function sumValues(
  section: Json | undefined,
  totalKey: string,
  exclude: string[] = [],
): number | undefined {
  if (!section) return undefined;
  let total = 0;
  for (const [key, value] of Object.entries(section)) {
    if (key === totalKey || exclude.includes(key)) continue;
    if (typeof value === 'number') total += value;
  }
  return total;
}

/** Every `DepreciationDetail` row of a depreciation schedule, with the path that leads to it. */
function collectRows(section: Json | undefined, prefix = ''): Array<{ path: string; node: Json }> {
  if (!section) return [];
  const rows: Array<{ path: string; node: Json }> = [];
  for (const [key, value] of Object.entries(section)) {
    const child = node(value);
    if (!child) continue;
    if (key === 'DepreciationDetail') rows.push({ path: `${prefix}${key}`, node: child });
    else rows.push(...collectRows(child, `${prefix}${key}/`));
  }
  return rows;
}

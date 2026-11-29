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

const VIA_PART_B = [
  'Section80C',
  'Section80CCC',
  'Section80CCDEmployeeOrSE',
  'Section80CCD1B',
  'Section80CCDEmployer',
  'Section80D',
  'Section80DD',
  'Section80DDB',
  'Section80E',
  'Section80EE',
  'Section80EEA',
  'Section80EEB',
  'Section80G',
  'Section80GG',
  'Section80GGA',
  'Section80GGC',
];
const VIA_PART_CA_D = ['Section80TTA', 'Section80TTB', 'Section80U', 'AnyOthSec80CCH'];
const VIA_PART_C = [
  'Section80IA',
  'Section80IAB',
  'Section80IB',
  'Section80IBA',
  'Section80IC',
  'Section80JJA',
  'Section80JJAA',
  'Section80QQB',
  'Section80RRB',
];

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

  // ---- Part A manufacturing account (rules 61 to 66, 68).
  const mfg = 'ManufacturingAccount';
  if (at(itr, mfg) !== undefined) {
    const o = `${mfg}/OpeningInventory`;
    equal(
      61,
      `${base}/${o}/OpngInvntryTotal`,
      numberAt(itr, `${o}/OpngInvntryTotal`),
      (numberAt(itr, `${o}/OpngStckRawMat`) ?? 0) + (numberAt(itr, `${o}/OpngStckWrkinPrgrs`) ?? 0),
      'Total opening inventory should be raw material plus work in progress',
    );
    equal(
      62,
      `${base}/${o}/DirectExpenses`,
      numberAt(itr, `${o}/DirectExpenses`),
      sumOf(o, ['CarriageInward', 'PowerAndFuel', 'OthDirectExpenses']),
      'Total direct expenses should be the sum of their break-up',
    );
    equal(
      63,
      `${base}/${o}/TotalFactoryOverheads`,
      numberAt(itr, `${o}/TotalFactoryOverheads`),
      sumOf(o, [
        'IndirectWages',
        'FactoryRentAndRates',
        'FactoryInsurance',
        'FactoryFuelAndPower',
        'FactoryGeneralExpenses',
        'DeprctnOfFactoryMachinery',
      ]),
      'Total factory overheads should be the sum of their break-up',
    );
    equal(
      64,
      `${base}/${o}/TotalDebtsManfctrngAcc`,
      numberAt(itr, `${o}/TotalDebtsManfctrngAcc`),
      sumOf(o, [
        'OpngInvntryTotal',
        'Purchases',
        'DirectWages',
        'DirectExpenses',
        'TotalFactoryOverheads',
      ]),
      'Total debits to the manufacturing account should be inventory, purchases, wages, direct expenses and overheads',
    );
    equal(
      65,
      `${base}/${mfg}/ClosingStock/ClsngStckTotal`,
      numberAt(itr, `${mfg}/ClosingStock/ClsngStckTotal`),
      sumOf(`${mfg}/ClosingStock`, ['ClsngStckRawMaterial', 'ClsngStckWrkInPrgrs']),
      'Total closing stock should be raw material plus work in progress',
    );
    equal(
      66,
      `${base}/${mfg}/CostOfGoodsPrdcd`,
      numberAt(itr, `${mfg}/CostOfGoodsPrdcd`),
      (numberAt(itr, `${o}/TotalDebtsManfctrngAcc`) ?? NaN) -
        (numberAt(itr, `${mfg}/ClosingStock/ClsngStckTotal`) ?? NaN),
      'Cost of goods produced should be total debits less closing stock',
    );
    equal(
      68,
      `${base}/TradingAccount/GoodsCostPrdcdFrmMA`,
      numberAt(itr, 'TradingAccount/GoodsCostPrdcdFrmMA'),
      numberAt(itr, `${mfg}/CostOfGoodsPrdcd`),
      'Cost of goods produced in the trading account should equal the manufacturing account',
    );
  }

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
    (numberAt(itr, `${pl}/DebitsToPL/DepreciationAmort`) ?? NaN) +
      (numberAt(itr, 'ManufacturingAccount/OpeningInventory/DeprctnOfFactoryMachinery') ?? 0),
    'Depreciation debited in Schedule BP should equal the profit and loss account plus the factory machinery',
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

  // ---- Loss schedules, the business row (rules 557 to 575, 584 to 629, 931 to 934).
  const n = (path: string): number => numberAt(itr, path) ?? 0;
  const businessProfit = Math.max(
    numberAt(itr, 'ITR3ScheduleBP/BusinessIncOthThanSpec/NetPLBusOthThanSpec7A7B7C') ?? 0,
    0,
  );
  equal(
    561,
    `${base}/ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrUnderThatHead`,
    numberAt(itr, 'ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrUnderThatHead'),
    businessProfit,
    'Business income in Schedule CYLA should equal A37 of Schedule BP (a loss is carried in the totals)',
  );
  const cyla = 'ScheduleCYLA';
  equal(
    571,
    `${base}/${cyla}/Salary/IncCYLA/IncOfCurYrUnderThatHead`,
    numberAt(itr, `${cyla}/Salary/IncCYLA/IncOfCurYrUnderThatHead`),
    numberAt(itr, 'ScheduleS/TotIncUnderHeadSalaries'),
    'Salary income in Schedule CYLA should equal the income under the head salaries in Schedule S',
  );
  const hpTotal = numberAt(itr, 'ScheduleHP/TotalIncomeChargeableUnHP');
  equal(
    552,
    `${base}/${cyla}/HP/IncCYLA/IncOfCurYrUnderThatHead`,
    numberAt(itr, `${cyla}/HP/IncCYLA/IncOfCurYrUnderThatHead`),
    hpTotal === undefined ? undefined : Math.max(hpTotal, 0),
    'House property income in Schedule CYLA should equal the income chargeable in Schedule HP',
  );
  equal(
    560,
    `${base}/${cyla}/BusProfExclSpecProf/IncCYLA/IncOfCurYrAfterSetOff`,
    numberAt(itr, `${cyla}/BusProfExclSpecProf/IncCYLA/IncOfCurYrAfterSetOff`),
    n(`${cyla}/BusProfExclSpecProf/IncCYLA/IncOfCurYrUnderThatHead`) -
      n(`${cyla}/BusProfExclSpecProf/IncCYLA/HPlossCurYrSetoff`) -
      n(`${cyla}/BusProfExclSpecProf/IncCYLA/OthSrcLossNoRaceHorseSetoff`),
    'Income remaining after set-off in Schedule CYLA should be the income less the losses set off',
  );
  if (n(`${cyla}/TotalLossSetOff/TotBusLossSetoff`) > n(`${cyla}/TotalCurYr/TotBusLoss`)) {
    out.push({
      rule: 574,
      pointer: `${base}/${cyla}/TotalLossSetOff/TotBusLossSetoff`,
      message:
        "In Schedule CYLA, 'Total loss set off' cannot be more than the 'Loss to be set off'",
    });
  }
  equal(
    575,
    `${base}/${cyla}/LossRemAftSetOff/BalBusLossAftSetoff`,
    numberAt(itr, `${cyla}/LossRemAftSetOff/BalBusLossAftSetoff`),
    Math.max(n(`${cyla}/TotalCurYr/TotBusLoss`) - n(`${cyla}/TotalLossSetOff/TotBusLossSetoff`), 0),
    'Loss remaining after set-off should be the loss less the loss set off',
  );
  const bfla = 'ScheduleBFLA';
  const bfRow = `${bfla}/BusProfExclSpecProf/IncBFLA`;
  const bfOffsets =
    n(`${bfRow}/BFlossPrevYrUndSameHeadSetoff`) +
    n(`${bfRow}/BFUnabsorbedDeprSetoff`) +
    n(`${bfRow}/BFAllUs35Cl4Setoff`);
  equal(
    609,
    `${base}/${bfRow}/IncOfCurYrAfterSetOffBFLosses`,
    numberAt(itr, `${bfRow}/IncOfCurYrAfterSetOffBFLosses`),
    n(`${bfRow}/IncOfCurYrUndHeadFromCYLA`) - bfOffsets,
    'In Schedule BFLA, the income remaining should be column 1 less columns 2, 3 and 4',
  );
  if (bfOffsets > n(`${bfRow}/IncOfCurYrUndHeadFromCYLA`)) {
    out.push({
      rule: 608,
      pointer: `${base}/${bfRow}`,
      message: 'In Schedule BFLA, the sum of columns 2, 3 and 4 should not exceed column 1',
    });
  }
  equal(
    589,
    `${base}/${bfla}/TotalBFLossSetOff/TotBFLossSetoff`,
    numberAt(itr, `${bfla}/TotalBFLossSetOff/TotBFLossSetoff`),
    n(`${bfRow}/BFlossPrevYrUndSameHeadSetoff`) +
      n(`${bfla}/HP/IncBFLA/BFlossPrevYrUndSameHeadSetoff`),
    'In Schedule BFLA, the total of brought-forward loss set off should be the sum of its rows',
  );
  equal(
    592,
    `${base}/${bfla}/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`,
    numberAt(itr, `${bfla}/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`),
    numberAt(itr, 'ITR3ScheduleUD/TotCurYrdepritSetoffInc'),
    'Brought-forward depreciation set off in Schedule BFLA should be the same as in Schedule UD',
  );
  const cflSummary = (name: string): number | undefined =>
    numberAt(itr, `ScheduleCFL/${name}/LossSummaryDetail/BusLossOthThanSpecLossCF`);
  equal(
    585,
    `${base}/ScheduleCFL/AdjTotBFLossInBFLA/LossSummaryDetail/BusLossOthThanSpecLossCF`,
    cflSummary('AdjTotBFLossInBFLA'),
    n(`${bfRow}/BFlossPrevYrUndSameHeadSetoff`),
    'Business loss adjusted in Schedule CFL should equal the brought-forward loss set off in Schedule BFLA',
  );
  const cflRows: Array<{ path: string; node: Json }> = [];
  for (const [key, value] of Object.entries(node(at(itr, 'ScheduleCFL')) ?? {})) {
    const detail = node(node(value)?.['CarryFwdLossDetail']);
    if (detail) cflRows.push({ path: `ScheduleCFL/${key}/CarryFwdLossDetail`, node: detail });
  }
  let rowTotal = 0;
  for (const row of cflRows) {
    const num = (key: string): number => {
      const value = row.node[key];
      return typeof value === 'number' ? value : 0;
    };
    rowTotal += num('BusLossOthThanSpecLossCF');
    equal(
      621,
      `${base}/${row.path}/BusLossOthThanSpecLossCF`,
      num('BusLossOthThanSpecLossCF'),
      num('BrtFwdBusLoss') - num('AdjustAccTax115BACAmt'),
      'In Schedule CFL, 5c should be 5a less 5b',
    );
  }
  equal(
    622,
    `${base}/ScheduleCFL/TotalOfBFLossesEarlierYrs`,
    cflSummary('TotalOfBFLossesEarlierYrs'),
    rowTotal,
    'Total of brought-forward losses should be the amount in the individual assessment years',
  );
  if ((cflSummary('AdjTotBFLossInBFLA') ?? 0) > (cflSummary('TotalOfBFLossesEarlierYrs') ?? 0)) {
    out.push({
      rule: 611,
      pointer: `${base}/${bfRow}/BFlossPrevYrUndSameHeadSetoff`,
      message:
        'The brought-forward loss set off in Schedule BFLA should not exceed the brought-forward losses in Schedule CFL',
    });
  }
  equal(
    623,
    `${base}/ScheduleCFL/TotalLossCFSummary`,
    cflSummary('TotalLossCFSummary'),
    Math.max(
      (cflSummary('TotalOfBFLossesEarlierYrs') ?? 0) -
        (cflSummary('AdjTotBFLossInBFLA') ?? 0) +
        (cflSummary('CurrentAYloss') ?? 0),
      0,
    ),
    'In Schedule CFL, the total to carry forward should be brought forward less adjusted plus the year',
  );
  const houseSummary = (name: string): number | undefined =>
    numberAt(itr, `ScheduleCFL/${name}/LossSummaryDetail/TotalHPPTILossCF`);
  equal(
    617,
    `${base}/ScheduleCFL/CurrentAYloss/LossSummaryDetail/TotalHPPTILossCF`,
    houseSummary('CurrentAYloss'),
    n(`${cyla}/LossRemAftSetOff/BalHPlossCurYrAftSetoff`),
    'House property loss in Schedule CFL should equal the house property loss remaining after set-off in Schedule CYLA',
  );
  equal(
    584,
    `${base}/ScheduleCFL/AdjTotBFLossInBFLA/LossSummaryDetail/TotalHPPTILossCF`,
    houseSummary('AdjTotBFLossInBFLA'),
    n(`${bfla}/HP/IncBFLA/BFlossPrevYrUndSameHeadSetoff`),
    'House property loss adjusted in Schedule CFL should equal the set-off in Schedule BFLA',
  );
  equal(
    623,
    `${base}/ScheduleCFL/TotalLossCFSummary/LossSummaryDetail/TotalHPPTILossCF`,
    houseSummary('TotalLossCFSummary'),
    Math.max(
      (houseSummary('TotalOfBFLossesEarlierYrs') ?? 0) -
        (houseSummary('AdjTotBFLossInBFLA') ?? 0) +
        (houseSummary('CurrentAYloss') ?? 0),
      0,
    ),
    'In Schedule CFL, the house property loss to carry forward should be brought forward less adjusted plus the year',
  );
  for (const row of [
    'Salary',
    'HP',
    'OthSrcExclRaceHorse',
    'STCG20Per',
    'STCGAppRate',
    'LTCG12_5Per',
  ]) {
    const cut =
      n(`${cyla}/${row}/IncCYLA/HPlossCurYrSetoff`) +
      n(`${cyla}/${row}/IncCYLA/BusLossSetoff`) +
      n(`${cyla}/${row}/IncCYLA/OthSrcLossNoRaceHorseSetoff`);
    equal(
      560,
      `${base}/${cyla}/${row}/IncCYLA/IncOfCurYrAfterSetOff`,
      numberAt(itr, `${cyla}/${row}/IncCYLA/IncOfCurYrAfterSetOff`),
      n(`${cyla}/${row}/IncCYLA/IncOfCurYrUnderThatHead`) - cut,
      'Income remaining after set-off in Schedule CYLA should be the income less the losses set off',
    );
  }
  equal(
    930,
    `${base}/PartB-TI/CurrentYearLoss`,
    numberAt(itr, 'PartB-TI/CurrentYearLoss'),
    n(`${cyla}/TotalLossSetOff/TotHPlossCurYrSetoff`) +
      n(`${cyla}/TotalLossSetOff/TotBusLossSetoff`) +
      n(`${cyla}/TotalLossSetOff/TotOthSrcLossNoRaceHorseSetoff`),
    'Losses of the year set off in Part B-TI should equal the total losses set off in Schedule CYLA',
  );
  const timely = numberAt(itr, 'PartA_GEN1/FilingStatus/ReturnFileSec') === 11;
  if (timely) {
    equal(
      618,
      `${base}/ScheduleCFL/CurrentAYloss`,
      cflSummary('CurrentAYloss'),
      n(`${cyla}/LossRemAftSetOff/BalBusLossAftSetoff`),
      'Business loss in Schedule CFL should equal the business loss remaining after set-off in Schedule CYLA',
    );
  }
  const ud = 'ITR3ScheduleUD';
  const udRaw = at(itr, `${ud}/ScheduleUD`);
  const column = { c3: 0, c4: 0, c5: 0 };
  (Array.isArray(udRaw) ? udRaw : []).forEach((raw: unknown, index: number) => {
    const row = node(raw);
    if (!row) return;
    const num = (key: string): number => {
      const value = row[key];
      return typeof value === 'number' ? value : 0;
    };
    column.c3 += num('AmtBFUD');
    column.c4 += num('AmtDeprSOCY');
    column.c5 += num('BalCFNY');
    const pointer = `${base}/${ud}/ScheduleUD/${index}`;
    if (num('AmtDeprSOCY') > num('AmtBFUD') - num('AdjustAccTax115BACAmt')) {
      out.push({
        rule: 625,
        pointer,
        message: 'In Schedule UD, column 4 cannot be more than column 3 less 3a in any row',
      });
    }
    equal(
      626,
      `${pointer}/BalCFNY`,
      num('BalCFNY'),
      num('AmtBFUD') - num('AdjustAccTax115BACAmt') - num('AmtDeprSOCY'),
      'In Schedule UD, column 5 should be column 3 less 3a less column 4',
    );
  });
  equal(
    628,
    `${base}/${ud}/TotBFUDepritAmt`,
    numberAt(itr, `${ud}/TotBFUDepritAmt`),
    column.c3,
    'In Schedule UD, the total of column 3 should be the sum of the rows',
  );
  equal(
    628,
    `${base}/${ud}/TotCurYrdepritSetoffInc`,
    numberAt(itr, `${ud}/TotCurYrdepritSetoffInc`),
    column.c4,
    'In Schedule UD, the total of column 4 should be the sum of the rows',
  );
  equal(
    628,
    `${base}/${ud}/TotDepritBalCFNY`,
    numberAt(itr, `${ud}/TotDepritBalCFNY`),
    column.c5,
    'In Schedule UD, the total of column 5 should be the sum of the rows',
  );
  const allowedDepreciation = numberAt(
    itr,
    'ITR3ScheduleBP/BusinessIncOthThanSpec/DepreciationAllowITAct32/TotDeprAllowITAct',
  );
  if (
    allowedDepreciation !== undefined &&
    (numberAt(itr, `${ud}/CurBalCFNY`) ?? 0) > allowedDepreciation
  ) {
    out.push({
      rule: 629,
      pointer: `${base}/${ud}/CurBalCFNY`,
      message:
        'In Schedule UD, the balance for the current assessment year should not exceed the depreciation allowable in Schedule BP',
    });
  }

  // ---- Links to Part B-TI.
  const ti = 'PartB-TI';
  equal(
    930,
    `${base}/${ti}/ProfBusGain/ProfGainNoSpecBus`,
    numberAt(itr, `${ti}/ProfBusGain/ProfGainNoSpecBus`),
    numberAt(itr, 'ScheduleCYLA/BusProfExclSpecProf/IncCYLA/IncOfCurYrAfterSetOff'),
    'Business income in Part B-TI should be the income left after set-off in Schedule CYLA',
  );
  equal(
    931,
    `${base}/${ti}/BroughtFwdLossesSetoff`,
    numberAt(itr, `${ti}/BroughtFwdLossesSetoff`),
    n(`${bfla}/TotalBFLossSetOff/TotBFLossSetoff`) +
      n(`${bfla}/TotalBFLossSetOff/TotUnabsorbedDeprSetoff`) +
      n(`${bfla}/TotalBFLossSetOff/TotAllUs35cl4Setoff`),
    'Brought-forward losses set off in Part B-TI should be the total in Schedule BFLA',
  );
  equal(
    932,
    `${base}/${ti}/GrossTotalIncome`,
    numberAt(itr, `${ti}/GrossTotalIncome`),
    n(`${ti}/BalanceAfterSetoffLosses`) - n(`${ti}/BroughtFwdLossesSetoff`),
    'Gross total income should be the balance after set-off less the brought-forward losses set off',
  );
  if (timely) {
    equal(
      934,
      `${base}/${ti}/LossesOfCurrentYearCarriedFwd`,
      numberAt(itr, `${ti}/LossesOfCurrentYearCarriedFwd`),
      (cflSummary('CurrentAYloss') ?? 0) + (houseSummary('CurrentAYloss') ?? 0),
      'Losses of the year to be carried forward should equal the total of current-year losses in Schedule CFL',
    );
  }
  // ---- Schedule VIA (rules 790, 791, 793, 942, 943).
  const viaPart = (group: string, fields: string[]): number =>
    fields.reduce((total, key) => total + n(`ScheduleVIA/${group}/${key}`), 0);
  for (const group of ['DeductUndChapVIA', 'UsrDeductUndChapVIA']) {
    if (at(itr, `ScheduleVIA/${group}`) === undefined) continue;
    equal(
      790,
      `${base}/ScheduleVIA/${group}/TotPartBchapterVIA`,
      numberAt(itr, `ScheduleVIA/${group}/TotPartBchapterVIA`),
      viaPart(group, VIA_PART_B),
      'In Chapter VI-A, Part B should equal the individual deductions claimed',
    );
    equal(
      791,
      `${base}/ScheduleVIA/${group}/TotPartCAandDchapterVIA`,
      numberAt(itr, `ScheduleVIA/${group}/TotPartCAandDchapterVIA`),
      viaPart(group, VIA_PART_CA_D),
      'In Chapter VI-A, Parts CA and D should equal the individual deductions claimed',
    );
    equal(
      793,
      `${base}/ScheduleVIA/${group}/TotPartCchapterVIA`,
      numberAt(itr, `ScheduleVIA/${group}/TotPartCchapterVIA`),
      viaPart(group, VIA_PART_C),
      'In Chapter VI-A, Part C should equal the total of its sections',
    );
  }
  equal(
    942,
    `${base}/PartB-TI/DeductionsUndSchVIADtl/PartBchapterVIA`,
    numberAt(itr, 'PartB-TI/DeductionsUndSchVIADtl/PartBchapterVIA'),
    n('ScheduleVIA/DeductUndChapVIA/TotPartBchapterVIA') +
      n('ScheduleVIA/DeductUndChapVIA/TotPartCAandDchapterVIA'),
    'Part B-TI deductions 12(a) should equal Parts B and CA and D of Schedule VIA',
  );
  equal(
    943,
    `${base}/PartB-TI/DeductionsUndSchVIADtl/PartCchapterVIA`,
    numberAt(itr, 'PartB-TI/DeductionsUndSchVIADtl/PartCchapterVIA'),
    n('ScheduleVIA/DeductUndChapVIA/TotPartCchapterVIA'),
    'Part B-TI deductions 12(b) should equal Part C of Schedule VIA',
  );
  equal(
    935,
    `${base}/PartB-TI/TotalIncome`,
    numberAt(itr, 'PartB-TI/TotalIncome'),
    Math.max(
      n('PartB-TI/GrossTotalIncome') - n('PartB-TI/DeductionsUndSchVIADtl/TotDeductUndSchVIA'),
      0,
    ),
    'Total income should be gross total income less Chapter VI-A deductions',
  );

  // ---- Taxes paid and the schedules behind them (rules 961, 971, 986, 987, 1003 to 1011, 1023, 1029).
  const paidRoot = 'PartB_TTI/TaxPaid/TaxesPaid';
  const rowsOf = (path: string): Json[] => {
    const raw = at(itr, path);
    return Array.isArray(raw)
      ? raw.map((row) => node(row)).filter((row): row is Json => !!row)
      : [];
  };
  const field = (row: Json, key: string): number => {
    const value = row[key];
    return typeof value === 'number' ? value : 0;
  };
  const salaryRows = rowsOf('ScheduleTDS1/TDSonSalary');
  const otherRows = rowsOf('ScheduleTDS2/TDSOthThanSalaryDtls');
  const tcsRows = rowsOf('ScheduleTCS/TCS');
  const challanRows = rowsOf('ScheduleIT/TaxPayment');
  const tdsSalaryTotal = salaryRows.reduce((total, row) => total + field(row, 'TotalTDSSal'), 0);
  const claimedOf = (row: Json, key: string): number =>
    field(node(row['TaxDeductCreditDtls']) ?? {}, key);
  const tdsOtherTotal = otherRows.reduce(
    (total, row) => total + claimedOf(row, 'TaxClaimedOwnHands'),
    0,
  );
  if (at(itr, 'ScheduleTDS1') !== undefined) {
    equal(
      1003,
      `${base}/ScheduleTDS1/TotalTDSonSalaries`,
      numberAt(itr, 'ScheduleTDS1/TotalTDSonSalaries'),
      tdsSalaryTotal,
      'In Schedule TDS1, the total tax deducted should be the sum of the rows',
    );
  }
  if (at(itr, 'ScheduleTDS2') !== undefined) {
    equal(
      1004,
      `${base}/ScheduleTDS2/TotalTDSonOthThanSals`,
      numberAt(itr, 'ScheduleTDS2/TotalTDSonOthThanSals'),
      tdsOtherTotal,
      'In Schedule TDS2, the total of TDS credit claimed should be the sum of the rows',
    );
  }
  otherRows.forEach((row, index) => {
    const pointer = `${base}/ScheduleTDS2/TDSOthThanSalaryDtls/${index}`;
    const claimed = claimedOf(row, 'TaxClaimedOwnHands');
    if (claimed > claimedOf(row, 'TaxDeductedOwnHands')) {
      out.push({
        rule: 1011,
        pointer,
        message: 'In Schedule TDS2, TDS claimed shall not exceed TDS deducted',
      });
    }
    if (claimed > field(row, 'GrossAmount')) {
      out.push({
        rule: 1007,
        pointer,
        message: 'In Schedule TDS2, TDS claimed cannot be more than the gross income disclosed',
      });
    }
    if (typeof row['TDSSection'] === 'string' && row['TDSSection'] === '192') {
      out.push({
        rule: 1021,
        pointer,
        message: 'Section 192 belongs to Schedule TDS1, not Schedule TDS2',
      });
    }
  });
  if (at(itr, 'ScheduleTCS') !== undefined) {
    equal(
      1023,
      `${base}/ScheduleTCS/TotalSchTCS`,
      numberAt(itr, 'ScheduleTCS/TotalSchTCS'),
      tcsRows.reduce(
        (total, row) =>
          total + field(node(row['TCSClaimedThisYearDtls']) ?? {}, 'TCSAmtCollOwnHand'),
        0,
      ),
      'In Schedule TCS, the total TCS claimed should be the sum of the rows',
    );
  }
  tcsRows.forEach((row, index) => {
    const pointer = `${base}/ScheduleTCS/TCS/${index}`;
    const collected = field(node(row['TCSCurrFYDtls']) ?? {}, 'TCSAmtCollOwnHand');
    const claimed = field(node(row['TCSClaimedThisYearDtls']) ?? {}, 'TCSAmtCollOwnHand');
    if (claimed > collected) {
      out.push({
        rule: 1022,
        pointer,
        message: 'In Schedule TCS, TCS claimed cannot be more than the tax collected',
      });
    }
    equal(
      1029,
      `${pointer}/AmtCarriedFwd`,
      field(row, 'AmtCarriedFwd'),
      field(row, 'BroughtFwdTDSAmt') + collected - claimed,
      'In Schedule TCS, TCS credit carried forward should be brought forward plus collected less claimed',
    );
  });
  if (at(itr, 'PartB_TTI/TaxPaid/TaxesPaid') !== undefined) {
    equal(
      987,
      `${base}/${paidRoot}/TDS`,
      numberAt(itr, `${paidRoot}/TDS`),
      tdsSalaryTotal + tdsOtherTotal,
      'Part B-TTI TDS should equal the totals of Schedules TDS1 and TDS2',
    );
    equal(
      986,
      `${base}/${paidRoot}/TCS`,
      numberAt(itr, `${paidRoot}/TCS`),
      tcsRows.reduce(
        (total, row) =>
          total + field(node(row['TCSClaimedThisYearDtls']) ?? {}, 'TCSAmtCollOwnHand'),
        0,
      ),
      'Part B-TTI TCS should equal the total of Schedule TCS',
    );
    equal(
      961,
      `${base}/${paidRoot}`,
      n(`${paidRoot}/AdvanceTax`) + n(`${paidRoot}/SelfAssessmentTax`),
      challanRows.reduce((total, row) => total + field(row, 'Amt'), 0),
      'Advance and self-assessment tax in Part B-TTI should equal the challans in Schedule IT',
    );
    equal(
      971,
      `${base}/${paidRoot}/TotalTaxesPaid`,
      numberAt(itr, `${paidRoot}/TotalTaxesPaid`),
      n(`${paidRoot}/AdvanceTax`) +
        n(`${paidRoot}/TDS`) +
        n(`${paidRoot}/TCS`) +
        n(`${paidRoot}/SelfAssessmentTax`),
      'Total taxes paid should be the sum of advance tax, TDS, TCS and self-assessment tax',
    );
  }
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

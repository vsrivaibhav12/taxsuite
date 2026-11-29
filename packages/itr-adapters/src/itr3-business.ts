import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { parseMoney, type Decimal } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';
import { ITR3_ZERO_SKELETON } from './itr3-skeleton.generated';
import type { StatementMappingResult } from './itr3-statements';

/**
 * Part A-OI, Schedule BP, the depreciation schedules (DPM, DOA, DEP) and Schedule UD of ITR-3, from
 * the engine's business-books detail (assumptions A-099 and A-100, owner-unverified). Every figure
 * is a whole rupee added from rounded leaves, as the portal's own rules re-add them (rules 148 to
 * 159, 240 to 277 and 304 to 337 of the ITR-3 validation rules V1.0).
 *
 * Not written, and reported as a gap so the draft cannot be filed from: any business loss, brought
 * forward loss or unabsorbed depreciation (the CYLA, BFLA, CFL and UD set-off columns), a s.35 or
 * s.35AD claim (Schedule ESR and the specified-business columns), presumptive income beside books,
 * and speculative income.
 */
type BusinessBooks = NonNullable<
  NonNullable<TaxComputationOutput['selectedRegimeDetail']>['businessBooks']
>;
type BooksLine = BusinessBooks['lines'][number];

const round = (value: Decimal | string): number =>
  (typeof value === 'string' ? parseMoney(value) : value).toDecimalPlaces(0, 4).toNumber();
const sum = (...values: number[]): number => values.reduce((total, value) => total + value, 0);

function fact(input: TaxCaseInput, code: string): unknown {
  return input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
}

/** Where each block of assets goes in Schedule DPM or DOA, and the rate the form's own row carries. */
const BLOCK_SLOT: Record<string, { schedule: 'DPM' | 'DOA'; path: string; rate: number }> = {
  PLANT_MACHINERY_GENERAL: { schedule: 'DPM', path: 'PlantMachinery/Rate15', rate: 0.15 },
  MOTOR_VEHICLE_PRIVATE: { schedule: 'DPM', path: 'PlantMachinery/Rate15', rate: 0.15 },
  MOTOR_VEHICLE_HIRE: { schedule: 'DPM', path: 'PlantMachinery/Rate30', rate: 0.3 },
  COMPUTERS_SOFTWARE: { schedule: 'DPM', path: 'PlantMachinery/Rate40', rate: 0.4 },
  BUILDING_RESIDENTIAL: { schedule: 'DOA', path: 'Building/Rate5', rate: 0.05 },
  BUILDING_GENERAL: { schedule: 'DOA', path: 'Building/Rate10', rate: 0.1 },
  BUILDING_TEMPORARY: { schedule: 'DOA', path: 'Building/Rate40', rate: 0.4 },
  FURNITURE_FITTINGS: { schedule: 'DOA', path: 'FurnitureFittings/Rate10', rate: 0.1 },
  INTANGIBLE_ASSETS: { schedule: 'DOA', path: 'IntangibleAssets/Rate25', rate: 0.25 },
  SHIPS_VESSELS: { schedule: 'DOA', path: 'Ships/Rate20', rate: 0.2 },
};

/** Which summary field of Schedule DEP each slot feeds. */
const SUMMARY_FIELD: Record<string, string> = {
  'PlantMachinery/Rate15': 'PlantMachinerySummary/DeprBlockTot15Percent',
  'PlantMachinery/Rate30': 'PlantMachinerySummary/DeprBlockTot30Percent',
  'PlantMachinery/Rate40': 'PlantMachinerySummary/DeprBlockTot40Percent',
  'Building/Rate5': 'BuildingSummary/DeprBlockTot5Percent',
  'Building/Rate10': 'BuildingSummary/DeprBlockTot10Percent',
  'Building/Rate40': 'BuildingSummary/DeprBlockTot40Percent',
  'FurnitureFittings/Rate10': 'FurnitureSummary',
  'IntangibleAssets/Rate25': 'IntangibleAssetSummary',
  'Ships/Rate20': 'ShipsSummary',
};

interface Slot {
  schedule: 'DPM' | 'DOA';
  path: string;
  rate: number;
  opening: number;
  additionsFull: number;
  additionsHalf: number;
  sales: number;
}

interface DepreciationRow {
  rate: number;
  first: number;
  additionsFull: number;
  realisationFull: number;
  fullBase: number;
  additionsHalf: number;
  realisationHalf: number;
  halfBase: number;
  atFull: number;
  atHalf: number;
  total: number;
  last: number;
}

function depreciationRow(slot: Slot): DepreciationRow | undefined {
  // s.32(1)(ii): a sale reduces the full-rate base first, then the half-rate one (as the engine does).
  const fullPool = slot.opening + slot.additionsFull;
  const realisationFull = Math.min(slot.sales, fullPool);
  const realisationHalf = Math.min(slot.sales - realisationFull, slot.additionsHalf);
  if (slot.sales - realisationFull - realisationHalf > 0) return undefined;
  const fullBase = fullPool - realisationFull;
  const halfBase = slot.additionsHalf - realisationHalf;
  const atFull = Math.round(fullBase * slot.rate);
  const atHalf = Math.round(halfBase * (slot.rate / 2));
  const total = atFull + atHalf;
  return {
    rate: slot.rate,
    first: slot.opening,
    additionsFull: slot.additionsFull,
    realisationFull,
    fullBase,
    additionsHalf: slot.additionsHalf,
    realisationHalf,
    halfBase,
    atFull,
    atHalf,
    total,
    last: Math.max(0, fullBase + halfBase - total),
  };
}

export interface BusinessMappingResult {
  /** Income chargeable under the head, as Schedule BP states it (whole rupees). */
  incomeChargeable: number;
  withheld: boolean;
}

export function mapBusiness(
  b: DraftBuilder,
  base: string,
  args: {
    input: TaxCaseInput;
    computation: TaxComputationOutput;
    statements: StatementMappingResult;
    otherIncomeCreditedToPl: number;
  },
): BusinessMappingResult {
  const { input, computation, statements, otherIncomeCreditedToPl } = args;
  const detail = computation.selectedRegimeDetail?.businessBooks;
  const line: BooksLine | undefined = detail?.lines[0];
  const source = 'engine business-books detail';
  const set = (path: string, value: unknown, note?: string): void =>
    b.set(path, value, 'MAPPED_DERIVED', source, note);
  const withhold = (reason: string): BusinessMappingResult => {
    b.gap(
      `${base}/ITR3ScheduleBP`,
      'NO_SOURCE',
      'business loss and set-off',
      `${reason}; do not file from this draft`,
    );
    return { incomeChargeable: 0, withheld: true };
  };

  if (!detail || !line) {
    b.gap(
      base,
      'NO_SOURCE',
      'income head BUSINESS_PROFESSION',
      'This return has no regular-books business item',
    );
    return { incomeChargeable: 0, withheld: true };
  }
  const settlement = detail.settlement;
  const lossesPresent =
    parseMoney(settlement.currentYearLoss).greaterThan(0) ||
    parseMoney(settlement.currentYearUnabsorbedDepreciation).greaterThan(0) ||
    settlement.broughtForward.length > 0 ||
    parseMoney(settlement.carryForward.businessLoss).greaterThan(0) ||
    parseMoney(settlement.carryForward.unabsorbedDepreciation).greaterThan(0);
  if (lossesPresent) {
    return withhold(
      'The business has a loss or unabsorbed depreciation, or earlier losses are recorded; the loss set-off schedules (CYLA, BFLA, CFL, UD) are not built for ITR-3 yet',
    );
  }
  if (line.speculative || detail.lines.length > 1) {
    return withhold(
      'Speculative income or a second business is not supported against one trial balance',
    );
  }
  if (line.deductions.some((entry) => entry.section === 'S35' || entry.section === 'S35AD')) {
    return withhold(
      'A s.35 or s.35AD claim needs Schedule ESR and the specified-business columns, which are not built',
    );
  }
  if (computation.selectedRegimeDetail?.presumptive.lines.length) {
    return withhold('Presumptive income beside regular books is not supported');
  }

  const amountOf = (
    entries: Array<{ section: string; amount: string }>,
    ...sections: string[]
  ): number =>
    sum(
      ...entries
        .filter((entry) => sections.includes(entry.section))
        .map((entry) => round(entry.amount)),
    );
  const added = (...sections: string[]): number => amountOf(line.additions, ...sections);
  const allowed = (...sections: string[]): number => amountOf(line.deductions, ...sections);

  // ---- Part A-OI.
  const oi = `${base}/PARTA_OI`;
  b.set(
    oi,
    structuredClone(ITR3_ZERO_SKELETON['PARTA_OI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  const stringFact = (path: string, code: string, allowed: string[]): void => {
    const value = fact(input, code);
    if (typeof value === 'string' && allowed.includes(value)) {
      b.set(path, value, 'MAPPED_DIRECT', `confirmed fact ${code}`);
    } else {
      b.gap(path, 'NO_SOURCE', 'facts', `Confirm the fact ${code} (${allowed.join(' or ')})`);
    }
  };
  stringFact(`${oi}/MethodOfAcct`, 'ACCOUNTING_METHOD', ['MERC', 'CASH']);
  stringFact(`${oi}/ChangeInAcctMethFlg`, 'ACCOUNTING_METHOD_CHANGED', ['Y', 'N']);
  stringFact(`${oi}/MethodOfValClgStk/ValRawMaterial`, 'STOCK_VALUATION_RAW_MATERIAL', [
    '1',
    '2',
    '3',
  ]);
  stringFact(`${oi}/MethodOfValClgStk/ValFinishedGoods`, 'STOCK_VALUATION_FINISHED_GOODS', [
    '1',
    '2',
    '3',
  ]);
  stringFact(`${oi}/MethodOfValClgStk/ChngStockValMetFlg`, 'STOCK_VALUATION_METHOD_CHANGED', [
    'Y',
    'N',
  ]);
  stringFact(`${oi}/ScheduleTPSAFlg`, 'SCHEDULE_TPSA_APPLIES', ['Y', 'N']);
  set(`${oi}/MethodOfValClgStk/EffectOnPL`, 0);
  set(`${oi}/MethodOfValClgStk/DecProOrIncLossUs145_A`, 0);

  const us36 = added('S36_1_VA');
  set(`${oi}/AmtDisallUs36/EmpContributionCredits`, us36);
  set(`${oi}/AmtDisallUs36/TotAmtDisallUs36`, us36);
  const us37 = added('S37');
  set(
    `${oi}/AmtDisallUs37/OthAmtNotAllowUs37`,
    us37,
    'a s.37 total is one row; the trial balance does not split it',
  );
  set(`${oi}/AmtDisallUs37/TotAmtDisallUs37`, us37);
  const nonResident = added('S40A_I');
  const resident = added('S40A_IA');
  const levy = added('S40A_IB');
  const partners = added('S40B');
  set(`${oi}/AmtDisallUs40/NonCompChapXVIIBAmt`, nonResident);
  set(`${oi}/AmtDisallUs40/NonComp40aiiChapXVIIBAmt`, resident);
  set(`${oi}/AmtDisallUs40/NonComp40aibChapXVIIBAmt`, levy);
  set(`${oi}/AmtDisallUs40/IntSalBonPartner`, partners);
  const us40 = sum(nonResident, resident, levy, partners);
  set(`${oi}/AmtDisallUs40/TotAmtDisallUs40`, us40);
  const us40Paid = allowed('S40A_IA_PAID');
  set(`${oi}/AmtDisallUs40/AmtDisallUs40PyNowAll`, us40Paid);
  const related = added('S40A_2B');
  const cash = added('S40A_3');
  const gratuity = added('S40A_7');
  set(`${oi}/AmtDisallUs40A/AmtPaidUs40A2b`, related);
  set(`${oi}/AmtDisallUs40A/AmtGT20kCash`, cash);
  set(`${oi}/AmtDisallUs40A/ProvPmtGrat`, gratuity);
  const us40a = sum(related, cash, gratuity);
  set(`${oi}/AmtDisallUs40A/TotAmtDisallUs40A`, us40a);
  const us43b = added('S43B');
  const us43bPaid = allowed('S43B_PAID');
  set(
    `${oi}/AmtDisall43B/AmtUs43B/TaxDutyCesAmt`,
    us43b,
    'one amount for statutory dues; the trial balance does not split it by kind',
  );
  set(`${oi}/AmtDisall43B/AmtUs43B/TotAmtUs43b`, us43b);
  set(`${oi}/AmtDisallUs43BPyNowAll/AmtUs43B/TaxDutyCesAmt`, us43bPaid);
  set(`${oi}/AmtDisallUs43BPyNowAll/AmtUs43B/TotAmtUs43b`, us43bPaid);
  const us14a = added('S14A');
  set(`${oi}/AmountOfExpDisAllwUs14A`, us14a);
  const otherDisallowed = added('OTHER_DISALLOWED');
  const otherAllowed = allowed('OTHER_ALLOWED');

  // ---- Depreciation schedules.
  const slots = new Map<string, Slot>();
  for (const block of line.blocks) {
    const place = BLOCK_SLOT[block.code];
    if (!place) {
      b.gap(
        `${base}/ScheduleDPM`,
        'NO_SOURCE',
        'depreciation block',
        `Block ${block.code} has no row in Schedule DPM or DOA`,
      );
      continue;
    }
    const existing = slots.get(place.path) ?? {
      ...place,
      opening: 0,
      additionsFull: 0,
      additionsHalf: 0,
      sales: 0,
    };
    existing.opening += round(block.openingWdv);
    existing.additionsFull += round(block.additionsFull);
    existing.additionsHalf += round(block.additionsHalf);
    existing.sales += round(block.saleProceeds);
    slots.set(place.path, existing);
  }
  let totalDepreciation = 0;
  const summaries: Array<{ path: string; value: number }> = [];
  for (const slot of slots.values()) {
    const row = depreciationRow(slot);
    if (!row) {
      return withhold(
        `Sale proceeds in ${slot.path} exceed the block; the s.50 gain is not computed`,
      );
    }
    const scheduleBase = `${base}/Schedule${slot.schedule}/${slot.path}/DepreciationDetail`;
    const detailValues: Record<string, number> = {
      WDVFirstDay: row.first,
      AdditionsGrThan180Days: row.additionsFull,
      RealizationTotalPeriod: row.realisationFull,
      FullRateDeprAmt: row.fullBase,
      AdditionsLessThan180Days: row.additionsHalf,
      RealizationPeriodLessThan180days: row.realisationHalf,
      HalfRateDeprAmt: row.halfBase,
      DepreciationAtFullRate: row.atFull,
      DepreciationAtHalfRate: row.atHalf,
      TotalDepreciation: row.total,
      DepDisAllowUs38_2: 0,
      NetAggregateDepreciation: row.total,
      ProportionateAggDepreciation: row.total,
      ExpdrOnTrforSaleAsset: 0,
      CapGainUs50: 0,
      WDVLastDay: row.last,
    };
    if (slot.schedule === 'DPM') {
      detailValues['AdjustmentSec115BAC'] = 0;
      detailValues['Total'] = row.first;
      for (const extra of [
        'AddlnDeprOnGT180DayAdditions',
        'AddlnDeprOnLessThan180DayAdditions',
        'AddlnDeprOnAssetLessThan180Days',
      ]) {
        detailValues[extra] = 0;
      }
    }
    for (const [key, value] of Object.entries(detailValues)) set(`${scheduleBase}/${key}`, value);
    totalDepreciation += row.total;
    const summary = SUMMARY_FIELD[slot.path];
    if (summary) summaries.push({ path: summary, value: row.total });
  }
  b.set(
    `${base}/ScheduleDEP`,
    structuredClone(ITR3_ZERO_SKELETON['ScheduleDEP']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  const dep = `${base}/ScheduleDEP/SummaryFromDeprSch`;
  const bySection = (prefix: string): number =>
    sum(...summaries.filter((entry) => entry.path.startsWith(prefix)).map((entry) => entry.value));
  for (const field of Object.values(SUMMARY_FIELD)) set(`${dep}/${field}`, 0);
  set(`${dep}/PlantMachinerySummary/DeprBlockTot45Percent`, 0);
  for (const entry of summaries) set(`${dep}/${entry.path}`, entry.value);
  set(`${dep}/PlantMachinerySummary/TotPlntMach`, bySection('PlantMachinerySummary'));
  set(`${dep}/BuildingSummary/TotBuildng`, bySection('BuildingSummary'));
  set(`${dep}/TotalDepreciation`, totalDepreciation);
  b.set(
    `${base}/ITR3ScheduleUD`,
    { ...(structuredClone(ITR3_ZERO_SKELETON['ITR3ScheduleUD']) as object), CurrAssYr: '2026-27' },
    'MAPPED_DERIVED',
    source,
    'no unabsorbed depreciation or allowance is brought forward or carried forward',
  );

  // ---- Schedule BP, part A (business other than speculative and specified).
  const bp = `${base}/ITR3ScheduleBP`;
  b.set(
    bp,
    structuredClone(ITR3_ZERO_SKELETON['ITR3ScheduleBP']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  const inc = `${bp}/BusinessIncOthThanSpec`;
  if (otherIncomeCreditedToPl > 0) {
    b.gap(
      `${inc}/IncRecCredPLOthHeadDtls`,
      'NO_SOURCE',
      'income credited to the profit and loss account',
      `Interest, dividend, rent or profit on sale of assets of ${otherIncomeCreditedToPl} rupees is credited in the books; the engine taxes it here as business income. Move it to Schedule OS, HP or CG (an allowance in the books item and a matching income item) before filing`,
    );
  }
  const pbt = statements.profitBeforeTax;
  set(`${inc}/ProfBfrTaxPL`, pbt);
  const balancePl = pbt; // nothing is deducted for other heads (the gap above says when that is wrong)
  set(`${inc}/BalancePLOthThanSpecBus`, balancePl);
  set(`${inc}/ExpDebToPLExemptIncDisAllwUs14A`, us14a);
  set(`${inc}/TotExpDebPL`, us14a);
  const adjustedPl = balancePl + us14a;
  set(`${inc}/AdjustedPLOthThanSpecBus`, adjustedPl);
  set(`${inc}/DepreciationDebPLCosAct`, statements.depreciation);
  set(`${inc}/DepreciationAllowITAct32/DepreciationAllowUs32_1_ii`, totalDepreciation);
  set(`${inc}/DepreciationAllowITAct32/DepreciationAllowUs32_1_i`, 0);
  set(`${inc}/DepreciationAllowITAct32/TotDeprAllowITAct`, totalDepreciation);
  const afterDepreciation = adjustedPl + statements.depreciation - totalDepreciation;
  set(`${inc}/AdjustPLAfterDeprOthSpecInc`, afterDepreciation);
  set(`${inc}/AmtDebPLDisallowUs36`, us36);
  set(`${inc}/AmtDebPLDisallowUs37`, us37);
  set(`${inc}/AmtDebPLDisallowUs40`, us40);
  set(`${inc}/AmtDebPLDisallowUs40A`, us40a);
  set(`${inc}/AmtDebPLDisallowUs43B`, us43b);
  set(`${inc}/OthItemDisallowUs28To44DA`, otherDisallowed);
  const additions = sum(us36, us37, us40, us40a, us43b, otherDisallowed);
  set(`${inc}/TotAfterAddToPLDeprOthSpecInc`, additions);
  set(`${inc}/AmtDisallUs40NowAllow`, us40Paid);
  set(`${inc}/AmtDisallUs43BNowAllow`, us43bPaid);
  set(`${inc}/AnyOthAmtAllDeduct`, otherAllowed);
  const deductions = sum(us40Paid, us43bPaid, otherAllowed);
  set(`${inc}/TotDeductionAmts`, deductions);
  const afterAdjustments = afterDepreciation + additions - deductions;
  set(`${inc}/PLAftAdjDedBusOthThanSpec`, afterAdjustments);
  set(`${inc}/DeemedProfitBusUs/TotDeemedProfitBusUs`, 0);
  set(`${inc}/NetPLAftAdjBusOthThanSpec`, afterAdjustments);
  set(`${inc}/NetPLBusOthThanSpec7A7B7C`, afterAdjustments);
  set(`${inc}/IncomeOtherThanRule`, afterAdjustments);
  set(`${bp}/IncChrgUnHdProftGain`, afterAdjustments);

  // The schedule's chain must agree with the engine's own figure; a rupee of rounding is reported.
  const engineIncome = round(line.income);
  if (engineIncome !== afterAdjustments) {
    b.gap(
      `${bp}/IncChrgUnHdProftGain`,
      'ROUNDING_POLICY_REQUIRED',
      'engine business income',
      `Schedule BP adds to ${afterAdjustments} from rounded leaves while the engine computed ${engineIncome}; a rounding policy for the schedule is needed before filing`,
    );
  }
  return { incomeChargeable: afterAdjustments, withheld: false };
}

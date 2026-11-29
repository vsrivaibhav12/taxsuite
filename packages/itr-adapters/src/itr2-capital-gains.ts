import type { CapitalTransaction, TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney } from '@taxsuite/tax-engine';
import { ITR2_ZERO_SKELETON } from './itr2-skeleton.generated';
import type { DraftBuilder } from './itr1-ay2026-27';

type Money = ReturnType<typeof parseMoney>;
const ZERO = parseMoney('0');
const ISIN = /^IN[0-9A-Z]{10}$/;

/**
 * ITR-2 AY 2026-27 mapping of capital gains (Schedule CG, Schedule 112A, Schedule VDA, table E
 * set-off of the year's losses, and the capital-gain columns of CYLA, BFLA and CFL).
 *
 * Mapped: listed equity under ss.111A and 112A; land and building, short-term (slab rate) and
 * long-term without indexation; other assets (unlisted shares, bonds, debt funds, listed
 * securities); virtual digital assets; exemptions under ss.54, 54B, 54F and 54EC; loss set-off.
 * Withheld, with a reported gap and the whole schedule left out so the draft never carries a
 * partly right capital-gains section: the indexed option on land or building (the portal taxes the
 * unindexed gain and gives an excess-tax relief, which the engine does not model), exemptions
 * under ss.54D and 54G (the schema has no row for them), a house-property loss set off against
 * gains, and a case where the portal's mandatory netting inside a rate category would give a
 * different set-off than the engine's order (assumptions A-080 to A-086, owner-unverified).
 *
 * Assumption A-068 (revised 2026-11-28): s.112A(1) applies where total income "includes" the
 * gain, so Schedule CG, Schedule 112A, Part B-TI, CYLA and BFLA carry the whole gain and only
 * Schedule SI carries the taxable part after the Rs 1,25,000 exemption.
 */
export interface Itr2CapitalGainsResult {
  /** True when the schedules were written. */
  mapped: boolean;
  /** Income by rate category after the year's own set-off (the CYLA column); 112A includes its exemption. */
  stcg20: Money;
  stcgApp: Money;
  ltcg125: Money;
  /** House-property loss set off against each category (the CYLA column). */
  hpSetOff: { stcg20: Money; stcgApp: Money; ltcg125: Money };
  /** The same after brought-forward losses (the BFLA column). */
  afterBf: { stcg20: Money; stcgApp: Money; ltcg125: Money };
  /** Brought-forward capital losses set off, all categories, and by term. */
  bfSetOff: Money;
  bfUsed: { shortTerm: Money; longTerm: Money };
  /** Income from virtual digital assets at 30% (no set-off). */
  vda: Money;
  /** Tax at special rates, all buckets. */
  specialTax: Money;
  /** Current-year capital loss carried forward. */
  carryForward: { shortTerm: Money; longTerm: Money };
  /** Brought-forward capital losses by year of origin, for Schedule CFL. */
  broughtForward: Array<{
    originPeriodCode: string;
    type: 'SHORT_TERM' | 'LONG_TERM';
    opening: Money;
    remaining: Money;
    lapsed: boolean;
  }>;
}

const NOT_MAPPED: Itr2CapitalGainsResult = {
  mapped: false,
  stcg20: ZERO,
  stcgApp: ZERO,
  ltcg125: ZERO,
  hpSetOff: { stcg20: ZERO, stcgApp: ZERO, ltcg125: ZERO },
  afterBf: { stcg20: ZERO, stcgApp: ZERO, ltcg125: ZERO },
  bfSetOff: ZERO,
  bfUsed: { shortTerm: ZERO, longTerm: ZERO },
  vda: ZERO,
  specialTax: ZERO,
  carryForward: { shortTerm: ZERO, longTerm: ZERO },
  broughtForward: [],
};

type Category = 'STCG20Per' | 'STCGAppRate' | 'LTCG12_5Per';
type Bucket = string;
const CATEGORY: Partial<Record<Bucket & string, Category>> = {
  STCG_111A: 'STCG20Per',
  STCG_SLAB: 'STCGAppRate',
  LTCG_112A: 'LTCG12_5Per',
  LTCG_112: 'LTCG12_5Per',
};
const PROPERTY = new Set(['LAND', 'BUILDING', 'LAND_BUILDING', 'IMMOVABLE_PROPERTY']);
const UNLISTED = new Set(['UNLISTED_SHARES', 'UNLISTED_SHARE']);
const LISTED_CLASSES = new Set([
  'LISTED_SECURITY',
  'LISTED_BOND',
  'LISTED_UNIT',
  'LISTED_EQUITY',
  'EQUITY_MF',
  'LISTED_EQUITY_SHARE',
  'EQUITY_MUTUAL_FUND',
]);

function quarterKey(
  transferDate: string,
  fyStart: number,
): 'Upto15Of6' | 'Upto15Of9' | 'Up16Of9To15Of12' | 'Up16Of12To15Of3' | 'Up16Of3To31Of3' {
  if (transferDate <= `${fyStart}-06-15`) return 'Upto15Of6';
  if (transferDate <= `${fyStart}-09-15`) return 'Upto15Of9';
  if (transferDate <= `${fyStart}-12-15`) return 'Up16Of9To15Of12';
  if (transferDate <= `${fyStart + 1}-03-15`) return 'Up16Of12To15Of3';
  return 'Up16Of3To31Of3';
}

const s = (value: Money): string => formatDecimal(value);
const whole = (value: Money): number => value.toDecimalPlaces(0).toNumber();

function money(value: string | undefined): Money {
  return value === undefined || value === '' ? ZERO : parseMoney(value);
}

function detailString(transaction: CapitalTransaction, key: string): string | undefined {
  const value = transaction.details[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

interface Row {
  transaction: CapitalTransaction;
  bucket: string;
  /** Gain after any exemption, as the engine reports it. */
  gain: Money;
  exemption: Money;
  exemptionSection?: string;
  indexation?: {
    chosen: boolean;
    indexedCost: Money;
    indexedImprovement: Money;
  };
}

interface Sums {
  consideration: Money;
  acquisition: Money;
  improvement: Money;
  expenses: Money;
  balance: Money;
  exemption: Money;
  gain: Money;
}

function sums(rows: Row[]): Sums {
  const total: Sums = {
    consideration: ZERO,
    acquisition: ZERO,
    improvement: ZERO,
    expenses: ZERO,
    balance: ZERO,
    exemption: ZERO,
    gain: ZERO,
  };
  for (const { transaction, gain, exemption } of rows) {
    total.consideration = total.consideration.plus(money(transaction.grossConsideration));
    total.acquisition = total.acquisition.plus(money(transaction.acquisitionCost));
    total.improvement = total.improvement.plus(money(transaction.improvementCost));
    total.expenses = total.expenses.plus(money(transaction.transferExpenses));
    total.exemption = total.exemption.plus(exemption);
    total.gain = total.gain.plus(gain);
    total.balance = total.balance.plus(gain.plus(exemption));
  }
  return total;
}

/** Amounts of an "other assets" block: consideration split, deductions, balance and gain. */
function assetBlock(rows: Row[], b: DraftBuilder, gapPath: string): Record<string, unknown> {
  const total = sums(rows);
  let unquotedReceived = ZERO;
  let unquotedFmv = ZERO;
  let unquotedAdopted = ZERO;
  let other = ZERO;
  for (const { transaction } of rows) {
    const consideration = money(transaction.grossConsideration);
    if (UNLISTED.has(transaction.assetClass)) {
      const fmv = money(detailString(transaction, 'fmv50CA'));
      unquotedReceived = unquotedReceived.plus(consideration);
      unquotedFmv = unquotedFmv.plus(fmv.isZero() ? consideration : fmv);
      unquotedAdopted = unquotedAdopted.plus(fmv.greaterThan(consideration) ? fmv : consideration);
      if (fmv.greaterThan(consideration.times('1.1'))) {
        b.gap(
          gapPath,
          'NO_SOURCE',
          'capital transactions',
          `Unlisted shares ${transaction.id} are worth more than 110% of the price under s.50CA; the engine does not apply s.50CA, so the gain and the schedule would be understated`,
        );
      }
    } else {
      other = other.plus(consideration);
    }
  }
  const adopted = unquotedAdopted.plus(other);
  const deductions = total.acquisition.plus(total.improvement).plus(total.expenses);
  return {
    FullValueConsdRecvUnqshr: whole(unquotedReceived),
    FairMrktValueUnqshr: whole(unquotedFmv),
    FullValueConsdSec50CA: whole(unquotedAdopted),
    FullValueConsdOthUnqshr: whole(other),
    FullConsideration: whole(adopted),
    DeductSec48: {
      AquisitCost: whole(total.acquisition),
      ImproveCost: whole(total.improvement),
      ExpOnTrans: whole(total.expenses),
      TotalDedn: whole(deductions),
    },
    BalanceCG: whole(total.balance),
  };
}

export function mapCapitalGains(
  b: DraftBuilder,
  base: string,
  input: TaxCaseInput,
  computation: TaxComputationOutput,
): Itr2CapitalGainsResult {
  const detail = computation.selectedRegimeDetail?.capitalGains;
  const gapPath = `${base}/ScheduleCGFor23`;
  if (!detail) return NOT_MAPPED;
  const withhold = (reason: string): Itr2CapitalGainsResult => {
    b.gap(gapPath, 'NO_SOURCE', 'capital gains', `${reason}; do not file from this draft`);
    return NOT_MAPPED;
  };

  if (
    parseMoney(detail.houseLossSetOff ?? '0').greaterThan(0) &&
    (detail.setOff?.cells ?? []).some((cell) => cell.source === 'BROUGHT_FORWARD')
  ) {
    return withhold(
      'A house-property loss and a brought-forward capital loss are both set off against gains; the engine applies the brought-forward loss first and the portal the house-property loss first, so the schedules would disagree (assumption A-086)',
    );
  }
  const unreportable = detail.lines.find(
    (line) => line.exemption?.section === '54D' || line.exemption?.section === '54G',
  );
  if (unreportable) {
    return withhold(
      `Exemption under s.${unreportable.exemption?.section} has no row in the ITR-2 schema (only ss.54, 54B, 54F and 54EC do); this return likely needs another form (assumption A-082)`,
    );
  }

  const transactions = new Map(input.capitalTransactions.map((item) => [item.id, item]));
  const fyStart = Number(/^FY(\d{4})/.exec(input.case.taxPeriod.periodCode)?.[1] ?? '0');

  const rows: Row[] = [];
  for (const line of detail.lines) {
    const transaction = transactions.get(line.transactionId);
    if (!transaction?.transferDate) {
      return withhold('A capital transaction has no transfer date');
    }
    rows.push({
      transaction,
      bucket: line.bucket,
      gain: parseMoney(line.amount),
      exemption: parseMoney(line.exemption?.amount ?? '0'),
      ...(line.exemption ? { exemptionSection: line.exemption.section } : {}),
      ...(line.indexation
        ? {
            indexation: {
              chosen: line.indexation.chosen,
              indexedCost: parseMoney(line.indexation.indexedCost),
              indexedImprovement: parseMoney(line.indexation.indexedImprovement),
            },
          }
        : {}),
    });
  }
  const isProperty = (row: Row): boolean => PROPERTY.has(row.transaction.assetClass);
  const equityShort = rows.filter((row) => row.bucket === 'STCG_111A');
  const equityLong = rows.filter((row) => row.bucket === 'LTCG_112A');
  const propertyShort = rows.filter((row) => row.bucket === 'STCG_SLAB' && isProperty(row));
  const otherShort = rows.filter((row) => row.bucket === 'STCG_SLAB' && !isProperty(row));
  const propertyLong = rows.filter((row) => row.bucket === 'LTCG_112' && isProperty(row));
  const listedLong = rows.filter(
    (row) =>
      row.bucket === 'LTCG_112' &&
      !isProperty(row) &&
      LISTED_CLASSES.has(row.transaction.assetClass),
  );
  const otherLong = rows.filter(
    (row) =>
      row.bucket === 'LTCG_112' &&
      !isProperty(row) &&
      !LISTED_CLASSES.has(row.transaction.assetClass),
  );
  const vdaRows = rows.filter((row) => row.bucket === 'VDA_115BBH');
  if (listedLong.length > 0 && otherLong.length > 0 && propertyLong.length === 0) {
    // handled below: the Schedule SI code differs, so the split is reported
  }

  // ---- Loss set-off, as the portal nets it: inside each rate category first (the category's row
  // balance is the sum of its transactions), then a net loss against the other categories.
  const categoryOf = (row: Row): Category | undefined => CATEGORY[row.bucket as Bucket & string];
  const net: Record<Category, Money> = { STCG20Per: ZERO, STCGAppRate: ZERO, LTCG12_5Per: ZERO };
  for (const row of rows) {
    const category = categoryOf(row);
    if (category) net[category] = net[category].plus(row.gain);
  }
  const gains: Record<Category, Money> = {
    STCG20Per: net.STCG20Per.isNegative() ? ZERO : net.STCG20Per,
    STCGAppRate: net.STCGAppRate.isNegative() ? ZERO : net.STCGAppRate,
    LTCG12_5Per: net.LTCG12_5Per.isNegative() ? ZERO : net.LTCG12_5Per,
  };
  const loss = {
    STCG20Per: net.STCG20Per.isNegative() ? net.STCG20Per.negated() : ZERO,
    STCGAppRate: net.STCGAppRate.isNegative() ? net.STCGAppRate.negated() : ZERO,
    LTCG12_5Per: net.LTCG12_5Per.isNegative() ? net.LTCG12_5Per.negated() : ZERO,
  };
  // Cells of table E: setOff[lossCategory][gainCategory].
  const setOff: Record<Category, Partial<Record<Category, Money>>> = {
    STCG20Per: {},
    STCGAppRate: {},
    LTCG12_5Per: {},
  };
  const order: Category[] = ['STCGAppRate', 'STCG20Per', 'LTCG12_5Per'];
  const remainingLoss = { ...loss };
  const afterSetOff = { ...gains };
  for (const lossCategory of ['STCGAppRate', 'STCG20Per'] as const) {
    for (const gainCategory of order) {
      if (gainCategory === lossCategory) continue;
      const room = afterSetOff[gainCategory];
      if (remainingLoss[lossCategory].isZero() || room.isZero()) continue;
      const used = remainingLoss[lossCategory].lessThan(room) ? remainingLoss[lossCategory] : room;
      setOff[lossCategory][gainCategory] = used;
      afterSetOff[gainCategory] = room.minus(used);
      remainingLoss[lossCategory] = remainingLoss[lossCategory].minus(used);
    }
  }

  // The engine's own figures, to prove the schedule agrees with the computation.
  const cells = detail.setOff?.cells ?? [];
  const engineBfByCategory: Record<Category, Money> = {
    STCG20Per: ZERO,
    STCGAppRate: ZERO,
    LTCG12_5Per: ZERO,
  };
  for (const cell of cells) {
    const category = CATEGORY[cell.bucket as Bucket & string];
    if (category && cell.source === 'BROUGHT_FORWARD') {
      engineBfByCategory[category] = engineBfByCategory[category].plus(parseMoney(cell.amount));
    }
  }
  // The house-property loss the engine set off against gains, per category (CYLA column).
  const hpByCategory: Record<Category, Money> = {
    STCG20Per: ZERO,
    STCGAppRate: ZERO,
    LTCG12_5Per: ZERO,
  };
  for (const [code, amount] of Object.entries(detail.houseLossDetail?.byBucket ?? {})) {
    const category = CATEGORY[code];
    if (category) hpByCategory[category] = hpByCategory[category].plus(parseMoney(amount));
  }
  hpByCategory.LTCG12_5Per = hpByCategory.LTCG12_5Per.plus(
    parseMoney(detail.houseLossDetail?.exemption ?? '0'),
  );
  const afterBfByCategory: Record<Category, Money> = {
    STCG20Per: afterSetOff.STCG20Per.minus(hpByCategory.STCG20Per).minus(
      engineBfByCategory.STCG20Per,
    ),
    STCGAppRate: afterSetOff.STCGAppRate.minus(hpByCategory.STCGAppRate).minus(
      engineBfByCategory.STCGAppRate,
    ),
    LTCG12_5Per: afterSetOff.LTCG12_5Per.minus(hpByCategory.LTCG12_5Per).minus(
      engineBfByCategory.LTCG12_5Per,
    ),
  };
  const engineAfter = (code: Bucket & string): Money =>
    money(detail.buckets.find((bucket) => bucket.code === code)?.gain);
  const engineExemption = parseMoney(detail.exemption112A);
  const engineByCategory: Record<Category, Money> = {
    STCG20Per: engineAfter('STCG_111A'),
    STCGAppRate: engineAfter('STCG_SLAB'),
    LTCG12_5Per: engineAfter('LTCG_112A').plus(engineAfter('LTCG_112')).plus(engineExemption),
  };
  for (const category of order) {
    if (!afterBfByCategory[category].minus(engineByCategory[category]).abs().lessThan('0.01')) {
      return withhold(
        `The portal nets gains and losses inside each rate category before it sets off a net loss against another category, and that gives ${s(afterBfByCategory[category])} for ${category} where the engine's order gives ${s(engineByCategory[category])} (assumption A-083)`,
      );
    }
  }
  const carriedShort = parseMoney(detail.carryForward.shortTerm);
  const carriedLong = parseMoney(detail.carryForward.longTerm);
  const portalShort = remainingLoss.STCG20Per.plus(remainingLoss.STCGAppRate);
  if (
    !portalShort.minus(carriedShort).abs().lessThan('0.01') ||
    !remainingLoss.LTCG12_5Per.minus(carriedLong).abs().lessThan('0.01')
  ) {
    return withhold(
      "The loss left to carry forward differs between the portal's netting and the engine's order",
    );
  }

  // ---- Schedule 112A.
  const longLines = equityLong;
  if (longLines.length > 0) {
    const out: Array<Record<string, unknown>> = [];
    let consolidated: Record<string, Money> | undefined;
    const totals = {
      sale: ZERO,
      costWithoutIndex: ZERO,
      acquisition: ZERO,
      fmv: ZERO,
      expenses: ZERO,
      deductions: ZERO,
      balance: ZERO,
    };
    for (const { transaction } of longLines) {
      const sale = money(transaction.grossConsideration);
      const acquisition = money(transaction.acquisitionCost);
      const fmv = money(detailString(transaction, 'fmv31Jan2018'));
      const before = (transaction.acquisitionDate ?? '') <= '2018-01-31';
      const grandfathered = before ? (fmv.lessThan(sale) ? fmv : sale) : ZERO;
      const costWithoutIndex = acquisition.greaterThan(grandfathered) ? acquisition : grandfathered;
      const expenses = money(transaction.transferExpenses).plus(money(transaction.improvementCost));
      const deductions = costWithoutIndex.plus(expenses);
      const balance = sale.minus(deductions);
      totals.sale = totals.sale.plus(sale);
      totals.costWithoutIndex = totals.costWithoutIndex.plus(costWithoutIndex);
      totals.acquisition = totals.acquisition.plus(acquisition);
      totals.fmv = totals.fmv.plus(before ? fmv : ZERO);
      totals.expenses = totals.expenses.plus(expenses);
      totals.deductions = totals.deductions.plus(deductions);
      totals.balance = totals.balance.plus(balance);
      if (before) {
        const isin = transaction.assetIdentifier ?? '';
        if (!ISIN.test(isin)) {
          return withhold(
            `A share bought on or before 31 January 2018 needs its ISIN (transaction ${transaction.id})`,
          );
        }
        const units = money(transaction.quantity);
        out.push({
          ShareOnOrBefore: 'BE',
          ISINCode: isin,
          ShareUnitName: detailString(transaction, 'assetDescription') ?? isin,
          NumSharesUnits: units.toNumber(),
          SalePricePerShareUnit: units.isZero()
            ? 0
            : sale.dividedBy(units).toDecimalPlaces(2).toNumber(),
          TotSaleValue: whole(sale),
          CostAcqWithoutIndx: whole(costWithoutIndex),
          AcquisitionCost: acquisition.toNumber(),
          LTCGBeforelowerB1B2: whole(grandfathered),
          FairMktValuePerShareunit: units.isZero()
            ? 0
            : fmv.dividedBy(units).toDecimalPlaces(2).toNumber(),
          TotFairMktValueCapAst: whole(fmv),
          ExpExclCnctTransfer: expenses.toNumber(),
          TotalDeductions: whole(deductions),
          Balance: whole(balance),
        });
      } else {
        consolidated ??= {
          sale: ZERO,
          costWithoutIndex: ZERO,
          acquisition: ZERO,
          expenses: ZERO,
          deductions: ZERO,
          balance: ZERO,
        };
        consolidated['sale'] = (consolidated['sale'] as Money).plus(sale);
        consolidated['costWithoutIndex'] = (consolidated['costWithoutIndex'] as Money).plus(
          costWithoutIndex,
        );
        consolidated['acquisition'] = (consolidated['acquisition'] as Money).plus(acquisition);
        consolidated['expenses'] = (consolidated['expenses'] as Money).plus(expenses);
        consolidated['deductions'] = (consolidated['deductions'] as Money).plus(deductions);
        consolidated['balance'] = (consolidated['balance'] as Money).plus(balance);
      }
    }
    if (consolidated) {
      out.push({
        ShareOnOrBefore: 'AE',
        ISINCode: 'INNOTREQUIRD',
        ShareUnitName: 'CONSOLIDATED',
        TotSaleValue: whole(consolidated['sale'] as Money),
        CostAcqWithoutIndx: whole(consolidated['costWithoutIndex'] as Money),
        AcquisitionCost: (consolidated['acquisition'] as Money).toNumber(),
        LTCGBeforelowerB1B2: 0,
        FairMktValuePerShareunit: 0,
        TotFairMktValueCapAst: 0,
        ExpExclCnctTransfer: (consolidated['expenses'] as Money).toNumber(),
        TotalDeductions: whole(consolidated['deductions'] as Money),
        Balance: whole(consolidated['balance'] as Money),
      });
    }
    const sch = `${base}/Schedule112A`;
    b.set(
      `${sch}/Schedule112ADtls`,
      out,
      'MAPPED_DERIVED',
      'capitalTransactions, one row per share bought on or before 31 Jan 2018 and one consolidated row',
    );
    b.amount(`${sch}/SaleValue112A`, s(totals.sale), 'sum of rows', true);
    b.amount(`${sch}/CostAcqWithoutIndx112A`, s(totals.costWithoutIndex), 'sum of rows', true);
    b.amount(`${sch}/AcquisitionCost112A`, s(totals.acquisition), 'sum of rows', true);
    b.amount(`${sch}/LTCGBeforelowerB1B2112A`, '0.00', 'sum of rows', true);
    b.amount(`${sch}/FairMktValueCapAst112A`, s(totals.fmv), 'sum of rows', true);
    b.amount(`${sch}/ExpExclCnctTransfer112A`, s(totals.expenses), 'sum of rows', true);
    b.amount(`${sch}/Deductions112A`, s(totals.deductions), 'sum of rows', true);
    b.amount(`${sch}/Balance112A`, s(totals.balance), 'sum of rows', true);
    b.amount(`${sch}/TotalBalance112A`, s(totals.balance), 'sum of rows', true);
  }

  // ---- Schedule CG.
  const cg = `${base}/ScheduleCGFor23`;
  b.set(
    cg,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleCGFor23']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for the transfers the case does not have',
  );
  const stBase = `${cg}/ShortTermCapGainFor23`;
  const ltBase = `${cg}/LongTermCapGain23`;
  const deductions54: Record<string, unknown[]> = {
    DeducClaimDtlsUs54: [],
    DeducClaimDtlsUs54B: [],
    DeducClaimDtlsUs54EC: [],
    DeducClaimDtlsUs54F: [],
  };
  let deductionTotal = ZERO;
  const claim = (row: Row, gapUnder: string): void => {
    if (!row.exemptionSection) return;
    const t = row.transaction;
    const date = t.transferDate as string;
    const deduced = whole(row.exemption);
    deductionTotal = deductionTotal.plus(row.exemption);
    const newCost = detailString(t, 'newAssetCost');
    const newDate = detailString(t, 'newAssetDate');
    const deposit = detailString(t, 'cgasDeposit');
    const depositDate = detailString(t, 'cgasDepositDate');
    const account = detailString(t, 'cgasAccountNo');
    const ifsc = detailString(t, 'cgasIfsc');
    if (row.exemptionSection === '54EC') {
      deductions54['DeducClaimDtlsUs54EC']?.push({
        DateofTransfer: date,
        AmtInvested: whole(money(newCost ?? s(row.exemption))),
        ...(newDate ? { DateofInvestment: newDate } : {}),
        AmtDeducted: deduced,
      });
      if (!newDate) {
        b.gap(
          `${gapUnder}/DeducClaimDtlsUs54EC`,
          'NO_SOURCE',
          'capital transactions',
          `Record the date of the s.54EC bond investment (transaction ${t.id})`,
        );
      }
      return;
    }
    const key = `DeducClaimDtlsUs${row.exemptionSection}`;
    const costField = row.exemptionSection === '54B' ? 'CostofNewAgriLand' : 'CostofNewResHouse';
    deductions54[key]?.push({
      DateofTransfer: date,
      ...(newCost ? { [costField]: whole(money(newCost)) } : {}),
      ...(newDate ? { DateofPurchase: newDate } : {}),
      ...(deposit ? { AmtDeposited: whole(money(deposit)) } : {}),
      ...(depositDate ? { DepositDate: depositDate } : {}),
      ...(account ? { AccountNo: account } : {}),
      ...(ifsc ? { IFSC: ifsc } : {}),
      AmtDeducted: deduced,
    });
    if (deposit && money(deposit).greaterThan(0) && !(depositDate && account && ifsc)) {
      b.gap(
        `${gapUnder}/${key}`,
        'NO_SOURCE',
        'capital transactions',
        `The Capital Gains Account deposit needs its date, account number and IFSC (transaction ${t.id})`,
      );
    }
  };

  const transferee = (row: Row): Record<string, unknown> | undefined => {
    const t = row.transaction;
    const name = detailString(t, 'buyerName');
    const pan = detailString(t, 'buyerPan');
    const share = detailString(t, 'buyerSharePercent');
    const address = detailString(t, 'buyerAddress');
    const pin = detailString(t, 'buyerPin');
    const state = detailString(t, 'buyerStateCode');
    const country = detailString(t, 'buyerCountryCode');
    if (!name || !pan || !share || !address || !pin || !state || !country) {
      b.gap(
        `${base}/ScheduleCGFor23/TrnsfImmblPrprty`,
        'NO_SOURCE',
        'capital transactions',
        `The buyer's name, PAN, share, address, PIN, state code and country code are needed for the property sold (transaction ${t.id}); the state and country are not yet captured`,
      );
      return undefined;
    }
    return {
      TrnsfImmblPrprtyDtls: [
        {
          NameOfBuyer: name,
          PANofBuyer: pan,
          PercentageShare: Number(share),
          Amount: whole(money(t.grossConsideration).times(share).dividedBy(100)),
          AddressOfProperty: address,
          StateCode: state,
          CountryCode: country,
          PinCode: Number(pin),
        },
      ],
    };
  };

  const stampValue = (row: Row): Money => {
    const stamp = money(detailString(row.transaction, 'stampDutyValue'));
    const consideration = money(row.transaction.grossConsideration);
    return stamp.isZero() ? consideration : stamp;
  };
  const adoptedConsideration = (row: Row): Money => {
    const consideration = money(row.transaction.grossConsideration);
    const stamp = stampValue(row);
    if (stamp.greaterThan(consideration.times('1.1'))) {
      b.gap(
        `${gapPath}/PropertyValuation`,
        'NO_SOURCE',
        'capital transactions',
        `The stamp-duty value of property ${row.transaction.id} exceeds 110% of the price; s.50C would replace the price, and the engine does not apply it`,
      );
    }
    return consideration;
  };

  // Short-term land and building.
  if (propertyShort.length > 0) {
    const dtls = propertyShort.map((row) => {
      const t = row.transaction;
      const consideration = adoptedConsideration(row);
      const deductions = money(t.acquisitionCost)
        .plus(money(t.improvementCost))
        .plus(money(t.transferExpenses));
      claim(row, stBase);
      const out: Record<string, unknown> = {
        DateofPurchase: t.acquisitionDate,
        DateofSale: t.transferDate,
        FullConsideration: whole(money(t.grossConsideration)),
        PropertyValuation: whole(stampValue(row)),
        FullConsideration50C: whole(consideration),
        AquisitCost: whole(money(t.acquisitionCost)),
        ImproveCost: whole(money(t.improvementCost)),
        ExpOnTrans: whole(money(t.transferExpenses)),
        TotalDedn: whole(deductions),
        Balance: whole(consideration.minus(deductions)),
        DeductionUs54B: whole(row.exemption),
        STCGonImmvblPrprty: whole(row.gain),
      };
      const buyer = transferee(row);
      if (buyer) out['TrnsfImmblPrprty'] = buyer;
      return out;
    });
    b.set(
      `${stBase}/SaleofLandBuild/SaleofLandBuildDtls`,
      dtls,
      'MAPPED_DERIVED',
      'short-term land and building transfers',
    );
  }
  // Short-term listed equity (s.111A).
  if (equityShort.length > 0) {
    const t = sums(equityShort);
    const row = `${stBase}/EquityMFonSTT/0`;
    b.set(`${row}/MFSectionCode`, '1A', 'MAPPED_DERIVED', 'listed equity with STT, s.111A');
    const dtls = `${row}/EquityMFonSTTDtls`;
    b.amount(`${dtls}/FullConsideration`, s(t.consideration), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/AquisitCost`, s(t.acquisition), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/ImproveCost`, s(t.improvement), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/ExpOnTrans`, s(t.expenses), 'capital transactions', true);
    b.amount(
      `${dtls}/DeductSec48/TotalDedn`,
      s(t.acquisition.plus(t.improvement).plus(t.expenses)),
      'capital transactions',
      true,
    );
    b.amount(`${dtls}/BalanceCG`, s(t.gain), 'incomeByHead capital gains', true);
    b.set(`${dtls}/LossSec94of7Or94of8`, 0, 'MAPPED_DERIVED', 'no s.94 loss');
    b.amount(`${dtls}/CapgainonAssets`, s(t.gain), 'incomeByHead capital gains', true);
  }
  // Short-term other assets.
  if (otherShort.length > 0) {
    const t = sums(otherShort);
    const block = assetBlock(otherShort, b, `${stBase}/SaleOnOtherAssets`);
    b.set(
      `${stBase}/SaleOnOtherAssets`,
      { ...block, LossSec94of7Or94of8: 0, CapgainonAssets: whole(t.gain) },
      'MAPPED_DERIVED',
      'short-term gains on assets other than listed equity and property',
    );
    for (const row of otherShort) claim(row, stBase);
  }
  const shortRows = [...equityShort, ...propertyShort, ...otherShort];
  const shortTotal = sums(shortRows).gain;
  if (shortRows.length > 0) {
    b.amount(`${stBase}/TotalSTCG`, s(shortTotal), 'sum of short-term gains', true);
  }

  // Long-term land and building (unindexed; the indexed option is withheld above).
  let excessTax = ZERO;
  let propertyLongTotal = ZERO;
  if (propertyLong.length > 0) {
    const ltDtls = propertyLong.map((row) => {
      const t = row.transaction;
      const consideration = adoptedConsideration(row);
      const deductions = money(t.acquisitionCost)
        .plus(money(t.improvementCost))
        .plus(money(t.transferExpenses));
      const balance = consideration.minus(deductions);
      claim(row, ltBase);
      const before = row.indexation !== undefined;
      const indexedDeductions = before
        ? (row.indexation?.indexedCost ?? ZERO)
            .plus(row.indexation?.indexedImprovement ?? ZERO)
            .plus(money(t.transferExpenses))
        : ZERO;
      const balanceIndexed = before ? consideration.minus(indexedDeductions) : ZERO;
      const gainIndexed = before ? balanceIndexed.minus(row.exemption) : ZERO;
      const taxPlain = row.gain.greaterThan(0) ? row.gain.times('0.125') : ZERO;
      const taxIndexed = gainIndexed.greaterThan(0) ? gainIndexed.times('0.2') : ZERO;
      const excess = before && taxPlain.greaterThan(taxIndexed) ? taxPlain.minus(taxIndexed) : ZERO;
      excessTax = excessTax.plus(excess);
      propertyLongTotal = propertyLongTotal.plus(row.gain);
      const improvementYear =
        detailString(t, 'improvementFinancialYear') ?? financialYear(t.acquisitionDate ?? '');
      const improvements = money(t.improvementCost);
      const out: Record<string, unknown> = {
        FullConsideration: whole(money(t.grossConsideration)),
        DateofPurchase: t.acquisitionDate,
        DateofSale: t.transferDate,
        PropertyValuation: whole(stampValue(row)),
        FullConsideration50C: whole(consideration),
        AquisitCost: whole(money(t.acquisitionCost)),
        AquisitCostIndex: whole(before ? (row.indexation?.indexedCost ?? ZERO) : ZERO),
        CostOfImprovements: {
          CostOfImprovementsDtls: improvements.greaterThan(0)
            ? [
                {
                  slno: 1,
                  ImproveCost: whole(improvements),
                  ImproveDate: improvementYear,
                  CostOfImpIndex: whole(
                    before ? (row.indexation?.indexedImprovement ?? ZERO) : ZERO,
                  ),
                },
              ]
            : [],
          TotalImprovecost: whole(improvements),
          TotalindexImprovecost: whole(
            before ? (row.indexation?.indexedImprovement ?? ZERO) : ZERO,
          ),
        },
        ExpOnTrans: whole(money(t.transferExpenses)),
        TotalDedn: whole(deductions),
        TotalDednForEiB: whole(indexedDeductions),
        Balance: whole(balance),
        BalanceForEiB: whole(balanceIndexed),
        ExemptionOrDednUs54: {
          ExemptionOrDednUs54Dtls: row.exemptionSection
            ? [{ ExemptionSecCode: row.exemptionSection, ExemptionAmount: whole(row.exemption) }]
            : [],
          ExemptionGrandTotal: whole(row.exemption),
        },
        LTCGonImmvblPrprty: whole(row.gain),
        LTCGonImmvblPrprtyBE: whole(gainIndexed),
        TaxSec1121aiiB: whole(taxIndexed),
        TaxSec1121a: whole(taxPlain),
        ExcessAmtSec1121a: whole(excess),
      };
      const buyer = transferee(row);
      if (buyer) out['TrnsfImmblPrprty'] = buyer;
      return out;
    });
    b.set(
      `${ltBase}/SaleofLandBuild`,
      {
        SaleofLandBuildDtls: ltDtls,
        TotalLTCGImmblPrprty: whole(propertyLongTotal),
        TotalExcessTax: whole(excessTax),
      },
      'MAPPED_DERIVED',
      'long-term land and building transfers without indexation',
    );
  }
  // Long-term listed securities (112 proviso, code 22).
  if (listedLong.length > 0) {
    const t = sums(listedLong);
    const deductions = t.acquisition.plus(t.improvement).plus(t.expenses);
    for (const row of listedLong) claim(row, ltBase);
    b.set(
      `${ltBase}/Proviso112Applicable`,
      [
        {
          Proviso112SectionCode: '22',
          Proviso112Applicabledtls: {
            FullConsideration: whole(t.consideration),
            DeductSec48: {
              AquisitCost: whole(t.acquisition),
              ImproveCost: whole(t.improvement),
              ExpOnTrans: whole(t.expenses),
              TotalDedn: whole(deductions),
            },
            BalanceCG: whole(t.balance),
            DeductionUs54F: whole(t.exemption),
            CapgainonAssets: whole(t.gain),
          },
        },
      ],
      'MAPPED_DERIVED',
      'long-term listed securities without indexation (A-080)',
    );
  }
  // Long-term other assets (code 21).
  if (otherLong.length > 0) {
    const t = sums(otherLong);
    const block = assetBlock(otherLong, b, `${ltBase}/SaleofAssetNADtls`);
    for (const row of otherLong) claim(row, ltBase);
    b.set(
      `${ltBase}/SaleofAssetNADtls/SaleofAssetNA`,
      { ...block, DeductionUs54F: whole(t.exemption), CapgainonAssets: whole(t.gain) },
      'MAPPED_DERIVED',
      'long-term gains on other assets, s.112 at 12.5% (A-080)',
    );
  }
  // Long-term listed equity (s.112A).
  if (equityLong.length > 0) {
    const t = sums(equityLong);
    const eq = `${ltBase}/SaleOfEquityShareUs112A`;
    b.amount(`${eq}/BalanceCG`, s(t.balance), 'Schedule 112A total', true);
    b.amount(`${eq}/DeductionUs54F`, s(t.exemption), 's.54F claim', true);
    b.amount(`${eq}/CapgainonAssets`, s(t.gain), 'Schedule 112A total', true);
    for (const row of equityLong) claim(row, ltBase);
  }
  const longRows = [...equityLong, ...propertyLong, ...listedLong, ...otherLong];
  const longTotal = sums(longRows).gain;
  if (longRows.length > 0) {
    b.amount(`${ltBase}/TotalLTCG`, s(longTotal), 'sum of long-term gains', true);
  }

  // Table D: deductions claimed.
  if (deductionTotal.greaterThan(0)) {
    const claimed: Record<string, unknown> = {};
    for (const [key, list] of Object.entries(deductions54)) {
      if (list.length > 0) claimed[key] = list;
    }
    claimed['TotDeductClaim'] = whole(deductionTotal);
    b.set(
      `${cg}/DeducClaimInfo`,
      claimed,
      'MAPPED_DERIVED',
      'exemptions under ss.54, 54B, 54EC, 54F',
    );
  }

  // Virtual digital assets.
  if (vdaRows.length > 0) {
    const dtls = vdaRows.map((row) => {
      const t = row.transaction;
      return {
        DateofAcquisition: t.acquisitionDate,
        DateofTransfer: t.transferDate,
        HeadUndIncTaxed: 'CG',
        AcquisitionCost: whole(money(t.acquisitionCost)),
        ConsidReceived: whole(money(t.grossConsideration)),
        IncomeFromVDA: whole(row.gain),
      };
    });
    b.set(
      `${base}/ScheduleVDA/ScheduleVDADtls`,
      dtls,
      'MAPPED_DERIVED',
      'virtual digital asset transfers',
    );
    const positive = vdaRows.reduce(
      (total, row) => (row.gain.greaterThan(0) ? total.plus(row.gain) : total),
      ZERO,
    );
    b.amount(`${base}/ScheduleVDA/TotIncCapGain`, s(positive), 'sum of positive incomes', true);
    b.amount(`${cg}/IncmFromVDATrnsf`, s(positive), 'Schedule VDA total', true);
  }
  const positiveVda = vdaRows.reduce(
    (total, row) => (row.gain.greaterThan(0) ? total.plus(row.gain) : total),
    ZERO,
  );
  const sumOfCg = shortTotal.plus(longTotal);
  b.amount(`${cg}/SumOfCGIncm`, s(sumOfCg), 'short-term + long-term gains', true);
  b.amount(
    `${cg}/TotScheduleCGFor23`,
    s(sumOfCg.plus(positiveVda)),
    'capital gains + virtual digital asset income',
    true,
  );

  // Table E: set-off of the year's capital losses.
  const tableE = `${cg}/CurrYrLosses`;
  const lossColumn: Record<Category, string> = {
    STCG20Per: 'StclSetoff20Per',
    STCGAppRate: 'StclSetoffAppRate',
    LTCG12_5Per: 'LtclSetOff12_5Per',
  };
  const inRow: Record<Category, string> = {
    STCG20Per: 'InStcg20Per',
    STCGAppRate: 'InStcgAppRate',
    LTCG12_5Per: 'InLtcg12_5Per',
  };
  const totalSetOff: Record<Category, Money> = {
    STCG20Per: ZERO,
    STCGAppRate: ZERO,
    LTCG12_5Per: ZERO,
  };
  for (const category of order) {
    b.amount(
      `${tableE}/InLossSetOff/${lossColumn[category]}`,
      s(loss[category]),
      'net loss in the category',
      true,
    );
    b.amount(
      `${tableE}/${inRow[category]}/CurrYearIncome`,
      s(gains[category]),
      'gain in the category',
      true,
    );
    b.amount(
      `${tableE}/${inRow[category]}/CurrYrCapGain`,
      s(afterSetOff[category]),
      'gain after set-off',
      true,
    );
    for (const lossCategory of order) {
      const used = setOff[lossCategory][category];
      if (lossCategory === category) continue;
      const column = lossColumn[lossCategory];
      if (used) {
        b.amount(`${tableE}/${inRow[category]}/${column}`, s(used), 'loss set off', true);
        totalSetOff[lossCategory] = totalSetOff[lossCategory].plus(used);
      }
    }
  }
  for (const category of order) {
    b.amount(
      `${tableE}/TotLossSetOff/${lossColumn[category]}`,
      s(totalSetOff[category]),
      'sum of set-offs',
      true,
    );
    b.amount(
      `${tableE}/LossRemainSetOff/${lossColumn[category]}`,
      s(remainingLoss[category]),
      'loss left after set-off',
      true,
    );
  }

  // Table F: accrual by date.
  // The quarters of a category add up to its income after the year's own set-off (portal rules
  // 577 and 578); a set-off is taken off the latest quarters first (assumption A-084).
  const QUARTERS = [
    'Upto15Of6',
    'Upto15Of9',
    'Up16Of9To15Of12',
    'Up16Of12To15Of3',
    'Up16Of3To31Of3',
  ] as const;
  const quarters = (group: string, selected: Row[], target: Money): void => {
    const byQuarter = new Map<string, Money>(QUARTERS.map((q) => [q, ZERO]));
    for (const row of selected) {
      if (!row.gain.greaterThan(0)) continue;
      const q = quarterKey(row.transaction.transferDate as string, fyStart);
      byQuarter.set(q, (byQuarter.get(q) ?? ZERO).plus(row.gain));
    }
    let surplus = [...byQuarter.values()]
      .reduce((total, value) => total.plus(value), ZERO)
      .minus(target);
    if (target.isZero() && surplus.isZero()) return;
    for (const q of [...QUARTERS].reverse()) {
      if (!surplus.greaterThan(0)) break;
      const have = byQuarter.get(q) ?? ZERO;
      const cut = surplus.lessThan(have) ? surplus : have;
      byQuarter.set(q, have.minus(cut));
      surplus = surplus.minus(cut);
    }
    for (const q of QUARTERS) {
      b.amount(
        `${cg}/AccruOrRecOfCG/${group}/DateRange/${q}`,
        s(byQuarter.get(q) ?? ZERO),
        'capital transactions by transfer date',
        true,
      );
    }
  };
  quarters('ShortTermUnder20Per', equityShort, afterSetOff.STCG20Per);
  quarters('ShortTermUnderAppRate', [...propertyShort, ...otherShort], afterSetOff.STCGAppRate);
  quarters('LongTermUnder12_5Per', longRows, afterSetOff.LTCG12_5Per);
  quarters('VDATrnsfGainsUnder30Per', vdaRows, positiveVda);

  // ---- Schedule SI.
  const taxOf = (code: string): Money =>
    money(detail.buckets.find((bucket) => bucket.code === code)?.tax);
  const siRows: Array<[string, number, Money, Money]> = [];
  const shortSpecial = afterBfByCategory.STCG20Per;
  if (shortSpecial.greaterThan(0)) siRows.push(['1A', 20, shortSpecial, taxOf('STCG_111A')]);
  const gain112A = engineAfter('LTCG_112A');
  if (gain112A.greaterThan(0)) siRows.push(['2A', 12.5, gain112A, taxOf('LTCG_112A')]);
  const gain112 = engineAfter('LTCG_112');
  if (gain112.greaterThan(0)) {
    // The engine keeps one s.112 bucket; the split between codes 22 (listed securities) and 21
    // (everything else) follows each group's share of the positive gains (A-087). The excess-tax
    // relief of the portal is shown under code 21, whose tax is gross; Part B-TTI takes it off.
    const weight = (rows: Row[]): Money =>
      rows.reduce((total, row) => (row.gain.greaterThan(0) ? total.plus(row.gain) : total), ZERO);
    const listedWeight = weight(listedLong);
    const otherWeight = weight([...propertyLong, ...otherLong]);
    const bucketTax = taxOf('LTCG_112');
    const share = listedWeight.plus(otherWeight).isZero()
      ? ZERO
      : listedWeight.dividedBy(listedWeight.plus(otherWeight));
    const listedIncome = gain112.times(share).toDecimalPlaces(2);
    const listedTax = bucketTax.times(share).toDecimalPlaces(2);
    if (listedIncome.greaterThan(0)) siRows.push(['22', 12.5, listedIncome, listedTax]);
    const otherIncome = gain112.minus(listedIncome);
    if (otherIncome.greaterThan(0)) {
      siRows.push(['21', 12.5, otherIncome, bucketTax.minus(listedTax).plus(excessTax)]);
    }
  }
  const vdaBucket = money(detail.buckets.find((bucket) => bucket.code === 'VDA_115BBH')?.gain);
  if (vdaBucket.greaterThan(0)) siRows.push(['5BBH', 30, vdaBucket, taxOf('VDA_115BBH')]);
  if (siRows.length > 0) {
    const si = `${base}/ScheduleSI`;
    siRows.forEach(([code, rate, income, tax], index) => {
      b.set(
        `${si}/SplCodeRateTax/${index}/SecCode`,
        code,
        'MAPPED_DERIVED',
        'capital gains bucket',
      );
      b.set(`${si}/SplCodeRateTax/${index}/SplRatePercent`, rate, 'MAPPED_DERIVED', 'release rate');
      b.amount(`${si}/SplCodeRateTax/${index}/SplRateInc`, s(income), 'capital gains bucket', true);
      b.amount(`${si}/SplCodeRateTax/${index}/SplRateIncTax`, s(tax), 'capital gains tax', true);
    });
    b.amount(
      `${si}/TotSplRateInc`,
      s(siRows.reduce((total, row) => total.plus(row[2]), ZERO)),
      'sum of rows',
      true,
    );
    b.amount(
      `${si}/TotSplRateIncTax`,
      s(siRows.reduce((total, row) => total.plus(row[3]), ZERO)),
      'sum of rows',
      true,
    );
  }

  const specialTax = detail.buckets.reduce((total, bucket) => total.plus(money(bucket.tax)), ZERO);
  return {
    mapped: true,
    stcg20: afterSetOff.STCG20Per,
    stcgApp: afterSetOff.STCGAppRate,
    ltcg125: afterSetOff.LTCG12_5Per,
    hpSetOff: {
      stcg20: hpByCategory.STCG20Per,
      stcgApp: hpByCategory.STCGAppRate,
      ltcg125: hpByCategory.LTCG12_5Per,
    },
    afterBf: {
      stcg20: afterBfByCategory.STCG20Per,
      stcgApp: afterBfByCategory.STCGAppRate,
      ltcg125: afterBfByCategory.LTCG12_5Per,
    },
    bfSetOff: engineBfByCategory.STCG20Per.plus(engineBfByCategory.STCGAppRate).plus(
      engineBfByCategory.LTCG12_5Per,
    ),
    bfUsed: {
      shortTerm: cells
        .filter((cell) => cell.source === 'BROUGHT_FORWARD' && cell.lossTerm === 'SHORT_TERM')
        .reduce((total, cell) => total.plus(parseMoney(cell.amount)), ZERO),
      longTerm: cells
        .filter((cell) => cell.source === 'BROUGHT_FORWARD' && cell.lossTerm === 'LONG_TERM')
        .reduce((total, cell) => total.plus(parseMoney(cell.amount)), ZERO),
    },
    vda: positiveVda,
    specialTax,
    carryForward: { shortTerm: carriedShort, longTerm: carriedLong },
    broughtForward: detail.broughtForward.map((item) => ({
      originPeriodCode: item.originPeriodCode,
      type: item.type,
      opening: parseMoney(item.opening),
      remaining: parseMoney(item.remaining),
      lapsed: item.lapsed,
    })),
  };
}

/** Financial year label such as 2019-20 for a date, as the schema's improvement-year list expects. */
function financialYear(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  if (!year || !month) return '2001-02';
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

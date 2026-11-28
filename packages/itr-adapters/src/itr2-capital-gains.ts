import type { CapitalTransaction, TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney } from '@taxsuite/tax-engine';
import { ITR2_ZERO_SKELETON } from './itr2-skeleton.generated';
import type { DraftBuilder } from './itr1-ay2026-27';

type Money = ReturnType<typeof parseMoney>;
const ZERO = parseMoney('0');
const ISIN = /^IN[0-9A-Z]{10}$/;

/**
 * ITR-2 AY 2026-27 mapping for listed equity and equity-oriented funds only: short-term gains
 * under s.111A and long-term gains under s.112A, with no loss set-off. Anything else (property,
 * other assets, unlisted shares, virtual digital assets, net losses, exemptions under ss.54 to
 * 54F) is left as a reported gap and the whole schedule is withheld, so the draft never carries a
 * partly right capital-gains section.
 *
 * Assumption A-068 (revised 2026-11-28, owner-unverified, not checked against the official
 * utility): s.112A(1) applies where total income "includes" the gain and taxes only the part
 * above Rs 1,25,000, so Schedule CG, Schedule 112A, Part B-TI, CYLA and BFLA carry the whole
 * gain, and only Schedule SI carries the taxable part after the exemption. Verify against the
 * utility.
 */
export interface Itr2CapitalGainsResult {
  /** True when the schedules were written. */
  mapped: boolean;
  /** Short-term gain at 20%. */
  stcg20: Money;
  /** Long-term gain at 12.5%, before the s.112A exemption (the whole gain is in total income). */
  ltcg125: Money;
  /** Tax at special rates, from the computation. */
  specialTax: Money;
}

const NOT_MAPPED: Itr2CapitalGainsResult = {
  mapped: false,
  stcg20: ZERO,
  ltcg125: ZERO,
  specialTax: ZERO,
};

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

function money(value: string | undefined): Money {
  return value === undefined || value === '' ? ZERO : parseMoney(value);
}

function detailString(transaction: CapitalTransaction, key: string): string | undefined {
  const value = transaction.details[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function mapEquityCapitalGains(
  b: DraftBuilder,
  base: string,
  input: TaxCaseInput,
  computation: TaxComputationOutput,
): Itr2CapitalGainsResult {
  const detail = computation.selectedRegimeDetail?.capitalGains;
  const gapPath = `${base}/ScheduleCGFor23`;
  if (!detail) return NOT_MAPPED;

  const unsupportedBucket = detail.buckets.find(
    (bucket) => bucket.code !== 'STCG_111A' && bucket.code !== 'LTCG_112A',
  );
  const unsupportedLine = detail.lines.find(
    (line) => (line.bucket !== 'STCG_111A' && line.bucket !== 'LTCG_112A') || line.exemption,
  );
  const hasLoss =
    parseMoney(detail.houseLossSetOff ?? '0').greaterThan(0) ||
    detail.lines.some((line) => parseMoney(line.amount).isNegative()) ||
    detail.broughtForward.length > 0 ||
    parseMoney(detail.carryForward.shortTerm).greaterThan(0) ||
    parseMoney(detail.carryForward.longTerm).greaterThan(0);
  if (unsupportedBucket || unsupportedLine || hasLoss) {
    b.gap(
      gapPath,
      'NO_SOURCE',
      'capital gains',
      hasLoss
        ? 'A capital loss is set off or carried forward in this case; the ITR-2 loss schedules are not mapped, so do not file from this draft'
        : 'Capital gains other than listed equity and equity funds (s.111A and s.112A), or any exemption under ss.54, 54F or 54EC, are computed but their ITR-2 schedules are not mapped; do not file from this draft',
    );
    return NOT_MAPPED;
  }

  const transactions = new Map(input.capitalTransactions.map((item) => [item.id, item]));
  const fyStart = Number(/^FY(\d{4})/.exec(input.case.taxPeriod.periodCode)?.[1] ?? '0');

  // Each line's transaction, with the gain the engine computed for it.
  const shortLines: Array<{ transaction: CapitalTransaction; gain: Money }> = [];
  const longLines: Array<{ transaction: CapitalTransaction; gain: Money }> = [];
  for (const line of detail.lines) {
    const transaction = transactions.get(line.transactionId);
    if (!transaction?.transferDate) {
      b.gap(gapPath, 'NO_SOURCE', 'capital gains', 'A capital transaction has no transfer date');
      return NOT_MAPPED;
    }
    (line.bucket === 'STCG_111A' ? shortLines : longLines).push({
      transaction,
      gain: parseMoney(line.amount),
    });
  }

  const sumGain = (rows: typeof shortLines): Money =>
    rows.reduce((total, row) => total.plus(row.gain), ZERO);
  const stcg = sumGain(shortLines);
  const ltcgGross = sumGain(longLines);
  const exemption = parseMoney(detail.exemption112A);
  const ltcgNet = ltcgGross.minus(exemption);
  const taxOf = (code: string): Money =>
    money(detail.buckets.find((bucket) => bucket.code === code)?.tax);

  // --- Schedule 112A.
  if (longLines.length > 0) {
    const rows: Array<Record<string, unknown>> = [];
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
          b.gap(
            `${base}/Schedule112A`,
            'NO_SOURCE',
            'capital transactions',
            `A share bought on or before 31 January 2018 needs its ISIN (transaction ${transaction.id})`,
          );
          return NOT_MAPPED;
        }
        const units = money(transaction.quantity);
        rows.push({
          ShareOnOrBefore: 'BE',
          ISINCode: isin,
          ShareUnitName: detailString(transaction, 'assetDescription') ?? isin,
          NumSharesUnits: units.toNumber(),
          SalePricePerShareUnit: units.isZero()
            ? 0
            : sale.dividedBy(units).toDecimalPlaces(2).toNumber(),
          TotSaleValue: sale.toDecimalPlaces(0).toNumber(),
          CostAcqWithoutIndx: costWithoutIndex.toDecimalPlaces(0).toNumber(),
          AcquisitionCost: acquisition.toNumber(),
          LTCGBeforelowerB1B2: grandfathered.toDecimalPlaces(0).toNumber(),
          FairMktValuePerShareunit: units.isZero()
            ? 0
            : fmv.dividedBy(units).toDecimalPlaces(2).toNumber(),
          TotFairMktValueCapAst: fmv.toDecimalPlaces(0).toNumber(),
          ExpExclCnctTransfer: expenses.toNumber(),
          TotalDeductions: deductions.toDecimalPlaces(0).toNumber(),
          Balance: balance.toDecimalPlaces(0).toNumber(),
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
      rows.push({
        ShareOnOrBefore: 'AE',
        ISINCode: 'INNOTREQUIRD',
        ShareUnitName: 'CONSOLIDATED',
        TotSaleValue: (consolidated['sale'] as Money).toDecimalPlaces(0).toNumber(),
        CostAcqWithoutIndx: (consolidated['costWithoutIndex'] as Money)
          .toDecimalPlaces(0)
          .toNumber(),
        AcquisitionCost: (consolidated['acquisition'] as Money).toNumber(),
        LTCGBeforelowerB1B2: 0,
        FairMktValuePerShareunit: 0,
        TotFairMktValueCapAst: 0,
        ExpExclCnctTransfer: (consolidated['expenses'] as Money).toNumber(),
        TotalDeductions: (consolidated['deductions'] as Money).toDecimalPlaces(0).toNumber(),
        Balance: (consolidated['balance'] as Money).toDecimalPlaces(0).toNumber(),
      });
    }
    const sch = `${base}/Schedule112A`;
    b.set(
      `${sch}/Schedule112ADtls`,
      rows,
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

  // --- Schedule CG.
  const cg = `${base}/ScheduleCGFor23`;
  b.set(
    cg,
    structuredClone(ITR2_ZERO_SKELETON['ScheduleCGFor23']),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 for the transfers the case does not have',
  );
  if (shortLines.length > 0) {
    const consideration = shortLines.reduce(
      (total, row) => total.plus(money(row.transaction.grossConsideration)),
      ZERO,
    );
    const acquisition = shortLines.reduce(
      (total, row) => total.plus(money(row.transaction.acquisitionCost)),
      ZERO,
    );
    const improvement = shortLines.reduce(
      (total, row) => total.plus(money(row.transaction.improvementCost)),
      ZERO,
    );
    const expenses = shortLines.reduce(
      (total, row) => total.plus(money(row.transaction.transferExpenses)),
      ZERO,
    );
    const deductions = acquisition.plus(improvement).plus(expenses);
    const row = `${cg}/ShortTermCapGainFor23/EquityMFonSTT/0`;
    b.set(`${row}/MFSectionCode`, '1A', 'MAPPED_DERIVED', 'listed equity with STT, s.111A');
    const dtls = `${row}/EquityMFonSTTDtls`;
    b.amount(`${dtls}/FullConsideration`, s(consideration), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/AquisitCost`, s(acquisition), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/ImproveCost`, s(improvement), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/ExpOnTrans`, s(expenses), 'capital transactions', true);
    b.amount(`${dtls}/DeductSec48/TotalDedn`, s(deductions), 'capital transactions', true);
    b.amount(`${dtls}/BalanceCG`, s(stcg), 'incomeByHead capital gains', true);
    b.set(`${dtls}/LossSec94of7Or94of8`, 0, 'MAPPED_DERIVED', 'no s.94 loss');
    b.amount(`${dtls}/CapgainonAssets`, s(stcg), 'incomeByHead capital gains', true);
    b.amount(`${cg}/ShortTermCapGainFor23/TotalSTCG`, s(stcg), 'sum of short-term gains', true);
  }
  if (longLines.length > 0) {
    const eq = `${cg}/LongTermCapGain23/SaleOfEquityShareUs112A`;
    b.amount(`${eq}/BalanceCG`, s(ltcgGross), 'Schedule 112A total', true);
    b.set(`${eq}/DeductionUs54F`, 0, 'MAPPED_DERIVED', 'no s.54F claim');
    b.amount(`${eq}/CapgainonAssets`, s(ltcgGross), 'Schedule 112A total', true);
    b.amount(`${cg}/LongTermCapGain23/TotalLTCG`, s(ltcgGross), 'sum of long-term gains', true);
  }
  b.amount(`${cg}/SumOfCGIncm`, s(stcg.plus(ltcgGross)), 'short-term + long-term gains', true);
  b.set(`${cg}/IncmFromVDATrnsf`, 0, 'MAPPED_DERIVED', 'no virtual digital asset transfer');
  b.amount(
    `${cg}/TotScheduleCGFor23`,
    s(stcg.plus(ltcgGross)),
    'short-term + long-term gains',
    true,
  );
  const loss = `${cg}/CurrYrLosses`;
  b.amount(`${loss}/InStcg20Per/CurrYearIncome`, s(stcg), 'short-term gain at 20%', true);
  b.amount(`${loss}/InStcg20Per/CurrYrCapGain`, s(stcg), 'short-term gain at 20%', true);
  b.amount(`${loss}/InLtcg12_5Per/CurrYearIncome`, s(ltcgGross), 'long-term gain at 12.5%', true);
  b.amount(`${loss}/InLtcg12_5Per/CurrYrCapGain`, s(ltcgGross), 'long-term gain at 12.5%', true);
  for (const [group, rows, key] of [
    ['ShortTermUnder20Per', shortLines, 'ShortTermUnder20Per'],
    ['LongTermUnder12_5Per', longLines, 'LongTermUnder12_5Per'],
  ] as const) {
    const quarters: Record<string, Money> = {};
    for (const row of rows) {
      const quarter = quarterKey(row.transaction.transferDate as string, fyStart);
      quarters[quarter] = (quarters[quarter] ?? ZERO).plus(row.gain);
    }
    for (const [quarter, amount] of Object.entries(quarters)) {
      b.amount(
        `${cg}/AccruOrRecOfCG/${key}/DateRange/${quarter}`,
        s(amount),
        `capital transactions by transfer date (${group})`,
        true,
      );
    }
  }

  // --- Schedule SI.
  const rows: Array<[string, number, Money, Money]> = [];
  if (stcg.greaterThan(0)) rows.push(['1A', 20, stcg, taxOf('STCG_111A')]);
  if (ltcgNet.greaterThan(0)) rows.push(['2A', 12.5, ltcgNet, taxOf('LTCG_112A')]);
  if (rows.length > 0) {
    const si = `${base}/ScheduleSI`;
    rows.forEach(([code, rate, income, tax], index) => {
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
      s(rows.reduce((total, row) => total.plus(row[2]), ZERO)),
      'sum of rows',
      true,
    );
    b.amount(
      `${si}/TotSplRateIncTax`,
      s(rows.reduce((total, row) => total.plus(row[3]), ZERO)),
      'sum of rows',
      true,
    );
  }

  return {
    mapped: true,
    stcg20: stcg,
    ltcg125: ltcgGross,
    specialTax: taxOf('STCG_111A').plus(taxOf('LTCG_112A')),
  };
}

import {
  capitalLossTerm,
  isCapitalGainsLossHead,
  type CapitalTransaction,
  type TaxCaseInput,
  type UUID,
} from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

const ZERO = parseMoney('0');

/**
 * Capital gains for AY 2026-27 (income FY 2025-26), transfers on or after 23 July 2024.
 *
 * STATUS: OWNER-UNVERIFIED engineering candidate (assumptions A-060 to A-066). Every rate,
 * holding period, exemption and index comes from the release; the module only classifies,
 * computes and sets off. It does not decide residence (resident individual is assumed),
 * handle exemptions other than ss.54, 54F and 54EC, carry-forward of losses, or non-individual rules.
 *
 * Buckets:
 *  - STCG_111A   listed equity / equity-oriented fund, STT paid, held 12 months or less (special rate)
 *  - LTCG_112A   the same assets held more than 12 months (special rate, annual exemption)
 *  - LTCG_112    other long-term gains, no indexation (special rate)
 *  - LTCG_112_IDX land or building bought before the rate change, indexed option (special rate)
 *  - STCG_SLAB   short-term gains taxed at slab rates (normal income)
 *  - VDA_115BBH  virtual digital assets: flat rate, only the cost of acquisition is deducted,
 *                no set-off of losses and no carry-forward, no basic-exemption adjustment
 */
export type CapitalGainBucketCode =
  'STCG_111A' | 'LTCG_112A' | 'LTCG_112' | 'LTCG_112_IDX' | 'STCG_SLAB' | 'VDA_115BBH';

export interface CapitalGainBucket {
  code: CapitalGainBucketCode;
  /** Net gain after set-off and the s.112A exemption; never negative. */
  gain: Decimal;
  /** Special rate as a decimal fraction; undefined for slab-rate gains. */
  rate?: Decimal;
}

export interface BroughtForwardCapitalLoss {
  lossId: UUID;
  originPeriodCode: string;
  type: 'SHORT_TERM' | 'LONG_TERM';
  opening: Decimal;
  used: Decimal;
  /** Still carried forward; zero once lapsed. */
  remaining: Decimal;
  lapsed: boolean;
}

export type ExemptionSection = '54' | '54F' | '54EC' | '54B' | '54D' | '54G';

/** One cell of the loss set-off matrix: a loss of one term absorbed by the gain of one bucket. */
export interface SetOffCell {
  source: 'CURRENT_YEAR' | 'BROUGHT_FORWARD';
  lossTerm: 'SHORT_TERM' | 'LONG_TERM';
  bucket: CapitalGainBucketCode;
  amount: Decimal;
}

/** How a gain on pre-rate-change property would look under the indexed option (A-065). */
export interface IndexationDetail {
  indexedCost: Decimal;
  indexedImprovement: Decimal;
  indexedGain: Decimal;
  plainGain: Decimal;
}

export interface CapitalGainLine {
  transactionId: UUID;
  bucket: CapitalGainBucketCode;
  /** Positive gain or negative loss for the transaction, before set-off. */
  amount: Decimal;
  longTerm: boolean;
  /** Reinvestment exemption already taken off `amount` (ss.54, 54F, 54EC). */
  exemption?: { section: ExemptionSection; amount: Decimal };
  /** Present for property bought before the rate change, whichever option was chosen. */
  indexation?: IndexationDetail & { chosen: boolean };
  /** Saving of the indexed option, given as relief against the tax on the unindexed gain (A-081). */
  excessTaxRelief?: Decimal;
}

export interface CapitalGainsComputation {
  buckets: CapitalGainBucket[];
  /** Total of all buckets: what is added to gross total income. */
  total: Decimal;
  /** Part of the total taxed at special rates (excludes slab-rate short-term gains). */
  specialTotal: Decimal;
  /** Net loss that could not be set off in the year (not carried forward by this module). */
  unabsorbedShortTermLoss: Decimal;
  unabsorbedLongTermLoss: Decimal;
  /** Brought-forward capital losses and what was done with each (s.74). */
  broughtForward: BroughtForwardCapitalLoss[];
  exemption112A: Decimal;
  lines: CapitalGainLine[];
  sourceItemIds: UUID[];
  /** House-property loss set off against the special-rate gains above (s.71), if any. */
  houseLossSetOff?: Decimal;
  /** How the house-property loss above was taken off each bucket, and off the s.112A exemption. */
  houseLossDetail?: {
    byBucket: Partial<Record<CapitalGainBucketCode, Decimal>>;
    exemption: Decimal;
  };
  /** Total excess-tax relief to take off the tax on s.112 gains (A-081). */
  excessTaxRelief?: Decimal;
  /** Gains per bucket before any loss was set off, and each loss absorbed by each bucket. */
  grossByBucket?: Partial<Record<CapitalGainBucketCode, Decimal>>;
  setOffCells?: SetOffCell[];
  /** Losses of the year before set-off, by term. */
  currentYearLoss?: { shortTerm: Decimal; longTerm: Decimal };
}

const LISTED_EQUITY = new Set([
  'LISTED_EQUITY',
  'EQUITY_MF',
  'LISTED_EQUITY_SHARE',
  'EQUITY_MUTUAL_FUND',
]);
const LISTED_OTHER = new Set(['LISTED_SECURITY', 'LISTED_BOND', 'LISTED_UNIT']);
const SPECIFIED_MUTUAL_FUND = new Set([
  'DEBT_OTHER_MF',
  'DEBT_MUTUAL_FUND',
  'SPECIFIED_MUTUAL_FUND',
]);
const LAND_BUILDING = new Set(['LAND', 'BUILDING', 'LAND_BUILDING', 'IMMOVABLE_PROPERTY']);
const VIRTUAL_DIGITAL_ASSET = new Set(['VDA_CRYPTO', 'VIRTUAL_DIGITAL_ASSET']);

const EMPTY: CapitalGainsComputation = {
  buckets: [],
  total: ZERO,
  specialTotal: ZERO,
  unabsorbedShortTermLoss: ZERO,
  unabsorbedLongTermLoss: ZERO,
  broughtForward: [],
  exemption112A: ZERO,
  lines: [],
  sourceItemIds: [],
};

/**
 * Sets a current-year house-property loss that normal income could not absorb off against the
 * special-rate gains (s.71(3A)), highest rate first and the s.112A gain last so that its
 * Rs 1,25,000 threshold is kept as long as possible. Virtual digital assets are never reduced
 * (s.115BBH). Once a 112A bucket is exhausted the loss reduces the exemption part, which is
 * still part of total income. Assumption A-076, owner-unverified.
 */
export function setOffLossAgainstGains(
  gains: CapitalGainsComputation,
  loss: Decimal,
): CapitalGainsComputation {
  if (!loss.greaterThan(0)) return gains;
  let remaining = loss;
  const buckets = [...gains.buckets];
  let exemption = gains.exemption112A;
  const reducible = buckets
    .filter((bucket) => bucket.rate !== undefined && bucket.code !== 'VDA_115BBH')
    .sort((a, b) => {
      const byRate = (b.rate as Decimal).comparedTo(a.rate as Decimal);
      if (byRate !== 0) return byRate;
      return (a.code === 'LTCG_112A' ? 1 : 0) - (b.code === 'LTCG_112A' ? 1 : 0);
    });
  const reduced = new Map<CapitalGainBucketCode, Decimal>();
  for (const bucket of reducible) {
    if (remaining.isZero()) break;
    const used = remaining.lessThan(bucket.gain) ? remaining : bucket.gain;
    reduced.set(bucket.code, bucket.gain.minus(used));
    remaining = remaining.minus(used);
  }
  if (remaining.greaterThan(0) && exemption.greaterThan(0)) {
    const used = remaining.lessThan(exemption) ? remaining : exemption;
    exemption = exemption.minus(used);
    remaining = remaining.minus(used);
  }
  const next = buckets
    .map((bucket) =>
      reduced.has(bucket.code) ? { ...bucket, gain: reduced.get(bucket.code) as Decimal } : bucket,
    )
    .filter((bucket) => !bucket.gain.isZero());
  const applied = loss.minus(remaining);
  const special = next
    .filter((bucket) => bucket.rate !== undefined)
    .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO)
    .plus(exemption);
  const total = next.reduce((sum, bucket) => sum.plus(bucket.gain), ZERO).plus(exemption);
  return {
    ...gains,
    buckets: next,
    exemption112A: exemption,
    total,
    specialTotal: special,
    houseLossSetOff: applied,
    houseLossDetail: {
      byBucket: Object.fromEntries(
        [...reduced].map(([code, after]) => [
          code,
          (buckets.find((bucket) => bucket.code === code)?.gain ?? ZERO).minus(after),
        ]),
      ),
      exemption: gains.exemption112A.minus(exemption),
    },
  };
}

/** Whole-month addition clamped to the last day of a shorter month. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Financial year label ("2024-25") that contains an ISO date. */
export function financialYearOf(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function money(
  value: string | undefined,
  field: string,
  issues: IssueCollector,
): Decimal | undefined {
  if (value === undefined || value === '') return undefined;
  return safeMoney(value, field, issues);
}

function detailMoney(
  transaction: CapitalTransaction,
  key: string,
  issues: IssueCollector,
): Decimal | undefined {
  const raw = transaction.details[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    issues.blocker(
      'INVALID_INPUT_AMOUNT',
      `capitalTransactions[${transaction.id}].details.${key} must be a decimal string`,
      `capitalTransactions[${transaction.id}].details.${key}`,
    );
    return undefined;
  }
  return safeMoney(raw, `capitalTransactions[${transaction.id}].details.${key}`, issues);
}

interface ClassifiedGain {
  indexation?: IndexationDetail & { chosen: boolean };
  excessTaxRelief?: Decimal;
  bucket: CapitalGainBucketCode;
  longTerm: boolean;
  amount: Decimal;
  method: string;
}

/**
 * s.50C and s.50CA (A-089): the full value of consideration is replaced by the stamp-duty value
 * of land or building when that value is more than 110% of the price, and by the fair market
 * value of unquoted shares (details.fmv50CA) when it is more than the price. The values come
 * from the transaction's details; without them the price stands.
 */
function applyDeemedConsideration(args: {
  transaction: CapitalTransaction;
  reported: Decimal;
  issues: IssueCollector;
  trace: CalculationTraceBuilder;
}): Decimal {
  const { transaction, reported, issues, trace } = args;
  const isProperty = LAND_BUILDING.has(transaction.assetClass);
  const isUnlisted = transaction.assetClass === 'UNLISTED_SHARES';
  if (!isProperty && !isUnlisted) return reported;
  const key = isProperty ? 'stampDutyValue' : 'fmv50CA';
  const deemed = detailMoney(transaction, key, issues);
  if (deemed === undefined || deemed.isZero()) return reported;
  const replaces = isProperty
    ? deemed.greaterThan(reported.times('1.1'))
    : deemed.greaterThan(reported);
  if (!replaces) return reported;
  trace.add({
    lineCode: `CG.TXN.${transaction.id}.DEEMED_CONSIDERATION`,
    label: `Full value of consideration replaced for ${transaction.assetIdentifier ?? transaction.assetClass}`,
    amount: formatDecimal(deemed),
    method: isProperty
      ? 'stamp-duty value replaces the price because it exceeds 110% of the price'
      : 'fair market value replaces the price because it exceeds the price',
    legalProvision: isProperty ? 's.50C' : 's.50CA',
    sourceFactIds: [transaction.id],
    explanation: `Price ${formatDecimal(reported)} replaced by ${formatDecimal(deemed)}.`,
  });
  return deemed;
}

export function computeCapitalGains(args: {
  input: TaxCaseInput;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): CapitalGainsComputation {
  const { input, reader, trace, issues } = args;
  const transfers = input.capitalTransactions.filter(
    (transaction) => transaction.transactionType === 'TRANSFER',
  );
  const others = input.capitalTransactions.filter(
    (transaction) => transaction.transactionType !== 'TRANSFER',
  );
  for (const transaction of others) {
    issues.warning(
      'CAPITAL_TRANSACTION_NOT_A_TRANSFER',
      `capital transaction ${transaction.id} (${transaction.transactionType}) is recorded but only transfers produce gains`,
      `capitalTransactions[${transaction.id}]`,
    );
  }
  if (transfers.length === 0) return EMPTY;

  const periodFrom = reader.string('CG.PERIOD.FROM');
  const periodTo = reader.string('CG.PERIOD.TO');
  const rateStart = reader.string('CG.RATE_CHANGE_DATE');
  const rate111A = parseMoney(reader.decimal('CG.RATE.STCG_111A'));
  const rate112A = parseMoney(reader.decimal('CG.RATE.LTCG_112A'));
  const rate112 = parseMoney(reader.decimal('CG.RATE.LTCG_112'));
  const rate112Idx = parseMoney(reader.decimal('CG.RATE.LTCG_112_INDEXED'));
  const exemptionLimit = parseMoney(reader.decimal('CG.LTCG_112A.EXEMPTION'));
  const listedMonths = Number(reader.decimal('CG.HOLDING_MONTHS.LISTED'));
  const otherMonths = Number(reader.decimal('CG.HOLDING_MONTHS.OTHER'));
  const cii = new Map(
    reader.objects('CG.CII').map((row) => [String(row['year']), parseMoney(String(row['index']))]),
  );

  const lines: CapitalGainLine[] = [];
  const sourceItemIds: UUID[] = [];
  const bondsUsed = { amount: ZERO };

  for (const transaction of transfers) {
    sourceItemIds.push(transaction.id);
    const path = `capitalTransactions[${transaction.id}]`;
    const { transferDate, acquisitionDate } = transaction;
    if (!transferDate || !acquisitionDate) {
      issues.blocker(
        'CAPITAL_GAIN_DATE_MISSING',
        `${path} needs both an acquisition date and a transfer date`,
        path,
      );
      continue;
    }
    if (transferDate < periodFrom || transferDate > periodTo) {
      issues.blocker(
        'CAPITAL_GAIN_OUTSIDE_PERIOD',
        `${path} transfer date ${transferDate} is outside the period ${periodFrom} to ${periodTo} of this release`,
        path,
      );
      continue;
    }
    if (acquisitionDate > transferDate) {
      issues.blocker(
        'CAPITAL_GAIN_DATE_ORDER',
        `${path} acquisition date is after the transfer date`,
        path,
      );
      continue;
    }
    if (transferDate < rateStart) {
      issues.blocker(
        'CAPITAL_GAIN_PRE_RATE_CHANGE',
        `${path} transfers before ${rateStart} use earlier rates this release does not contain`,
        path,
      );
      continue;
    }
    const reportedConsideration = money(
      transaction.grossConsideration,
      `${path}.grossConsideration`,
      issues,
    );
    const cost = money(transaction.acquisitionCost, `${path}.acquisitionCost`, issues);
    const consideration =
      reportedConsideration === undefined
        ? undefined
        : applyDeemedConsideration({ transaction, reported: reportedConsideration, issues, trace });
    if (consideration === undefined || cost === undefined) {
      issues.blocker(
        'CAPITAL_GAIN_AMOUNT_MISSING',
        `${path} needs a consideration and an acquisition cost`,
        path,
      );
      continue;
    }
    if (VIRTUAL_DIGITAL_ASSET.has(transaction.assetClass)) {
      // s.115BBH: only the cost of acquisition is deducted; expenses and indexation are ignored.
      const vdaGain = consideration.minus(cost);
      lines.push({
        transactionId: transaction.id,
        bucket: 'VDA_115BBH',
        amount: vdaGain,
        longTerm: false,
      });
      trace.add({
        lineCode: `CG.TXN.${transaction.id}`,
        label: `Virtual digital asset ${transaction.assetIdentifier ?? transaction.assetClass}`,
        amount: formatDecimal(vdaGain),
        method: 'consideration - cost of acquisition; no other deduction',
        legalProvision: 's.115BBH',
        sourceFactIds: [transaction.id],
        explanation: 'Taxed at a flat rate; a loss is not set off and is not carried forward.',
      });
      continue;
    }
    const expenses = safeMoney(transaction.transferExpenses, `${path}.transferExpenses`, issues);
    const improvement = safeMoney(transaction.improvementCost, `${path}.improvementCost`, issues);
    const classified = classify({
      transaction,
      consideration,
      cost,
      expenses,
      improvement,
      transferDate,
      acquisitionDate,
      listedMonths,
      otherMonths,
      rateStart,
      cii,
      rate112,
      rate112Idx,
      issues,
    });
    if (!classified) continue;
    const exemption = applyReinvestmentExemption({
      transaction,
      gain: classified.amount,
      longTerm: classified.longTerm,
      consideration,
      expenses,
      transferDate,
      reader,
      issues,
      trace,
      bondsUsed,
    });
    lines.push({
      transactionId: transaction.id,
      bucket: classified.bucket,
      amount: exemption ? classified.amount.minus(exemption.amount) : classified.amount,
      longTerm: classified.longTerm,
      ...(exemption ? { exemption } : {}),
      ...(classified.indexation ? { indexation: classified.indexation } : {}),
      ...(classified.excessTaxRelief ? { excessTaxRelief: classified.excessTaxRelief } : {}),
    });
    trace.add({
      lineCode: `CG.TXN.${transaction.id}`,
      label: `Capital gain ${transaction.assetIdentifier ?? transaction.assetClass}`,
      amount: formatDecimal(classified.amount),
      method: classified.method,
      legalProvision: reader.citation('CG.RATE.LTCG_112')?.legalProvision,
      sourceFactIds: [transaction.id],
      explanation: `${classified.longTerm ? 'Long' : 'Short'}-term gain in bucket ${classified.bucket} before set-off.`,
    });
  }

  // --- Set-off within the head (ss.70 and 74): short-term losses against any capital gain,
  // long-term losses against long-term gains only. Highest rate first, and within a rate the
  // gain without an exemption first (A-064).
  const gross = new Map<CapitalGainBucketCode, Decimal>();
  let shortLoss = ZERO;
  let longLoss = ZERO;
  const lossByCategory = { ST20: ZERO, STAPP: ZERO, LT: ZERO };
  const categoryOf = (code: CapitalGainBucketCode): 'ST20' | 'STAPP' | 'LT' =>
    code === 'STCG_111A' ? 'ST20' : code === 'STCG_SLAB' ? 'STAPP' : 'LT';
  let vdaGain = ZERO;
  let vdaLoss = ZERO;
  for (const line of lines) {
    if (line.bucket === 'VDA_115BBH') {
      if (line.amount.isNegative()) vdaLoss = vdaLoss.plus(line.amount.negated());
      else vdaGain = vdaGain.plus(line.amount);
      continue;
    }
    if (line.amount.isNegative()) {
      const category = categoryOf(line.bucket);
      lossByCategory[category] = lossByCategory[category].plus(line.amount.negated());
      if (line.longTerm) longLoss = longLoss.plus(line.amount.negated());
      else shortLoss = shortLoss.plus(line.amount.negated());
    } else {
      gross.set(line.bucket, (gross.get(line.bucket) ?? ZERO).plus(line.amount));
    }
  }
  const rateOf = (code: CapitalGainBucketCode): Decimal => {
    switch (code) {
      case 'STCG_111A':
        return rate111A;
      case 'LTCG_112A':
        return rate112A;
      case 'LTCG_112':
        return rate112;
      case 'LTCG_112_IDX':
        return rate112Idx;
      default:
        return parseMoney('1'); // slab-rate gains are set off first (they bear the top rate)
    }
  };
  const order = (codes: CapitalGainBucketCode[]): CapitalGainBucketCode[] =>
    [...codes].sort((a, b) => {
      const byRate = rateOf(b).comparedTo(rateOf(a));
      if (byRate !== 0) return byRate;
      return (a === 'LTCG_112A' ? 1 : 0) - (b === 'LTCG_112A' ? 1 : 0);
    });
  const LONG: CapitalGainBucketCode[] = ['LTCG_112A', 'LTCG_112', 'LTCG_112_IDX'];
  const ALL: CapitalGainBucketCode[] = ['STCG_111A', 'STCG_SLAB', ...LONG];

  // A loss first nets against the gains of its own rate category, as the return does (the
  // category's row is the sum of its transactions); only what is left is set off across
  // categories (A-083). The netting is not a set-off cell.
  const CATEGORY_BUCKETS = {
    ST20: ['STCG_111A'],
    STAPP: ['STCG_SLAB'],
    LT: order(LONG),
  } as const;
  for (const category of ['ST20', 'STAPP', 'LT'] as const) {
    let remaining = lossByCategory[category];
    for (const code of CATEGORY_BUCKETS[category] as readonly CapitalGainBucketCode[]) {
      const available = gross.get(code) ?? ZERO;
      if (remaining.isZero() || available.isZero()) continue;
      const used = remaining.lessThan(available) ? remaining : available;
      gross.set(code, available.minus(used));
      remaining = remaining.minus(used);
    }
    lossByCategory[category] = remaining;
  }
  shortLoss = lossByCategory.ST20.plus(lossByCategory.STAPP);
  longLoss = lossByCategory.LT;
  const grossByBucket: Partial<Record<CapitalGainBucketCode, Decimal>> = {};
  for (const [code, amount] of gross) grossByBucket[code] = amount;
  const currentYearLoss = { shortTerm: shortLoss, longTerm: longLoss };
  const setOffCells: SetOffCell[] = [];
  const absorb = (losses: Decimal, allowed: CapitalGainBucketCode[], label: string): Decimal => {
    let remaining = losses;
    for (const code of order(allowed)) {
      const available = gross.get(code) ?? ZERO;
      if (remaining.isZero() || available.isZero()) continue;
      const used = remaining.lessThan(available) ? remaining : available;
      gross.set(code, available.minus(used));
      remaining = remaining.minus(used);
      setOffCells.push({
        source: label.startsWith('BROUGHT_FORWARD') ? 'BROUGHT_FORWARD' : 'CURRENT_YEAR',
        lossTerm: label.endsWith('LONG_TERM') ? 'LONG_TERM' : 'SHORT_TERM',
        bucket: code,
        amount: used,
      });
      trace.add({
        lineCode: `CG.SETOFF.${label}.${code}`,
        label: `${label} capital loss set off against ${code}`,
        amount: formatDecimal(used.negated()),
        method: 'highest-rate gain first, gain without an exemption first',
        legalProvision: 's.70 and s.74',
        explanation: `Loss absorbed ${formatDecimal(used)}; remaining ${formatDecimal(remaining)}.`,
      });
    }
    return remaining;
  };
  // Long-term losses first against long-term gains, then short-term losses against everything left.
  const unabsorbedLong = absorb(longLoss, LONG, 'LONG_TERM');
  const unabsorbedShort = absorb(shortLoss, ALL, 'SHORT_TERM');

  // --- Brought-forward capital losses (s.74), after the current year's own set-off, oldest first.
  const broughtForward = readBroughtForwardLosses(input, reader, issues);
  const useBroughtForward = (
    type: 'SHORT_TERM' | 'LONG_TERM',
    allowed: CapitalGainBucketCode[],
  ) => {
    for (const loss of broughtForward.filter((item) => item.type === type && !item.lapsed)) {
      const remaining = absorb(loss.remaining, allowed, `BROUGHT_FORWARD_${type}`);
      loss.used = loss.remaining.minus(remaining);
      loss.remaining = remaining;
    }
  };
  useBroughtForward('LONG_TERM', LONG);
  useBroughtForward('SHORT_TERM', ALL);

  // --- Annual exemption on s.112A gains.
  const gain112A = gross.get('LTCG_112A') ?? ZERO;
  const exemption = gain112A.lessThan(exemptionLimit) ? gain112A : exemptionLimit;
  gross.set('LTCG_112A', gain112A.minus(exemption));
  if (!exemption.isZero()) {
    trace.add({
      lineCode: 'CG.EXEMPTION.112A',
      label: 'Section 112A annual exemption',
      amount: formatDecimal(exemption.negated()),
      method: 'min(net s.112A gain, annual exemption)',
      legalProvision: reader.citation('CG.LTCG_112A.EXEMPTION')?.legalProvision,
      ruleParameterCode: 'CG.LTCG_112A.EXEMPTION',
      explanation: `Exemption limit ${formatDecimal(exemptionLimit)}.`,
    });
  }

  const buckets: CapitalGainBucket[] = [];
  const specialRates: Partial<Record<CapitalGainBucketCode, Decimal>> = {
    STCG_111A: rate111A,
    LTCG_112A: rate112A,
    LTCG_112: rate112,
    LTCG_112_IDX: rate112Idx,
  };
  for (const code of ['STCG_SLAB', 'STCG_111A', 'LTCG_112A', 'LTCG_112', 'LTCG_112_IDX'] as const) {
    const gain = gross.get(code) ?? ZERO;
    if (gain.isZero()) continue;
    const rate = specialRates[code];
    buckets.push(rate ? { code, gain, rate } : { code, gain });
  }
  if (vdaGain.greaterThan(0)) {
    buckets.push({
      code: 'VDA_115BBH',
      gain: vdaGain,
      rate: parseMoney(reader.decimal('CG.RATE.VDA_115BBH')),
    });
  }
  if (vdaLoss.greaterThan(0)) {
    issues.warning(
      'VDA_LOSS_NOT_SET_OFF',
      `a loss of ${formatDecimal(vdaLoss)} on virtual digital assets is not set off against any income and is not carried forward (s.115BBH)`,
    );
  }
  // Total income includes the whole s.112A gain: the exemption only limits the amount taxed at
  // 12.5% (s.112A(1)(b)), so it stays in the head total and in the special-rate total that is
  // kept out of slab income and Chapter VI-A deductions. The buckets carry the taxable part.
  const total = buckets.reduce((sum, bucket) => sum.plus(bucket.gain), ZERO).plus(exemption);
  const specialTotal = buckets
    .filter((bucket) => bucket.rate !== undefined)
    .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO)
    .plus(exemption);

  if (unabsorbedLong.greaterThan(0) || unabsorbedShort.greaterThan(0)) {
    issues.warning(
      'CAPITAL_LOSS_CARRY_FORWARD',
      `net capital loss remains (short-term ${formatDecimal(unabsorbedShort)}, long-term ${formatDecimal(unabsorbedLong)}); this release does not record carry-forward, so it must be tracked outside the computation`,
    );
  }
  trace.add({
    lineCode: 'CG.TOTAL',
    label: 'Net capital gains',
    amount: formatDecimal(total),
    method:
      'sum of buckets after set-off, plus the s.112A exemption amount (still part of total income)',
    explanation: `${formatDecimal(specialTotal)} is taxed at special rates; the rest at slab rates.`,
    sourceFactIds: sourceItemIds,
  });
  return {
    buckets,
    total,
    specialTotal,
    unabsorbedShortTermLoss: unabsorbedShort,
    unabsorbedLongTermLoss: unabsorbedLong,
    broughtForward,
    exemption112A: exemption,
    lines,
    sourceItemIds,
    excessTaxRelief: lines.reduce((total, line) => total.plus(line.excessTaxRelief ?? ZERO), ZERO),
    grossByBucket,
    setOffCells,
    currentYearLoss,
  };
}

function classify(args: {
  transaction: CapitalTransaction;
  consideration: Decimal;
  cost: Decimal;
  expenses: Decimal;
  improvement: Decimal;
  transferDate: string;
  acquisitionDate: string;
  listedMonths: number;
  otherMonths: number;
  rateStart: string;
  cii: Map<string, Decimal>;
  rate112: Decimal;
  rate112Idx: Decimal;
  issues: IssueCollector;
}): ClassifiedGain | undefined {
  const { transaction, consideration, cost, expenses, improvement, issues } = args;
  const path = `capitalTransactions[${transaction.id}]`;
  const assetClass = transaction.assetClass;
  const isListedEquity =
    LISTED_EQUITY.has(assetClass) &&
    (transaction.sttAmount !== '0.00' || transaction.details['sttPaid'] === true);
  const isListedOther =
    LISTED_OTHER.has(assetClass) || (LISTED_EQUITY.has(assetClass) && !isListedEquity);
  const base = consideration.minus(expenses);

  if (SPECIFIED_MUTUAL_FUND.has(assetClass)) {
    // s.50AA: gain on a specified mutual fund bought on or after 1 April 2023 is always short-term at slab rates.
    if (transaction.acquisitionDate !== undefined && transaction.acquisitionDate >= '2023-04-01') {
      return {
        bucket: 'STCG_SLAB',
        longTerm: false,
        amount: base.minus(cost).minus(improvement),
        method: 'consideration - expenses - cost; deemed short-term under s.50AA',
      };
    }
  }

  const months = isListedEquity || isListedOther ? args.listedMonths : args.otherMonths;
  const longTerm = args.transferDate > addMonths(args.acquisitionDate, months);

  if (isListedEquity) {
    let effectiveCost = cost;
    const fmv =
      detailMoney(transaction, 'fmv31Jan2018', issues) ??
      detailMoney(transaction, 'fmvOn31Jan2018', issues);
    if (longTerm && args.acquisitionDate < '2018-02-01') {
      if (fmv === undefined) {
        issues.blocker(
          'CAPITAL_GAIN_FMV_REQUIRED',
          `${path} was acquired before 1 February 2018; the fair market value on 31 January 2018 is needed for the s.112A cost`,
          path,
        );
        return undefined;
      }
      const cap = fmv.lessThan(consideration) ? fmv : consideration;
      effectiveCost = cost.greaterThan(cap) ? cost : cap;
    }
    const amount = base.minus(effectiveCost).minus(improvement);
    return longTerm
      ? {
          bucket: 'LTCG_112A',
          longTerm: true,
          amount,
          method:
            'consideration - expenses - cost (grandfathered to the 31 Jan 2018 value where applicable)',
        }
      : {
          bucket: 'STCG_111A',
          longTerm: false,
          amount,
          method: 'consideration - expenses - cost - improvement',
        };
  }

  if (!longTerm) {
    return {
      bucket: 'STCG_SLAB',
      longTerm: false,
      amount: base.minus(cost).minus(improvement),
      method: 'consideration - expenses - cost - improvement; taxed at slab rates',
    };
  }

  const plainGain = base.minus(cost).minus(improvement);
  const isProperty = LAND_BUILDING.has(assetClass);
  if (isProperty && args.acquisitionDate < args.rateStart) {
    // Resident individual or HUF may compute the gain with indexation at 20% instead of 12.5% without (A-065).
    const acquisitionYear = financialYearOf(args.acquisitionDate);
    const transferYear = financialYearOf(args.transferDate);
    const baseIndex = args.cii.get(acquisitionYear < '2001-02' ? '2001-02' : acquisitionYear);
    const transferIndex = args.cii.get(transferYear);
    if (baseIndex === undefined || transferIndex === undefined) {
      issues.blocker(
        'CAPITAL_GAIN_INDEX_MISSING',
        `${path} needs a cost inflation index for ${acquisitionYear} and ${transferYear}`,
        path,
      );
      return undefined;
    }
    const improvementYear = String(
      transaction.details['improvementFinancialYear'] ?? acquisitionYear,
    );
    const improvementIndex = args.cii.get(improvementYear);
    if (improvementIndex === undefined) {
      issues.blocker(
        'CAPITAL_GAIN_INDEX_MISSING',
        `${path} needs a cost inflation index for the improvement year ${improvementYear}`,
        path,
      );
      return undefined;
    }
    const indexedCost = cost.times(transferIndex).dividedBy(baseIndex).toDecimalPlaces(2);
    const indexedImprovement = improvement
      .times(transferIndex)
      .dividedBy(improvementIndex)
      .toDecimalPlaces(2);
    const indexedGain = base.minus(indexedCost).minus(indexedImprovement);
    const taxIndexed = indexedGain.greaterThan(0) ? indexedGain.times(args.rate112Idx) : ZERO;
    const taxPlain = plainGain.greaterThan(0) ? plainGain.times(args.rate112) : ZERO;
    const indexation = { indexedCost, indexedImprovement, indexedGain, plainGain };
    // The return takes the unindexed gain into total income and gives the saving of the indexed
    // option as relief against the tax on it (A-081), so the bucket is always LTCG_112.
    const cheaper = taxIndexed.lessThan(taxPlain);
    return {
      bucket: 'LTCG_112',
      longTerm: true,
      amount: plainGain,
      method: cheaper
        ? `unindexed gain; the indexed option (cost ${formatDecimal(indexedCost)}, improvement ${formatDecimal(indexedImprovement)}, CII ${formatDecimal(transferIndex)}/${formatDecimal(baseIndex)}) taxes less, so the saving is given as excess-tax relief`
        : 'consideration - expenses - cost - improvement, without indexation (the indexed option would not tax less)',
      indexation: { ...indexation, chosen: cheaper },
      ...(cheaper ? { excessTaxRelief: taxPlain.minus(taxIndexed) } : {}),
    };
  }
  return {
    bucket: 'LTCG_112',
    longTerm: true,
    amount: plainGain,
    method: 'consideration - expenses - cost - improvement, without indexation',
  };
}

/**
 * ss.54B (agricultural land), 54D (compulsory acquisition of an industrial undertaking's land or
 * building) and 54G (shifting an industrial undertaking out of an urban area). Unlike ss.54 and
 * 54F they apply to short-term gains too, and they have no Rs 10 crore cap. The exemption is the
 * lower of the gain and the new asset's cost (plus any Capital Gains Account deposit, and for
 * s.54G the shifting expenses). The conditions about how the old asset was used are taken as
 * yes/no answers from the transaction's details; an unanswered one blocks the run (A-077 to
 * A-079, owner-unverified).
 */
function applyUseBasedExemption(args: {
  transaction: CapitalTransaction;
  gain: Decimal;
  transferDate: string;
  reader: RuleParameterReader;
  issues: IssueCollector;
  trace: CalculationTraceBuilder;
  section: '54B' | '54D' | '54G';
}): { section: ExemptionSection; amount: Decimal } | undefined {
  const { transaction, gain, issues, reader, trace, transferDate, section } = args;
  if (!gain.greaterThan(0)) return undefined;
  const path = `capitalTransactions[${transaction.id}]`;
  const kind = transaction.details['propertyKind'];
  const landOrBuilding = LAND_BUILDING.has(transaction.assetClass);
  const eligible =
    section === '54B'
      ? landOrBuilding && kind === 'AGRICULTURAL_LAND'
      : section === '54D'
        ? landOrBuilding && kind === 'INDUSTRIAL_UNDERTAKING'
        : kind === 'INDUSTRIAL_UNDERTAKING';
  if (!eligible) {
    issues.blocker(
      'EXEMPTION_ASSET_NOT_ELIGIBLE',
      section === '54B'
        ? `${path}: s.54B needs agricultural land (details.propertyKind AGRICULTURAL_LAND)`
        : section === '54D'
          ? `${path}: s.54D needs land or a building of an industrial undertaking (details.propertyKind INDUSTRIAL_UNDERTAKING)`
          : `${path}: s.54G needs an asset of an industrial undertaking (details.propertyKind INDUSTRIAL_UNDERTAKING)`,
      `${path}.details.exemptionSection`,
    );
    return undefined;
  }
  const conditions: Array<[string, string]> =
    section === '54B'
      ? [
          [
            'usedForAgriculture',
            'the land was used for agriculture by the taxpayer, a parent or the HUF in the two years before the transfer',
          ],
        ]
      : section === '54D'
        ? [
            ['compulsoryAcquisition', 'the land or building was compulsorily acquired'],
            [
              'usedForIndustry',
              'the industrial undertaking used it in the two years before the transfer',
            ],
          ]
        : [
            [
              'shiftedFromUrbanArea',
              'the undertaking is being shifted from an urban area to elsewhere',
            ],
          ];
  for (const [key, meaning] of conditions) {
    const answer = transaction.details[key];
    if (answer !== 'true' && answer !== 'false') {
      issues.blocker(
        'EXEMPTION_CONDITION_UNKNOWN',
        `${path} claims s.${section}; state whether ${meaning} (details.${key} true or false)`,
        `${path}.details.${key}`,
      );
      return undefined;
    }
    if (answer === 'false') {
      issues.warning(
        'EXEMPTION_CONDITION_NOT_MET',
        `${path}: s.${section} is not available because it is not the case that ${meaning}`,
        path,
      );
      return undefined;
    }
  }

  const newCost = detailMoney(transaction, 'newAssetCost', issues) ?? ZERO;
  const deposit = detailMoney(transaction, 'cgasDeposit', issues) ?? ZERO;
  const shifting =
    section === '54G' ? (detailMoney(transaction, 'shiftingExpenses', issues) ?? ZERO) : ZERO;
  const newDateRaw = transaction.details['newAssetDate'];
  const newDate = typeof newDateRaw === 'string' ? newDateRaw : undefined;
  let allowedNew = ZERO;
  if (newCost.greaterThan(0)) {
    if (!newDate) {
      issues.blocker(
        'EXEMPTION_DATE_MISSING',
        `${path} claims s.${section} but gives no date for the new asset (details.newAssetDate)`,
        `${path}.details.newAssetDate`,
      );
      return undefined;
    }
    const earliest =
      section === '54G'
        ? addMonths(transferDate, -Number(reader.decimal('CG.EXEMPTION_54G.MONTHS_BEFORE')))
        : transferDate;
    const latest = addMonths(
      transferDate,
      Number(reader.decimal(`CG.EXEMPTION_${section}.MONTHS_AFTER`)),
    );
    if (newDate < earliest || newDate > latest) {
      issues.warning(
        'EXEMPTION_WINDOW_MISSED',
        `${path}: the new asset dated ${newDate} is outside ${earliest} to ${latest}, so its cost does not count under s.${section}`,
        path,
      );
    } else {
      allowedNew = newCost;
    }
  }
  const recognised = allowedNew.plus(deposit).plus(shifting);
  const amount = recognised.lessThan(gain) ? recognised : gain;
  if (!amount.greaterThan(0)) return undefined;
  trace.add({
    lineCode: `CG.EXEMPTION.${section}.${transaction.id}`,
    label: `Exemption under s.${section}`,
    amount: formatDecimal(amount.negated()),
    method: `lower of the gain and the new asset cost, deposit${section === '54G' ? ' and shifting expenses' : ''} ${formatDecimal(recognised)}`,
    legalProvision: `s.${section}`,
    sourceFactIds: [transaction.id],
    explanation: `Gain ${formatDecimal(gain)} reduced by ${formatDecimal(amount)}. The new asset must be held for three years or the exemption is withdrawn; that is not tracked here.`,
  });
  return { section, amount };
}

function applyReinvestmentExemption(args: {
  transaction: CapitalTransaction;
  gain: Decimal;
  longTerm: boolean;
  consideration: Decimal;
  expenses: Decimal;
  transferDate: string;
  reader: RuleParameterReader;
  issues: IssueCollector;
  trace: CalculationTraceBuilder;
  bondsUsed: { amount: Decimal };
}): { section: ExemptionSection; amount: Decimal } | undefined {
  const { transaction, gain, issues, reader, trace, transferDate } = args;
  const requested = transaction.details['exemptionSection'];
  if (requested === undefined || requested === null || requested === '') return undefined;
  const path = `capitalTransactions[${transaction.id}]`;
  if (
    requested !== '54' &&
    requested !== '54F' &&
    requested !== '54EC' &&
    requested !== '54B' &&
    requested !== '54D' &&
    requested !== '54G'
  ) {
    issues.blocker(
      'EXEMPTION_SECTION_UNSUPPORTED',
      `${path} claims an exemption under ${String(requested)}; this release supports ss.54, 54B, 54D, 54EC, 54F and 54G only`,
      `${path}.details.exemptionSection`,
    );
    return undefined;
  }
  if (requested === '54B' || requested === '54D' || requested === '54G') {
    return applyUseBasedExemption({ ...args, section: requested });
  }
  const section = requested;
  if (!args.longTerm) {
    issues.warning(
      'EXEMPTION_NOT_LONG_TERM',
      `${path} claims s.${section} but the gain is not long-term, so no exemption is given`,
      path,
    );
    return undefined;
  }
  if (!gain.greaterThan(0)) return undefined;

  const landOrBuilding = LAND_BUILDING.has(transaction.assetClass);
  const residential = transaction.details['propertyKind'] === 'RESIDENTIAL_HOUSE';
  const wrongAsset =
    section === '54'
      ? !(landOrBuilding && residential)
      : section === '54EC'
        ? !landOrBuilding
        : landOrBuilding && residential;
  if (wrongAsset) {
    issues.blocker(
      'EXEMPTION_ASSET_NOT_ELIGIBLE',
      section === '54'
        ? `${path}: s.54 needs a residential house (assetClass IMMOVABLE_PROPERTY with details.propertyKind RESIDENTIAL_HOUSE)`
        : section === '54EC'
          ? `${path}: s.54EC needs land or a building`
          : `${path}: s.54F is for assets other than a residential house; claim s.54`,
      `${path}.details.exemptionSection`,
    );
    return undefined;
  }

  const newCost = detailMoney(transaction, 'newAssetCost', issues) ?? ZERO;
  const newDateRaw = transaction.details['newAssetDate'];
  const newDate = typeof newDateRaw === 'string' ? newDateRaw : undefined;
  let qualifying: Decimal;
  let basis: string;

  if (section === '54EC') {
    const latest = addMonths(
      transferDate,
      Number(reader.decimal('CG.EXEMPTION_54EC.MONTHS_AFTER')),
    );
    if (!newDate) {
      issues.blocker(
        'EXEMPTION_DATE_MISSING',
        `${path} claims s.54EC but gives no date for the bond investment (details.newAssetDate)`,
        `${path}.details.newAssetDate`,
      );
      return undefined;
    }
    if (newDate < transferDate || newDate > latest) {
      issues.warning(
        'EXEMPTION_WINDOW_MISSED',
        `${path}: the bonds were bought on ${newDate}, outside ${transferDate} to ${latest}, so s.54EC is not allowed`,
        path,
      );
      return undefined;
    }
    const cap = parseMoney(reader.decimal('CG.EXEMPTION_54EC.CAP'));
    const room = cap.minus(args.bondsUsed.amount);
    qualifying = newCost.lessThan(room) ? newCost : room.isNegative() ? ZERO : room;
    basis = `bond investment ${formatDecimal(newCost)} within the ${formatDecimal(cap)} limit shared by all transactions`;
  } else {
    const deposit = detailMoney(transaction, 'cgasDeposit', issues) ?? ZERO;
    const kind =
      transaction.details['newAssetKind'] === 'CONSTRUCTION' ? 'CONSTRUCTION' : 'PURCHASE';
    let allowedNew = ZERO;
    if (newCost.greaterThan(0)) {
      if (!newDate) {
        issues.blocker(
          'EXEMPTION_DATE_MISSING',
          `${path} claims s.${section} but gives no date for the new house (details.newAssetDate)`,
          `${path}.details.newAssetDate`,
        );
        return undefined;
      }
      const earliest = addMonths(
        transferDate,
        -Number(reader.decimal('CG.EXEMPTION_54.MONTHS_BEFORE')),
      );
      const latest = addMonths(
        transferDate,
        Number(
          reader.decimal(
            kind === 'CONSTRUCTION'
              ? 'CG.EXEMPTION_54.MONTHS_AFTER_CONSTRUCTION'
              : 'CG.EXEMPTION_54.MONTHS_AFTER_PURCHASE',
          ),
        ),
      );
      if ((kind === 'PURCHASE' && newDate < earliest) || newDate > latest) {
        issues.warning(
          'EXEMPTION_WINDOW_MISSED',
          `${path}: the new house dated ${newDate} is outside ${kind === 'PURCHASE' ? earliest : transferDate} to ${latest}, so its cost does not count under s.${section}`,
          path,
        );
      } else {
        allowedNew = newCost;
      }
    }
    const invested = allowedNew.plus(deposit);
    const cap = parseMoney(reader.decimal('CG.EXEMPTION_54.COST_CAP'));
    const recognised = invested.greaterThan(cap) ? cap : invested;
    if (section === '54') {
      qualifying = recognised.lessThan(gain) ? recognised : gain;
      basis = `lower of the gain and the new house cost plus deposit ${formatDecimal(recognised)}`;
    } else {
      const other = transaction.details['ownsOtherHouse'];
      if (other !== 'true' && other !== 'false') {
        issues.blocker(
          'EXEMPTION_54F_OTHER_HOUSE_UNKNOWN',
          `${path} claims s.54F; state whether the taxpayer owns more than one other residential house (details.ownsOtherHouse true or false)`,
          `${path}.details.ownsOtherHouse`,
        );
        return undefined;
      }
      if (other === 'true') {
        issues.warning(
          'EXEMPTION_54F_OTHER_HOUSE',
          `${path}: s.54F is not available when the taxpayer owns more than one other residential house`,
          path,
        );
        return undefined;
      }
      const net = args.consideration.minus(args.expenses);
      if (!net.greaterThan(0)) return undefined;
      qualifying = recognised.greaterThanOrEqualTo(net)
        ? gain
        : gain.times(recognised).dividedBy(net).toDecimalPlaces(2, 1);
      basis = `gain x ${formatDecimal(recognised)} / net consideration ${formatDecimal(net)}`;
    }
  }
  if (!qualifying.greaterThan(0)) return undefined;
  const amount = qualifying.greaterThan(gain) ? gain : qualifying;
  if (section === '54EC') args.bondsUsed.amount = args.bondsUsed.amount.plus(amount);
  trace.add({
    lineCode: `CG.EXEMPTION.${section}.${transaction.id}`,
    label: `Exemption under s.${section}`,
    amount: formatDecimal(amount.negated()),
    method: basis,
    legalProvision: `s.${section}`,
    sourceFactIds: [transaction.id],
    explanation: `Long-term gain ${formatDecimal(gain)} reduced by ${formatDecimal(amount)}. The new asset must be held for the lock-in period or the exemption is withdrawn; that is not tracked here.`,
  });
  return { section, amount };
}

const INCOME_YEAR_CODE = /^(?:FY|TY)(\d{4})/;

function readBroughtForwardLosses(
  input: TaxCaseInput,
  reader: RuleParameterReader,
  issues: IssueCollector,
): BroughtForwardCapitalLoss[] {
  const recorded = input.losses.filter((loss) => isCapitalGainsLossHead(loss.lossHeadCode));
  if (recorded.length === 0) return [];
  const limit = Number(reader.decimal('CG.LOSS_CARRY_FORWARD_YEARS'));
  const current = Number(INCOME_YEAR_CODE.exec(input.case.taxPeriod.periodCode)?.[1] ?? NaN);
  const result: BroughtForwardCapitalLoss[] = [];
  for (const loss of [...recorded].sort((a, b) =>
    a.originPeriodCode.localeCompare(b.originPeriodCode),
  )) {
    const type = capitalLossTerm(loss.lossHeadCode, loss.lossTypeCode);
    if (!type) {
      issues.blocker(
        'CAPITAL_LOSS_TYPE_UNKNOWN',
        `brought-forward capital loss ${loss.id} needs a short-term or long-term loss head (CAPITAL_GAINS_STCL or CAPITAL_GAINS_LTCL)`,
        `losses[${loss.id}].lossTypeCode`,
      );
      continue;
    }
    const opening = safeMoney(loss.closingAmount, `losses[${loss.id}].closingAmount`, issues);
    const origin = Number(INCOME_YEAR_CODE.exec(loss.originPeriodCode)?.[1] ?? NaN);
    if (Number.isNaN(current) || Number.isNaN(origin)) {
      issues.blocker(
        'LOSS_YEAR_UNREADABLE',
        `the age of brought-forward capital loss ${loss.id} cannot be read from its period code`,
        `losses[${loss.id}].originPeriodCode`,
      );
      continue;
    }
    // s.74: carried forward for eight assessment years after the year of the loss.
    const lapsed = current - origin > limit;
    if (lapsed) {
      issues.warning(
        'CAPITAL_LOSS_LAPSED',
        `brought-forward capital loss of ${loss.originPeriodCode} is older than ${limit} assessment years and cannot be set off (s.74)`,
        `losses[${loss.id}]`,
      );
    }
    result.push({
      lossId: loss.id,
      originPeriodCode: loss.originPeriodCode,
      type,
      opening,
      used: ZERO,
      remaining: lapsed ? ZERO : opening,
      lapsed,
    });
  }
  return result;
}

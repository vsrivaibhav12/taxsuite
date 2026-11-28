import type { CapitalTransaction, TaxCaseInput, UUID } from '@taxsuite/domain';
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
 * handle exemptions under ss.54 to 54F, carry-forward of losses, or non-individual rules.
 *
 * Buckets:
 *  - STCG_111A   listed equity / equity-oriented fund, STT paid, held 12 months or less (special rate)
 *  - LTCG_112A   the same assets held more than 12 months (special rate, annual exemption)
 *  - LTCG_112    other long-term gains, no indexation (special rate)
 *  - LTCG_112_IDX land or building bought before the rate change, indexed option (special rate)
 *  - STCG_SLAB   short-term gains taxed at slab rates (normal income)
 */
export type CapitalGainBucketCode =
  'STCG_111A' | 'LTCG_112A' | 'LTCG_112' | 'LTCG_112_IDX' | 'STCG_SLAB';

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

export interface CapitalGainLine {
  transactionId: UUID;
  bucket: CapitalGainBucketCode;
  /** Positive gain or negative loss for the transaction, before set-off. */
  amount: Decimal;
  longTerm: boolean;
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
  bucket: CapitalGainBucketCode;
  longTerm: boolean;
  amount: Decimal;
  method: string;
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
    if (VIRTUAL_DIGITAL_ASSET.has(transaction.assetClass)) {
      issues.blocker(
        'VDA_TAXATION_UNSUPPORTED',
        `${path} is a virtual digital asset; s.115BBH (flat rate, no cost other than acquisition, no set-off) is not in this release`,
        path,
      );
      continue;
    }
    const consideration = money(
      transaction.grossConsideration,
      `${path}.grossConsideration`,
      issues,
    );
    const cost = money(transaction.acquisitionCost, `${path}.acquisitionCost`, issues);
    if (consideration === undefined || cost === undefined) {
      issues.blocker(
        'CAPITAL_GAIN_AMOUNT_MISSING',
        `${path} needs a consideration and an acquisition cost`,
        path,
      );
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
    lines.push({
      transactionId: transaction.id,
      bucket: classified.bucket,
      amount: classified.amount,
      longTerm: classified.longTerm,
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
  for (const line of lines) {
    if (line.amount.isNegative()) {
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

  const absorb = (losses: Decimal, allowed: CapitalGainBucketCode[], label: string): Decimal => {
    let remaining = losses;
    for (const code of order(allowed)) {
      const available = gross.get(code) ?? ZERO;
      if (remaining.isZero() || available.isZero()) continue;
      const used = remaining.lessThan(available) ? remaining : available;
      gross.set(code, available.minus(used));
      remaining = remaining.minus(used);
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
  const total = buckets.reduce((sum, bucket) => sum.plus(bucket.gain), ZERO);
  const specialTotal = buckets
    .filter((bucket) => bucket.rate !== undefined)
    .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO);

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
    method: 'sum of buckets after set-off and the s.112A exemption',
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
    if (taxIndexed.lessThan(taxPlain)) {
      return {
        bucket: 'LTCG_112_IDX',
        longTerm: true,
        amount: indexedGain.greaterThan(0) ? indexedGain : ZERO,
        method: `indexed cost ${formatDecimal(indexedCost)} and improvement ${formatDecimal(indexedImprovement)} (CII ${formatDecimal(transferIndex)}/${formatDecimal(baseIndex)}); lower tax than the unindexed option`,
      };
    }
  }
  return {
    bucket: 'LTCG_112',
    longTerm: true,
    amount: plainGain,
    method: 'consideration - expenses - cost - improvement, without indexation',
  };
}

const INCOME_YEAR_CODE = /^FY(\d{4})/;

function readBroughtForwardLosses(
  input: TaxCaseInput,
  reader: RuleParameterReader,
  issues: IssueCollector,
): BroughtForwardCapitalLoss[] {
  const recorded = input.losses.filter((loss) => loss.lossHeadCode === 'CAPITAL_GAINS');
  if (recorded.length === 0) return [];
  const limit = Number(reader.decimal('CG.LOSS_CARRY_FORWARD_YEARS'));
  const current = Number(INCOME_YEAR_CODE.exec(input.case.taxPeriod.periodCode)?.[1] ?? NaN);
  const result: BroughtForwardCapitalLoss[] = [];
  for (const loss of [...recorded].sort((a, b) =>
    a.originPeriodCode.localeCompare(b.originPeriodCode),
  )) {
    const type =
      loss.lossTypeCode === 'SHORT_TERM' || loss.lossTypeCode === 'STCL'
        ? 'SHORT_TERM'
        : loss.lossTypeCode === 'LONG_TERM' || loss.lossTypeCode === 'LTCL'
          ? 'LONG_TERM'
          : undefined;
    if (!type) {
      issues.blocker(
        'CAPITAL_LOSS_TYPE_UNKNOWN',
        `brought-forward capital loss ${loss.id} needs lossTypeCode SHORT_TERM or LONG_TERM`,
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

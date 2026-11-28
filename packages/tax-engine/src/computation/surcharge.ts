import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { readBands, taxForBands, type SlabBand } from './slabs';

const ZERO = parseMoney('0');
const ONE = parseMoney('1');

/**
 * Surcharge on income tax. Bands are expressed as total-income thresholds and
 * apply to the tax after rebate. Marginal relief is applied only when the
 * release enables it and computes the tax at the band threshold from the same
 * slab table, so the comparison uses one source of rates.
 */
export function computeSurcharge(args: {
  taxAfterRebate: Decimal;
  totalIncome: Decimal;
  regime: string;
  slabs: readonly SlabBand[];
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): Decimal {
  const { taxAfterRebate, totalIncome, regime, slabs, reader, trace, issues } = args;
  const parameterCode = `SURCHARGE.BANDS.${regime}`;

  if (!reader.has(parameterCode)) {
    trace.add({
      lineCode: `SURCHARGE.${regime}`,
      label: `${regime} regime surcharge`,
      amount: formatDecimal(ZERO),
      method: 'no surcharge parameters in the release',
      explanation: `No surcharge bands are defined for the ${regime} regime.`,
    });
    return ZERO;
  }

  const bands = readBands(reader, parameterCode, issues);
  if (bands.length === 0) return ZERO;

  const band = activeBand(bands, totalIncome);
  let surcharge = taxAfterRebate.times(band.rate);
  let method = `tax after rebate x ${formatDecimal(band.rate)}`;
  let relief = ZERO;

  if (reader.boolean('SURCHARGE.MARGINAL_RELIEF', false) && band.from.gt(0)) {
    // The reference is what is payable at the threshold itself: its tax plus the
    // surcharge the band below charges there (itself relieved where it applies),
    // not the bare tax. Using the bare tax made the total fall at the second and
    // later thresholds.
    const thresholdTotal = totalAtThreshold(band.from, bands, slabs, true);
    const maximumTotal = thresholdTotal.plus(totalIncome.minus(band.from));
    const excess = taxAfterRebate.plus(surcharge).minus(maximumTotal);
    if (excess.gt(0)) {
      relief = excess;
      surcharge = surcharge.minus(excess);
      method += '; marginal relief applied against the threshold tax';
    }
  }

  const citation = reader.citation(parameterCode);
  trace.add({
    lineCode: `SURCHARGE.${regime}`,
    label: `${regime} regime surcharge`,
    amount: formatDecimal(surcharge),
    method,
    legalProvision: citation?.legalProvision,
    ruleParameterCode: parameterCode,
    explanation:
      `Total income ${formatDecimal(totalIncome)} falls in the band starting ${formatDecimal(band.from)} ` +
      `at rate ${formatDecimal(band.rate)}; relief ${formatDecimal(relief)}.`,
  });
  return surcharge;
}

/**
 * Tax plus surcharge payable on an income equal to a threshold, charged under the
 * band that applies strictly below it. Marginal relief is applied recursively so
 * each threshold is anchored to the one beneath it.
 */
function totalAtThreshold(
  threshold: Decimal,
  bands: readonly SlabBand[],
  slabs: readonly SlabBand[],
  relief: boolean,
): Decimal {
  const tax = taxForBands(threshold, slabs);
  let below: SlabBand | undefined;
  for (const band of bands) {
    if (band.from.lessThan(threshold)) below = band;
  }
  if (!below) return tax;
  let surcharge = tax.times(below.rate);
  if (relief && below.from.gt(0)) {
    const anchor = totalAtThreshold(below.from, bands, slabs, relief).plus(
      threshold.minus(below.from),
    );
    const excess = tax.plus(surcharge).minus(anchor);
    if (excess.gt(0)) surcharge = surcharge.minus(excess);
  }
  return tax.plus(surcharge);
}

function activeBand(bands: readonly SlabBand[], income: Decimal): SlabBand {
  let active = bands[0] as SlabBand;
  for (const band of bands) {
    if (income.greaterThanOrEqualTo(band.from)) active = band;
  }
  return active;
}

/**
 * Surcharge when part of the income is taxed at special rates (capital gains). The tax on that
 * part carries the surcharge at the band rate but never above `specialCapRate` (provisos to
 * ss.111A, 112, 112A). Marginal relief compares the total payable with what would be payable on
 * an income of exactly the threshold. The statute does not say how a mixed income shrinks to the
 * threshold; every part is shrunk in proportion, as the open-source reference does (assumption
 * A-074, owner-unverified). The band is chosen on total income, so the 25% and 37% bands, which
 * are tested without special-rate income, are not modelled for such cases.
 */
export function computeMixedSurcharge(args: {
  slabTaxAfterRebate: Decimal;
  normalIncome: Decimal;
  specials: ReadonlyArray<{ taxable: Decimal; inTotalIncome: Decimal; rate: Decimal }>;
  specialTax: Decimal;
  totalIncome: Decimal;
  regime: string;
  slabs: readonly SlabBand[];
  specialCapRate: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): Decimal {
  const { totalIncome, regime, slabs, reader, trace, issues } = args;
  const parameterCode = `SURCHARGE.BANDS.${regime}`;
  if (!reader.has(parameterCode)) return ZERO;
  const bands = readBands(reader, parameterCode, issues);
  if (bands.length === 0) return ZERO;
  const band = activeBand(bands, totalIncome);
  const capped = (rate: Decimal): Decimal =>
    rate.greaterThan(args.specialCapRate) ? args.specialCapRate : rate;

  let surcharge = args.slabTaxAfterRebate
    .times(band.rate)
    .plus(args.specialTax.times(capped(band.rate)));
  let relief = ZERO;
  if (reader.boolean('SURCHARGE.MARGINAL_RELIEF', false) && band.from.gt(0) && totalIncome.gt(0)) {
    let belowRate = ZERO;
    for (const candidate of bands) {
      if (candidate.from.lessThan(band.from)) belowRate = candidate.rate;
    }
    const excess = totalIncome.minus(band.from);
    const shrink = excess.dividedBy(totalIncome);
    const slabAtThreshold = taxForBands(args.normalIncome.times(ONE.minus(shrink)), slabs);
    const specialAtThreshold = args.specials.reduce((sum, part) => {
      const taxable = part.taxable.minus(part.inTotalIncome.times(shrink));
      return taxable.greaterThan(0) ? sum.plus(taxable.times(part.rate)) : sum;
    }, ZERO);
    const taxAtThreshold = slabAtThreshold
      .times(ONE.plus(belowRate))
      .plus(specialAtThreshold.times(ONE.plus(capped(belowRate))));
    const payable = args.slabTaxAfterRebate.plus(args.specialTax).plus(surcharge);
    const over = payable.minus(taxAtThreshold.plus(excess));
    if (over.gt(0)) {
      relief = over.lessThan(surcharge) ? over : surcharge;
      surcharge = surcharge.minus(relief);
    }
  }
  trace.add({
    lineCode: `SURCHARGE.${regime}`,
    label: `${regime} regime surcharge on slab and special-rate tax`,
    amount: formatDecimal(surcharge),
    method:
      'slab tax x band rate + special-rate tax x min(band rate, cap); marginal relief on a proportional income mix',
    legalProvision: reader.citation(parameterCode)?.legalProvision,
    ruleParameterCode: parameterCode,
    explanation: `Total income ${formatDecimal(totalIncome)}, band from ${formatDecimal(band.from)} at ${formatDecimal(band.rate)}; relief ${formatDecimal(relief)} (A-074).`,
  });
  return surcharge;
}

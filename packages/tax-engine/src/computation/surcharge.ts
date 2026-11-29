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
 * Surcharge when part of the income is taxed at special rates (capital gains). Surcharge on the
 * tax on gains under ss.111A, 112 and 112A is capped at `specialCapRate`; virtual digital
 * asset income (s.115BBH) is not capped. The bands above that rate (25% and 37%) are tested on
 * total income excluding the capped gains; when only total income including them passes
 * Rs 2 crore the rate is the capped one on the whole tax. Marginal relief compares the total
 * payable with that on an income of exactly the threshold; the statute does not say how a mixed
 * income shrinks to it, so every part that counts toward the tested income is shrunk in
 * proportion, as the open-source reference does (assumption A-074, owner-unverified).
 * Dividend income, which the statute also excludes from the higher-band test, is not modelled.
 */
export function computeMixedSurcharge(args: {
  slabTaxAfterRebate: Decimal;
  normalIncome: Decimal;
  specials: ReadonlyArray<{
    taxable: Decimal;
    inTotalIncome: Decimal;
    rate: Decimal;
    /** True when the surcharge on this part's tax is capped (ss.111A, 112, 112A). */
    capped: boolean;
  }>;
  specialTax: Decimal;
  totalIncome: Decimal;
  regime: string;
  slabs: readonly SlabBand[];
  specialCapRate: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): Decimal {
  const { totalIncome, regime, slabs, reader, trace, issues, specialCapRate } = args;
  const parameterCode = `SURCHARGE.BANDS.${regime}`;
  if (!reader.has(parameterCode)) return ZERO;
  const bands = readBands(reader, parameterCode, issues);
  if (bands.length === 0) return ZERO;

  const cappedIncome = args.specials
    .filter((part) => part.capped)
    .reduce((sum, part) => sum.plus(part.inTotalIncome), ZERO);
  const excluding = totalIncome.minus(cappedIncome);
  const higher = (band: SlabBand): boolean => band.rate.greaterThan(specialCapRate);
  const measureOf = (band: SlabBand): Decimal => (higher(band) ? excluding : totalIncome);

  let band = bands[0] as SlabBand;
  for (const candidate of bands) {
    if (measureOf(candidate).greaterThanOrEqualTo(candidate.from)) band = candidate;
  }
  const partRate = (rate: Decimal, capped: boolean): Decimal =>
    capped && rate.greaterThan(specialCapRate) ? specialCapRate : rate;
  const partTax = (part: { taxable: Decimal; rate: Decimal }): Decimal =>
    part.taxable.times(part.rate);
  const specialSurchargeAt = (rate: Decimal): Decimal =>
    args.specials.reduce(
      (sum, part) => sum.plus(partTax(part).times(partRate(rate, part.capped))),
      ZERO,
    );

  let surcharge = args.slabTaxAfterRebate.times(band.rate).plus(specialSurchargeAt(band.rate));
  let relief = ZERO;
  const measure = measureOf(band);
  if (reader.boolean('SURCHARGE.MARGINAL_RELIEF', false) && band.from.gt(0) && measure.gt(0)) {
    let belowRate = ZERO;
    for (const candidate of bands) {
      if (candidate.from.lessThan(band.from)) belowRate = candidate.rate;
    }
    const excess = measure.minus(band.from);
    const shrink = excess.dividedBy(measure);
    const slabAtThreshold = taxForBands(args.normalIncome.times(ONE.minus(shrink)), slabs);
    // Total-income bands shrink every part; higher bands shrink only the income that was tested.
    const shrinks = (part: { capped: boolean }): boolean => !higher(band) || !part.capped;
    const atThreshold = args.specials.map((part) => {
      const taxable = shrinks(part)
        ? part.taxable.minus(part.inTotalIncome.times(shrink))
        : part.taxable;
      return { ...part, taxable: taxable.greaterThan(0) ? taxable : ZERO };
    });
    const taxAtThreshold = atThreshold.reduce(
      (sum, part) => sum.plus(partTax(part).times(ONE.plus(partRate(belowRate, part.capped)))),
      slabAtThreshold.times(ONE.plus(belowRate)),
    );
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
      'slab tax x band rate + special-rate tax x band rate (capped parts at the cap); marginal relief on a proportional income mix',
    legalProvision: reader.citation(parameterCode)?.legalProvision,
    ruleParameterCode: parameterCode,
    explanation: `Total income ${formatDecimal(totalIncome)}, tested income ${formatDecimal(measure)}, band from ${formatDecimal(band.from)} at ${formatDecimal(band.rate)}; relief ${formatDecimal(relief)} (A-074).`,
  });
  return surcharge;
}

import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { readBands, taxForBands, type SlabBand } from './slabs';

const ZERO = parseMoney('0');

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
    const taxAtThreshold = taxForBands(band.from, slabs);
    const maximumTotal = taxAtThreshold.plus(totalIncome.minus(band.from));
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

function activeBand(bands: readonly SlabBand[], income: Decimal): SlabBand {
  let active = bands[0] as SlabBand;
  for (const band of bands) {
    if (income.greaterThanOrEqualTo(band.from)) active = band;
  }
  return active;
}

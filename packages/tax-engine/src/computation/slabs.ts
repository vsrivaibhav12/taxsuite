import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';

export interface SlabBand {
  from: Decimal;
  to: Decimal | null;
  rate: Decimal;
}

const ONE = parseMoney('1');
const ZERO = parseMoney('0');

export function readSlabs(
  reader: RuleParameterReader,
  regime: string,
  issues: IssueCollector,
  ageCategory: 'GENERAL' | 'SENIOR' | 'SUPER_SENIOR' = 'GENERAL',
): SlabBand[] {
  const baseCode = `TAX.SLABS.${regime}`;
  if (regime === 'OLD' && ageCategory !== 'GENERAL') {
    const ageCode = `${baseCode}.${ageCategory}`;
    if (reader.objects(ageCode).length > 0) {
      return readBands(reader, ageCode, issues, 'MISSING_SLABS');
    }
    issues.warning(
      'SENIOR_SLABS_FALLBACK',
      `${ageCode} is empty or missing; falling back to the general old-regime slabs`,
      `/parameters/${ageCode}`,
    );
  }
  return readBands(reader, baseCode, issues, 'MISSING_SLABS');
}

/** Reads a contiguous, open-ended band list from any band-shaped parameter. */
export function readBands(
  reader: RuleParameterReader,
  parameterCode: string,
  issues: IssueCollector,
  missingCode = 'MISSING_BANDS',
): SlabBand[] {
  const raw = reader.objects(parameterCode);
  if (raw.length === 0) {
    issues.blocker(
      missingCode,
      `no bands are defined by ${parameterCode}`,
      `/parameters/${parameterCode}`,
    );
    return [];
  }

  const bands: SlabBand[] = [];
  let expectedFrom = ZERO;
  for (const [index, entry] of raw.entries()) {
    const from = bandDecimal(entry, 'from', parameterCode, index, issues);
    const to = entry['to'] === null ? null : bandDecimal(entry, 'to', parameterCode, index, issues);
    const rate = bandDecimal(entry, 'rate', parameterCode, index, issues);
    if (from === null || rate === null || (to === null && entry['to'] !== null)) {
      return [];
    }
    if (!from.equals(expectedFrom)) {
      issues.blocker(
        'INVALID_SLAB',
        `${parameterCode}[${index}] starts at ${formatDecimal(from)} but should start at ${formatDecimal(expectedFrom)}`,
        `/parameters/${parameterCode}`,
      );
      return [];
    }
    if (to === null && index !== raw.length - 1) {
      issues.blocker(
        'INVALID_SLAB',
        `${parameterCode}[${index}] is open-ended before the last band`,
        `/parameters/${parameterCode}`,
      );
      return [];
    }
    if (to !== null && !to.greaterThan(from)) {
      issues.blocker(
        'INVALID_SLAB',
        `${parameterCode}[${index}] has to <= from`,
        `/parameters/${parameterCode}`,
      );
      return [];
    }
    if (rate.isNegative() || rate.greaterThan(ONE)) {
      issues.blocker(
        'INVALID_SLAB',
        `${parameterCode}[${index}] rate ${formatDecimal(rate)} is outside 0 to 1`,
        `/parameters/${parameterCode}`,
      );
      return [];
    }
    bands.push({ from, to, rate });
    if (to === null) break;
    expectedFrom = to;
  }

  if (bands.length > 0 && bands[bands.length - 1]?.to !== null) {
    issues.blocker(
      'INVALID_SLAB',
      `${parameterCode} does not end with an open-ended band`,
      `/parameters/${parameterCode}`,
    );
    return [];
  }
  return bands;
}

/** Progressive tax over the bands; each band's portion is exact decimal arithmetic. */
export function taxForBands(income: Decimal, bands: readonly SlabBand[]): Decimal {
  let tax = ZERO;
  for (const band of bands) {
    if (income.lessThanOrEqualTo(band.from)) break;
    const upper = band.to === null || income.lessThan(band.to) ? income : band.to;
    const portion = upper.minus(band.from);
    if (portion.gt(0)) {
      tax = tax.plus(portion.times(band.rate));
    }
  }
  return tax;
}

export function computeSlabTax(args: {
  totalIncome: Decimal;
  regime: string;
  bands: readonly SlabBand[];
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  ageCategory?: 'GENERAL' | 'SENIOR' | 'SUPER_SENIOR';
}): Decimal {
  const { totalIncome, regime, bands, reader, trace } = args;
  const ageCategory = args.ageCategory ?? 'GENERAL';
  const parameterCode =
    regime === 'OLD' && ageCategory !== 'GENERAL'
      ? `TAX.SLABS.${regime}.${ageCategory}`
      : `TAX.SLABS.${regime}`;
  const citation = reader.citation(parameterCode);
  let tax = ZERO;

  for (const [index, band] of bands.entries()) {
    const upper = band.to === null || totalIncome.lessThan(band.to) ? totalIncome : band.to;
    const portion = upper.minus(band.from);
    const bandTax = portion.gt(0) ? portion.times(band.rate) : ZERO;
    tax = tax.plus(bandTax);
    trace.add({
      lineCode: `TAX.SLAB.${regime}.${index + 1}`,
      label: `${regime} slab ${index + 1}`,
      amount: formatDecimal(bandTax),
      method: `(${formatDecimal(upper)} - ${formatDecimal(band.from)}) x ${formatDecimal(band.rate)}`,
      legalProvision: citation?.legalProvision,
      ruleParameterCode: parameterCode,
      explanation:
        `Band from ${formatDecimal(band.from)} to ${band.to === null ? 'no limit' : formatDecimal(band.to)} ` +
        `at rate ${formatDecimal(band.rate)}.`,
    });
  }

  trace.add({
    lineCode: `TAX.SLAB_TOTAL.${regime}`,
    label: `${regime} regime tax before rebate`,
    amount: formatDecimal(tax),
    method: 'sum of progressive slab amounts',
    legalProvision: citation?.legalProvision,
    ruleParameterCode: parameterCode,
    explanation: 'Tax on total income at the slab rates of the selected regime.',
  });
  return tax;
}

function bandDecimal(
  entry: Record<string, unknown>,
  field: string,
  parameterCode: string,
  index: number,
  issues: IssueCollector,
): Decimal | null {
  const value = entry[field];
  if (typeof value !== 'string') {
    issues.blocker(
      'INVALID_SLAB',
      `${parameterCode}[${index}].${field} must be a decimal string`,
      `/parameters/${parameterCode}`,
    );
    return null;
  }
  try {
    return parseMoney(value);
  } catch (error) {
    issues.blocker(
      'INVALID_SLAB',
      `${parameterCode}[${index}].${field}: ${(error as Error).message}`,
    );
    return null;
  }
}

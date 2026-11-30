import type { CapitalTransaction, IncomeItem, ISODate } from '@taxsuite/domain';
import { parseMoney, type Decimal } from '../money';
import type { CapitalGainLine } from './capital-gains';
import { taxForBands, type SlabBand } from './slabs';

const ZERO = parseMoney('0');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Tax on income that arose after an instalment date, for the provisos to s.234C.
 *
 * The provisos exclude a shortfall caused by under-estimating capital gains (and dividends, from
 * 1 April 2021) when the assessee pays the whole of the tax on that income in the remaining
 * instalments, or by 31 March when none is due. "Tax payable in respect of such income, had it
 * been part of total income" is taken as the tax attributable to it:
 *
 *  - gains at special rates: the tax on the gain's bucket, shared among that bucket's gains in
 *    proportion to their positive amounts;
 *  - slab-rate gains and dividends: the marginal slab tax, that is the slab tax on normal income
 *    less the slab tax on normal income without them;
 *
 * then scaled up by tax before interest over tax before surcharge and cess, so surcharge and
 * cess on that income are included. Assumption A-258, owner-unverified.
 *
 * A dividend carries no date unless the preparer enters `details.accrualDate`; an undated
 * dividend is reported in `undatedDividend` and is never treated as late.
 */
export interface LateIncomeInputs {
  incomeItems: readonly IncomeItem[];
  capitalTransactions: readonly CapitalTransaction[];
  lines: readonly CapitalGainLine[];
  /** Tax per special-rate bucket before surcharge and cess. */
  specialTaxByBucket: ReadonlyMap<string, Decimal>;
  slabs: readonly SlabBand[];
  /** Normal income: total income less income taxed at special rates. */
  normalIncome: Decimal;
  /** Slab tax after rebate plus special-rate tax, before surcharge and cess. */
  taxBeforeSurchargeAndCess: Decimal;
  taxBeforeInterest: Decimal;
}

export interface LateIncome {
  /** Tax, with its share of surcharge and cess, on income that arose after `date`. */
  taxAfter: (date: ISODate) => Decimal;
  /** Dividend income with no date; present means the provisos cannot be applied to it. */
  undatedDividend: Decimal;
  /** True when any dated late-capable income exists at all. */
  hasDatedIncome: boolean;
}

export function buildLateIncome(inputs: LateIncomeInputs): LateIncome {
  const transferDate = new Map<string, ISODate>();
  for (const transaction of inputs.capitalTransactions) {
    if (transaction.transferDate) transferDate.set(transaction.id, transaction.transferDate);
  }

  // Special-rate gains: positive amounts per bucket, to share the bucket's tax.
  const positiveByBucket = new Map<string, Decimal>();
  for (const line of inputs.lines) {
    if (!line.amount.greaterThan(0) || !inputs.specialTaxByBucket.has(line.bucket)) continue;
    positiveByBucket.set(
      line.bucket,
      (positiveByBucket.get(line.bucket) ?? ZERO).plus(line.amount),
    );
  }
  const special: Array<{ date: ISODate; tax: Decimal }> = [];
  const slabIncome: Array<{ date: ISODate; amount: Decimal }> = [];
  for (const line of inputs.lines) {
    const date = transferDate.get(line.transactionId);
    if (!date || !line.amount.greaterThan(0)) continue;
    const bucketTax = inputs.specialTaxByBucket.get(line.bucket);
    if (bucketTax !== undefined) {
      const total = positiveByBucket.get(line.bucket) ?? ZERO;
      if (total.greaterThan(0))
        special.push({ date, tax: bucketTax.times(line.amount).dividedBy(total) });
    } else if (line.bucket === 'STCG_SLAB') {
      slabIncome.push({ date, amount: line.amount });
    }
  }

  let undatedDividend = ZERO;
  for (const item of inputs.incomeItems) {
    if (item.headCode !== 'OTHER_SOURCES') continue;
    const subhead = (item.subheadCode ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (subhead !== 'DIVIDEND') continue;
    const amount = parseMoney(item.grossAmount).minus(parseMoney(item.exemptAmount));
    if (!amount.greaterThan(0)) continue;
    const date = item.details['accrualDate'];
    if (typeof date === 'string' && ISO_DATE.test(date)) slabIncome.push({ date, amount });
    else undatedDividend = undatedDividend.plus(amount);
  }

  const scale = inputs.taxBeforeSurchargeAndCess.greaterThan(0)
    ? inputs.taxBeforeInterest.dividedBy(inputs.taxBeforeSurchargeAndCess)
    : ZERO;
  const slabNow = taxForBands(inputs.normalIncome, inputs.slabs);

  return {
    undatedDividend,
    hasDatedIncome: special.length + slabIncome.length > 0,
    taxAfter: (date) => {
      const specialTax = special
        .filter((item) => item.date > date)
        .reduce((sum, item) => sum.plus(item.tax), ZERO);
      const slabAmount = slabIncome
        .filter((item) => item.date > date)
        .reduce((sum, item) => sum.plus(item.amount), ZERO);
      const floor = inputs.normalIncome.minus(slabAmount);
      const slabTax = slabAmount.greaterThan(0)
        ? slabNow.minus(taxForBands(floor.isNegative() ? ZERO : floor, inputs.slabs))
        : ZERO;
      const attributable = specialTax.plus(slabTax);
      return attributable.times(scale);
    },
  };
}

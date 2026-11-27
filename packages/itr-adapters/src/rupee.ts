import { parseMoney, type Decimal } from '@taxsuite/tax-engine';

/**
 * Exact rupee arithmetic for the return builders and the portal rule checks. Payload amounts are
 * JSON numbers; every sum, difference and percentage here goes through decimal arithmetic so a
 * rate such as 30% or 6% never meets IEEE-754 (R6). Results that are whole rupees come back as
 * plain numbers for the payload; fractional intermediates stay `Decimal`.
 */
export type Amt = number | Decimal;

const dec = (value: Amt | undefined): Decimal =>
  value === undefined
    ? parseMoney('0')
    : typeof value === 'number'
      ? parseMoney(String(value))
      : value;

export function add(...values: Array<Amt | undefined>): Decimal {
  return values.reduce<Decimal>((total, value) => total.plus(dec(value)), parseMoney('0'));
}

export function sub(a: Amt, b: Amt | undefined): Decimal {
  return dec(a).minus(dec(b));
}

/** max(0, a - b): the portal floors every balance, refund and relief-reduced tax at zero. */
export function subFloorZero(a: Amt, b: Amt | undefined): Decimal {
  const result = sub(a, b);
  return result.isNegative() ? parseMoney('0') : result;
}

/** `amount x percent / 100`, exact. */
export function percentOf(amount: Amt, percent: string): Decimal {
  return dec(amount).times(parseMoney(percent)).dividedBy(100);
}

/** The ss.288A/288B rounding to a whole rupee (half rounds up). */
export function roundRupee(value: Amt): number {
  return dec(value).toDecimalPlaces(0, 4).toNumber();
}

export function toNumber(value: Amt): number {
  return dec(value).toNumber();
}

/** True when the two amounts differ by more than `tolerance` whole rupees. */
export function differs(a: Amt, b: Amt, tolerance: number): boolean {
  return dec(a).minus(dec(b)).abs().greaterThan(tolerance);
}

/** a > b as exact decimals. */
export function exceeds(a: Amt, b: Amt): boolean {
  return dec(a).greaterThan(dec(b));
}

/** True when `part` is more than `percent` percent of `whole` (false for a zero whole). */
export function shareExceeds(part: Amt, whole: Amt, percent: string): boolean {
  const base = dec(whole);
  return (
    base.greaterThan(0) &&
    dec(part)
      .times(100)
      .greaterThan(base.times(parseMoney(percent)))
  );
}

/** Net tax after relief: gross - relief, never below zero (portal rules 27 and 541). */
export function netOfRelief(gross: Amt, relief: Amt | undefined): number {
  return subFloorZero(gross, relief).toNumber();
}

/**
 * The balance tax payable and the refund due from the total liability (tax plus interest and
 * fee) and the total taxes paid: at most one of the two is non-zero (portal rules 105, 106,
 * 536 and 537). Shared by the ITR-1, ITR-2 and ITR-4 builders and by the portal rule checks.
 */
export function settle(liability: Amt, paid: Amt): { balance: number; refund: number } {
  return {
    balance: subFloorZero(liability, paid).toNumber(),
    refund: subFloorZero(paid, liability).toNumber(),
  };
}

/** Sums the numeric `keys` of a JSON object, treating absent keys as zero. */
export function sumKeys(
  source: Record<string, unknown> | undefined,
  keys: readonly string[],
): Decimal {
  return keys.reduce<Decimal>((total, key) => {
    const value = source?.[key];
    return typeof value === 'number' ? total.plus(dec(value)) : total;
  }, parseMoney('0'));
}

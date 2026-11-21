import DecimalJs from 'decimal.js';
import type { DecimalString } from '@taxsuite/domain';

/**
 * Tax arithmetic uses a private Decimal constructor. Global Decimal.set()
 * would leak precision and rounding into every other consumer in the process,
 * so the configuration is cloned here and never applied globally.
 */
const Decimal = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_UP,
  toExpNeg: -40,
  toExpPos: 40,
});

export type Decimal = DecimalJs;

export type RoundingMode = 'HALF_UP' | 'HALF_EVEN' | 'DOWN' | 'UP' | 'CEIL' | 'FLOOR';

const ROUNDING: Readonly<Record<RoundingMode, DecimalJs.Rounding>> = {
  HALF_UP: DecimalJs.ROUND_HALF_UP,
  HALF_EVEN: DecimalJs.ROUND_HALF_EVEN,
  DOWN: DecimalJs.ROUND_DOWN,
  UP: DecimalJs.ROUND_UP,
  CEIL: DecimalJs.ROUND_CEIL,
  FLOOR: DecimalJs.ROUND_FLOOR,
};

const MAX_PRECISION = 40;
const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

export class MoneyError extends Error {
  constructor(
    readonly code: 'INVALID_DECIMAL' | 'INVALID_SCALE' | 'DIVISION_BY_ZERO' | 'INVALID_INCREMENT',
    message: string,
  ) {
    super(message);
    this.name = 'MoneyError';
  }
}

export interface MoneyFormat {
  /** Decimal places in the output. Defaults to 2 for INR amounts. */
  scale?: number;
  rounding?: RoundingMode;
}

function assertScale(scale: number): void {
  if (!Number.isInteger(scale) || scale < 0 || scale > 12) {
    throw new MoneyError(
      'INVALID_SCALE',
      `scale must be an integer between 0 and 12, got ${scale}`,
    );
  }
}

/**
 * Parses a plain decimal string. Exponents, NaN, Infinity, whitespace and
 * locale separators are rejected so a value can never change meaning silently.
 */
export function parseDecimal(value: DecimalString, field = 'value'): Decimal {
  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value)) {
    throw new MoneyError(
      'INVALID_DECIMAL',
      `${field} must be a plain decimal string (for example "1234.56"), got ${JSON.stringify(value)}`,
    );
  }
  const digits = value.replace('-', '').replace('.', '').replace(/^0+/, '');
  if (digits.length > MAX_PRECISION) {
    throw new MoneyError(
      'INVALID_DECIMAL',
      `${field} exceeds ${MAX_PRECISION} significant digits and would lose precision`,
    );
  }
  return new Decimal(value);
}

export function formatDecimal(value: Decimal, format: MoneyFormat = {}): DecimalString {
  const scale = format.scale ?? 2;
  assertScale(scale);
  return value.toFixed(scale, ROUNDING[format.rounding ?? 'HALF_UP']);
}

export function roundMoney(value: DecimalString, format: MoneyFormat = {}): DecimalString {
  return formatDecimal(parseMoney(value), format);
}

/** Parses a money value; negative values are permitted for credits and losses. */
export function parseMoney(value: DecimalString, field = 'amount'): Decimal {
  const decimal = parseDecimal(value, field);
  return decimal;
}

export function addMoney(
  left: DecimalString,
  right: DecimalString,
  format: MoneyFormat = {},
): DecimalString {
  return formatDecimal(parseMoney(left, 'left').plus(parseMoney(right, 'right')), format);
}

export function subtractMoney(
  left: DecimalString,
  right: DecimalString,
  format: MoneyFormat = {},
): DecimalString {
  return formatDecimal(parseMoney(left, 'left').minus(parseMoney(right, 'right')), format);
}

export function multiplyMoney(
  amount: DecimalString,
  factor: DecimalString,
  format: MoneyFormat = {},
): DecimalString {
  return formatDecimal(parseMoney(amount).times(parseDecimal(factor, 'factor')), format);
}

export function divideMoney(
  amount: DecimalString,
  divisor: DecimalString,
  format: MoneyFormat = {},
): DecimalString {
  const parsedDivisor = parseDecimal(divisor, 'divisor');
  if (parsedDivisor.isZero()) {
    throw new MoneyError('DIVISION_BY_ZERO', 'divisor must not be zero');
  }
  return formatDecimal(parseMoney(amount).dividedBy(parsedDivisor), format);
}

export function sumMoney(
  amounts: readonly DecimalString[],
  format: MoneyFormat = {},
): DecimalString {
  return formatDecimal(
    amounts.reduce(
      (total, amount, index) => total.plus(parseMoney(amount, `amount[${index}]`)),
      new Decimal(0),
    ),
    format,
  );
}

/**
 * Rounds to a statutory or configured increment. The caller supplies the
 * increment and mode from an approved rule; this function encodes no tax rule.
 */
export function roundToIncrement(
  amount: DecimalString,
  increment: DecimalString,
  rounding: RoundingMode = 'HALF_UP',
  format: MoneyFormat = {},
): DecimalString {
  const parsedIncrement = parseDecimal(increment, 'increment');
  if (!parsedIncrement.isPositive()) {
    throw new MoneyError('INVALID_INCREMENT', 'increment must be greater than zero');
  }
  const scale = format.scale ?? 2;
  assertScale(scale);
  const units = parseMoney(amount).dividedBy(parsedIncrement);
  const rounded = units.toDecimalPlaces(0, ROUNDING[rounding]);
  return formatDecimal(rounded.times(parsedIncrement), { scale, rounding });
}

export function compareMoney(left: DecimalString, right: DecimalString): -1 | 0 | 1 {
  return parseMoney(left, 'left').comparedTo(parseMoney(right, 'right')) as -1 | 0 | 1;
}

export function isZeroMoney(value: DecimalString): boolean {
  return parseMoney(value).isZero();
}

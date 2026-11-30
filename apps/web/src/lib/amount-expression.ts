import { parseAmount } from './quick-entry';
/**
 * Exact amount expressions for spreadsheet cells (never `eval`, never floating point; R6).
 *
 *   =42000*12 + 15000      -> 519000.00
 *   =(85k + 1.2l) / 4       -> 51250.00
 *
 * Numbers accept the same shorthand as the Quick-Entry grammar (k, l, lac, lakh, cr) and Indian
 * grouping. Arithmetic is done on exact rationals (BigInt numerator/denominator), so `1/3*3` is
 * exactly 1. The final value must be a whole number of paise: a result that would need rounding
 * is rejected rather than rounded.
 */
export type ExpressionResult =
  { ok: true; amount: string; expression: string } | { ok: false; reason: string };

interface Rational {
  n: bigint;
  d: bigint; // always > 0
}

const MAX_LENGTH = 200;
const MAX_DIGITS = 40;
const MULTIPLIER: Readonly<Record<string, bigint>> = {
  '': 1n,
  k: 1000n,
  l: 100000n,
  lac: 100000n,
  lakh: 100000n,
  cr: 10000000n,
};

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function make(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new ExpressionError('Division by zero.');
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n, d) || 1n;
  return { n: (sign * n) / g, d: (sign * d) / g };
}

class ExpressionError extends Error {}

type Token =
  { kind: 'num'; value: Rational } | { kind: 'op'; op: '+' | '-' | '*' | '/' | '(' | ')' };

const NUMBER = /^(\d[\d,]*)(?:\.(\d+))?\s*(lakh|lac|cr|k|l)?(?![a-z\d])/i;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let rest = source;
  while (rest.length > 0) {
    const ws = /^\s+/.exec(rest);
    if (ws) {
      rest = rest.slice(ws[0].length);
      continue;
    }
    const ch = rest[0] as string;
    if ('+-*/()'.includes(ch)) {
      tokens.push({ kind: 'op', op: ch as '+' | '-' | '*' | '/' | '(' | ')' });
      rest = rest.slice(1);
      continue;
    }
    const match = NUMBER.exec(rest);
    if (!match) throw new ExpressionError(`Unexpected "${rest.slice(0, 8)}".`);
    const digits = (match[1] ?? '').replaceAll(',', '');
    const fraction = match[2] ?? '';
    if (digits.length + fraction.length > MAX_DIGITS) throw new ExpressionError('Number too long.');
    const multiplier = MULTIPLIER[(match[3] ?? '').toLowerCase()] ?? 1n;
    tokens.push({
      kind: 'num',
      value: make(BigInt(digits + fraction) * multiplier, 10n ** BigInt(fraction.length)),
    });
    rest = rest.slice(match[0].length);
  }
  return tokens;
}

/** Recursive-descent evaluator: expr = term (('+'|'-') term)*; term = factor (('*'|'/') factor)*. */
function evaluate(tokens: Token[]): Rational {
  let position = 0;
  const peek = (): Token | undefined => tokens[position];
  const takeOp = (...ops: string[]): string | undefined => {
    const token = peek();
    if (token?.kind === 'op' && ops.includes(token.op)) {
      position += 1;
      return token.op;
    }
    return undefined;
  };

  const factor = (depth: number): Rational => {
    if (depth > 20) throw new ExpressionError('Too deeply nested.');
    if (takeOp('-')) {
      const value = factor(depth + 1);
      return make(-value.n, value.d);
    }
    if (takeOp('+')) return factor(depth + 1);
    if (takeOp('(')) {
      const value = expression(depth + 1);
      if (!takeOp(')')) throw new ExpressionError('Missing closing bracket.');
      return value;
    }
    const token = peek();
    if (token?.kind === 'num') {
      position += 1;
      return token.value;
    }
    throw new ExpressionError('Expected a number.');
  };
  const term = (depth: number): Rational => {
    let value = factor(depth);
    for (let op = takeOp('*', '/'); op; op = takeOp('*', '/')) {
      const right = factor(depth);
      value =
        op === '*'
          ? make(value.n * right.n, value.d * right.d)
          : make(value.n * right.d, value.d * right.n);
    }
    return value;
  };
  const expression = (depth: number): Rational => {
    let value = term(depth);
    for (let op = takeOp('+', '-'); op; op = takeOp('+', '-')) {
      const right = term(depth);
      const n =
        op === '+' ? value.n * right.d + right.n * value.d : value.n * right.d - right.n * value.d;
      value = make(n, value.d * right.d);
    }
    return value;
  };

  const result = expression(0);
  if (position !== tokens.length)
    throw new ExpressionError('Unexpected input after the expression.');
  return result;
}

/** True when the text is meant as an expression (starts with `=`). */
export function isExpression(raw: string): boolean {
  return raw.trimStart().startsWith('=');
}

export function evaluateAmountExpression(raw: string): ExpressionResult {
  const text = raw.trim();
  if (!text.startsWith('=')) return { ok: false, reason: 'An expression starts with "=".' };
  const body = text.slice(1).trim();
  if (body.length === 0) return { ok: false, reason: 'Enter an expression after "=".' };
  if (body.length > MAX_LENGTH) return { ok: false, reason: 'Expression is too long.' };
  try {
    const value = evaluate(tokenize(body));
    const paise = value.n * 100n;
    if (paise % value.d !== 0n) {
      return {
        ok: false,
        reason: 'The result is not an exact number of paise; nothing was rounded or saved.',
      };
    }
    const cents = paise / value.d;
    const negative = cents < 0n;
    const absolute = negative ? -cents : cents;
    const whole = absolute / 100n;
    const fraction = (absolute % 100n).toString().padStart(2, '0');
    return {
      ok: true,
      amount: `${negative ? '-' : ''}${whole}.${fraction}`,
      expression: `=${body}`,
    };
  } catch (error) {
    if (error instanceof ExpressionError) return { ok: false, reason: error.message };
    throw error;
  }
}

/**
 * Resolves what a user typed into an amount cell: a plain two-decimal amount, a Quick-Entry
 * shorthand (`85k`, `1.2l`) or an `=` expression. Returns null when it is none of these.
 * The raw text is returned too, so a caller can keep it as an audited working note.
 */
export function resolveAmountInput(raw: string): { amount: string; raw: string } | null {
  const text = raw.trim();
  if (text === '') return null;
  if (isExpression(text)) {
    const result = evaluateAmountExpression(text);
    return result.ok ? { amount: result.amount, raw: result.expression } : null;
  }
  if (/^\d+(\.\d{1,2})?$/.test(text)) {
    const [whole = '0', fraction = ''] = text.split('.');
    return { amount: `${whole}.${fraction.padEnd(2, '0')}`, raw: text };
  }
  const shorthand = parseAmount(text);
  return shorthand === null ? null : { amount: shorthand, raw: text };
}

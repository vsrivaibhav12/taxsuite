import { describe, expect, it } from 'vitest';
import { evaluateAmountExpression, isExpression } from './amount-expression';

const ok = (raw: string) => {
  const result = evaluateAmountExpression(raw);
  if (!result.ok) throw new Error(result.reason);
  return result.amount;
};

describe('amount expressions', () => {
  it('evaluates arithmetic exactly', () => {
    expect(ok('=42000*12 + 15000')).toBe('519000.00');
    expect(ok('=(85k + 1.2l) / 4')).toBe('51250.00');
    expect(ok('=1/3*3')).toBe('1.00');
    expect(ok('=0.1+0.2')).toBe('0.30');
  });

  it('accepts shorthand and Indian grouping', () => {
    expect(ok('=12.5l')).toBe('1250000.00');
    expect(ok('=1.4cr')).toBe('14000000.00');
    expect(ok('=1,25,000 + 5k')).toBe('130000.00');
  });

  it('handles unary signs and precedence', () => {
    expect(ok('=-5k + 10k')).toBe('5000.00');
    expect(ok('=2+3*4')).toBe('14.00');
    expect(ok('=(2+3)*4')).toBe('20.00');
  });

  it('keeps the raw expression for the audited working note', () => {
    expect(evaluateAmountExpression('= 2 * 3')).toEqual({
      ok: true,
      amount: '6.00',
      expression: '=2 * 3',
    });
  });

  it('rejects results that are not an exact number of paise', () => {
    const result = evaluateAmountExpression('=1/3');
    expect(result.ok).toBe(false);
    expect(evaluateAmountExpression('=100/8').ok).toBe(true); // 12.50
    expect(ok('=100/8')).toBe('12.50');
    expect(evaluateAmountExpression('=1/1000').ok).toBe(false);
  });

  it('rejects invalid input and never executes code', () => {
    for (const raw of [
      '=',
      '=2+',
      '=(2',
      '=2)',
      '=1/0',
      '=alert(1)',
      '=2**3',
      '=1e3',
      '=constructor',
    ]) {
      expect(evaluateAmountExpression(raw).ok, raw).toBe(false);
    }
    expect(evaluateAmountExpression('2+3').ok).toBe(false);
  });

  it('bounds length and nesting', () => {
    expect(evaluateAmountExpression(`=${'('.repeat(30)}1${')'.repeat(30)}`).ok).toBe(false);
    expect(evaluateAmountExpression(`=${'1+'.repeat(150)}1`).ok).toBe(false);
  });

  it('detects expression input', () => {
    expect(isExpression('  =5')).toBe(true);
    expect(isExpression('5k')).toBe(false);
  });
});

describe('resolveAmountInput', () => {
  it('resolves plain, shorthand and expression input to two-decimal amounts', async () => {
    const { resolveAmountInput } = await import('./amount-expression');
    expect(resolveAmountInput('25000')?.amount).toBe('25000.00');
    expect(resolveAmountInput('25000.5')?.amount).toBe('25000.50');
    expect(resolveAmountInput('85k')?.amount).toBe('85000.00');
    expect(resolveAmountInput('=42000*12+15000')).toEqual({
      amount: '519000.00',
      raw: '=42000*12+15000',
    });
    expect(resolveAmountInput('abc')).toBeNull();
    expect(resolveAmountInput('=1/3')).toBeNull();
    expect(resolveAmountInput('')).toBeNull();
  });
});

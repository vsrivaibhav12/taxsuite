import { describe, expect, it } from 'vitest';
import { parseAmount, parseEntry } from './quick-entry';

describe('parseAmount', () => {
  it('parses shorthand exactly', () => {
    expect(parseAmount('25000')).toBe('25000.00');
    expect(parseAmount('25,000')).toBe('25000.00');
    expect(parseAmount('25k')).toBe('25000.00');
    expect(parseAmount('1.5l')).toBe('150000.00');
    expect(parseAmount('1.5 lac')).toBe('150000.00');
    expect(parseAmount('1.2cr')).toBe('12000000.00');
    expect(parseAmount('40k/mo')).toBe('480000.00');
    expect(parseAmount('45000/m')).toBe('540000.00');
    expect(parseAmount('12.5')).toBe('12.50');
  });
  it('rejects anything that is not an exact paise value', () => {
    expect(parseAmount('12.345')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
  });
  it('does not lose precision on large values', () => {
    expect(parseAmount('99999999999999999.99')).toBe('99999999999999999.99');
  });
});

describe('parseEntry', () => {
  it('maps deduction and credit commands', () => {
    expect(parseEntry('80d 25k')).toMatchObject({
      ok: true,
      amount: '25000.00',
      target: { kind: 'deduction', provisionCode: 'SEC_80D' },
    });
    expect(parseEntry('nps 50000')).toMatchObject({
      ok: true,
      target: { provisionCode: 'SEC_80CCD_1B' },
    });
    expect(parseEntry('adv 25000')).toMatchObject({
      ok: true,
      target: { kind: 'credit', creditType: 'ADVANCE_TAX' },
    });
  });
  it('maps income commands and resolves expressions through the supplied resolver', () => {
    expect(parseEntry('sal 12l')).toMatchObject({
      ok: true,
      amount: '1200000.00',
      target: { kind: 'income', source: 'SALARY' },
    });
    expect(parseEntry('sb 12k')).toMatchObject({ target: { source: 'SAVINGS_ACCOUNT_INTEREST' } });
    expect(parseEntry('fd 30k')).toMatchObject({ target: { source: 'FIXED_DEPOSIT_INTEREST' } });
    expect(parseEntry('div 5k')).toMatchObject({ target: { source: 'DIVIDEND' } });
    expect(parseEntry('sal =12000*12', () => '144000.00')).toMatchObject({ amount: '144000.00' });
    expect(parseEntry('hp 20k').ok).toBe(false);
  });
  it('refuses salary components and unknown commands without a write path', () => {
    expect(parseEntry('basic 900000').ok).toBe(false);
    expect(parseEntry('rent 40k/mo').ok).toBe(false);
    expect(parseEntry('zzz 5').ok).toBe(false);
  });
  it('reports a bad amount', () => {
    expect(parseEntry('80c lots')).toMatchObject({ ok: false });
  });
});

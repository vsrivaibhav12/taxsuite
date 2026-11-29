import { describe, expect, it } from 'vitest';
import type { components } from '@taxsuite/api-client';
import { BOOKS_LINES, BOOKS_LINE_GROUPS } from './books';
import {
  BUSINESS_FACTS,
  factPayload,
  factState,
  isValidAnswer,
  unansweredRequired,
} from './business-facts';

type TaxFact = components['schemas']['TaxFact'];

const fact = (factCode: string, value: unknown, status: TaxFact['status'], version = 1) =>
  ({ id: `${factCode}-${version}`, factCode, value, status, version }) as TaxFact;

const def = (code: string) => {
  const found = BUSINESS_FACTS.find((item) => item.code === code);
  if (!found) throw new Error(code);
  return found;
};

describe('business facts', () => {
  it('lists every code once', () => {
    const codes = BUSINESS_FACTS.map((item) => item.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('validates choices and amounts', () => {
    expect(isValidAnswer(def('ACCOUNTING_METHOD'), 'MERC')).toBe(true);
    expect(isValidAnswer(def('ACCOUNTING_METHOD'), 'ACCRUAL')).toBe(false);
    expect(isValidAnswer(def('FOREIGN_ASSETS'), 'YES')).toBe(true);
    expect(isValidAnswer(def('FOREIGN_ASSETS'), 'Y')).toBe(false);
    expect(isValidAnswer(def('BOOKS_STOCK_CLOSING_FINISHED'), '1200.5')).toBe(true);
    expect(isValidAnswer(def('BOOKS_STOCK_CLOSING_FINISHED'), '-5')).toBe(false);
    expect(isValidAnswer(def('BOOKS_STOCK_CLOSING_FINISHED'), '1,200')).toBe(false);
  });

  it('writes amounts with two decimals and tags the value type', () => {
    expect(factPayload(def('BOOKS_STOCK_CLOSING_FINISHED'), ' 1200 ').value).toBe('1200.00');
    expect(factPayload(def('BOOKS_STOCK_CLOSING_FINISHED'), '1200.5').value).toBe('1200.50');
    expect(factPayload(def('BOOKS_STOCK_CLOSING_FINISHED'), '0').value).toBe('0.00');
    expect(factPayload(def('ACCOUNTING_METHOD'), 'CASH')).toMatchObject({
      value: 'CASH',
      valueType: 'STRING',
    });
  });

  it('reads the confirmed answer and an unconfirmed proposal separately', () => {
    const facts = [
      fact('ACCOUNTING_METHOD', 'CASH', 'SUPERSEDED', 1),
      fact('ACCOUNTING_METHOD', 'MERC', 'CONFIRMED', 2),
      fact('ACCOUNTING_METHOD', 'CASH', 'PROPOSED', 3),
    ];
    const state = factState(facts, 'ACCOUNTING_METHOD');
    expect(state.confirmed).toBe('MERC');
    expect(state.proposed?.value).toBe('CASH');
    expect(factState(facts, 'FII_FPI')).toEqual({ confirmed: undefined, proposed: undefined });
  });

  it('counts only required questions without a confirmed answer', () => {
    const none = unansweredRequired([]);
    expect(none.every((item) => item.required)).toBe(true);
    expect(none.map((item) => item.code)).not.toContain('BOOKS_STOCK_CLOSING_WIP');
    const answered = unansweredRequired([fact('FII_FPI', 'N', 'CONFIRMED')]);
    expect(answered.map((item) => item.code)).not.toContain('FII_FPI');
    expect(answered).toHaveLength(none.length - 1);
  });
});

describe('ledger picker groups', () => {
  it('puts every line in exactly one group', () => {
    const grouped = BOOKS_LINE_GROUPS.flatMap((group) => group.lines);
    expect(grouped).toHaveLength(BOOKS_LINES.length);
    expect(new Set(grouped).size).toBe(BOOKS_LINES.length);
    expect(BOOKS_LINE_GROUPS.every((group) => group.lines.length > 0)).toBe(true);
  });

  it('places a few lines where a preparer would look', () => {
    const groupOf = (line: string) =>
      BOOKS_LINE_GROUPS.find((group) => group.lines.some((l) => l === line))?.label;
    expect(groupOf('PL_EXP_RENT')).toBe('Profit and loss: expenses');
    expect(groupOf('PL_SALES_GOODS')).toBe('Trading account');
    expect(groupOf('BS_CREDITORS')).toBe('Balance sheet: current liabilities and provisions');
    expect(groupOf('BS_BANK')).toBe('Balance sheet: current assets');
    expect(groupOf('TURNOVER')).toBe('Working labels (coarse)');
  });
});

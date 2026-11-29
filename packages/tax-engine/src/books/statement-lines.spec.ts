import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STATEMENT_LINE_CODES,
  STATEMENT_LINES,
  defaultStatementLine,
  isStatementLine,
} from './statement-lines';

const root = resolve(__dirname, '../../../..');

describe('statement lines', () => {
  it('maps Tally reserved groups to a line, the immediate group first', () => {
    expect(defaultStatementLine('Sundry Debtors', 'Current Assets')).toBe('BS_DEBTORS');
    expect(defaultStatementLine('Sundry Creditors', 'Current Liabilities')).toBe('BS_CREDITORS');
    expect(defaultStatementLine('Bank OD', 'Loans (Liability)')).toBe('BS_LOAN_SECURED_BANK');
    expect(defaultStatementLine('Purchase Accounts', 'Purchase Accounts')).toBe('PL_PURCHASES');
    expect(defaultStatementLine('Stock-in-Hand', 'Current Assets')).toBe('STOCK_LEDGER');
  });

  it('falls back to the primary group when the immediate group is user-made', () => {
    expect(defaultStatementLine('Branch Debtors', 'Fixed Assets')).toBe('BS_FIXED_ASSET_NET');
  });

  it('never guesses where the group does not decide the line', () => {
    expect(defaultStatementLine('Sales Accounts', 'Sales Accounts')).toBeUndefined();
    expect(defaultStatementLine('Direct Incomes', 'Direct Incomes')).toBeUndefined();
    expect(defaultStatementLine('Investments', 'Investments')).toBeUndefined();
    expect(defaultStatementLine('Anything Else', 'Unknown Group')).toBeUndefined();
  });

  it('only returns lines that exist', () => {
    for (const group of ['sundry debtors', 'indirect expenses', 'capital account']) {
      const code = defaultStatementLine(group, group);
      expect(code && isStatementLine(code)).toBe(true);
    }
  });

  it('keeps the database, the OpenAPI contract and the code in step', () => {
    const migration = readFileSync(
      resolve(root, 'database/024_ledger_statement_lines.sql'),
      'utf8',
    );
    const openapi = readFileSync(resolve(root, 'api/openapi.yaml'), 'utf8');
    for (const code of STATEMENT_LINE_CODES) {
      expect(migration, code).toContain(`'${code}'`);
      expect(openapi, code).toContain(`- ${code}`);
    }
  });

  it('describes every line with a label, a kind and a side', () => {
    for (const code of STATEMENT_LINE_CODES) {
      const definition = STATEMENT_LINES[code];
      expect(definition.label.length).toBeGreaterThan(2);
      expect(['PL', 'BS', 'STOCK', 'NONE']).toContain(definition.kind);
      expect(['DR', 'CR']).toContain(definition.side);
    }
  });
});

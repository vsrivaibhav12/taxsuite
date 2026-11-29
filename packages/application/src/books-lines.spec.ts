import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATEMENT_LINE_CODES } from '@taxsuite/tax-engine';
import { describe, expect, it } from 'vitest';
import { BOOKS_LINES } from './books';

const root = resolve(__dirname, '../../..');

describe('ledger mapping lines', () => {
  it('accepts every statement line and keeps the coarse ones', () => {
    for (const code of STATEMENT_LINE_CODES) expect(BOOKS_LINES).toContain(code);
    expect(BOOKS_LINES).toContain('TURNOVER');
    expect(new Set(BOOKS_LINES).size).toBe(BOOKS_LINES.length);
  });

  it('keeps the database check and the OpenAPI enum in step with the code', () => {
    const migration = readFileSync(
      resolve(root, 'database/027_manufacturing_statement_lines.sql'),
      'utf8',
    );
    const openapi = readFileSync(resolve(root, 'api/openapi.yaml'), 'utf8');
    for (const code of BOOKS_LINES) {
      expect(migration, code).toContain(`'${code}'`);
      expect(openapi, code).toContain(`- ${code}`);
    }
  });
});

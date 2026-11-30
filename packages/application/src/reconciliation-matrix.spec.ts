import { describe, expect, it } from 'vitest';
import type { ImportReconciliationInput, ImportedFact } from './import-reconciliation';
import { reconcileImports } from './import-reconciliation';
import { buildReconciliationMatrix } from './reconciliation-matrix';

let counter = 0;
const id = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const fact = (documentType: string, value: Record<string, unknown>): ImportedFact => ({
  id: id(),
  documentId: '00000000-0000-4000-8000-0000000000d1',
  documentType,
  factCode: `${documentType}.X.${counter}`,
  value,
  reviewState: 'PENDING',
});
const tds = (source: 'AIS' | 'FORM_26AS', amount: string, over: Record<string, unknown> = {}) =>
  fact(source, {
    source,
    recordType: 'TDS',
    partyName: 'Employer',
    partyTan: 'SYNE12345A',
    section: '192',
    amountPaid: '1500000.00',
    taxDeducted: amount,
    transactionDate: '2026-03-31',
    ...over,
  });

function base(over: Partial<ImportReconciliationInput> = {}): ImportReconciliationInput {
  return {
    imports: [],
    salary: [],
    otherSources: [],
    credits: [],
    form16: { salaryTaxable: null, tdsDeducted: null },
    profile: {
      clientName: 'X',
      clientKind: 'INDIVIDUAL',
      residentialStatus: 'RESIDENT',
      citizenship: 'Indian',
      identityCategory: 'INDIVIDUAL',
      assessmentYear: 'AY 2026-27',
    },
    ...over,
  };
}
const row = (input: ImportReconciliationInput, category: string) =>
  buildReconciliationMatrix(input).rows.find((r) => r.category === category)!;

describe('reconciliation matrix', () => {
  it('always lists the four categories, with empty cells for absent sources', () => {
    const matrix = buildReconciliationMatrix(base());
    expect(matrix.rows.map((r) => r.category)).toEqual([
      'SALARY',
      'SAVINGS_INTEREST',
      'FD_INTEREST',
      'TDS',
    ]);
    expect(matrix.rows[0]).toMatchObject({
      cells: { FORM16_BOOKS: null, FORM_26AS: null, AIS: null, ENTERED: null },
      spread: null,
      allAgree: false,
    });
    expect(matrix.limitations.join(' ')).toContain('Tally');
  });

  it('puts the entered salary once in its cell and signs the differences against it', () => {
    const input = base({
      salary: [
        { id: id(), sourceName: 'A', gross: '1000000.00', exempt: '0.00', taxable: null },
        { id: id(), sourceName: 'B', gross: '500000.00', exempt: '10000.00', taxable: null },
      ],
      form16: { salaryTaxable: '1490000.00', tdsDeducted: null },
      imports: [fact('AIS', { source: 'AIS', recordType: 'SALARY', reportedAmount: '1500000.00' })],
    });
    const salary = row(input, 'SALARY');
    expect(salary.cells).toEqual({
      FORM16_BOOKS: '1490000.00',
      FORM_26AS: null,
      AIS: '1500000.00',
      ENTERED: '1490000.00',
    });
    expect(salary.differences).toEqual([
      { source: 'FORM16_BOOKS', versusEntered: '0.00' },
      { source: 'FORM_26AS', versusEntered: null },
      { source: 'AIS', versusEntered: '10000.00' },
    ]);
    expect(salary.spread).toBe('10000.00');
    expect(salary.allAgree).toBe(false);
  });

  it('counts a TDS entry once per source even when imported twice and in both sources', () => {
    const input = base({
      imports: [
        tds('AIS', '150000.00'),
        tds('AIS', '150000.00'),
        tds('FORM_26AS', '150000.00'),
        tds('FORM_26AS', '20000.00', { partyTan: 'SYNE99999B', section: '194A' }),
      ],
      credits: [{ id: id(), creditType: 'TDS', amount: '150000.00', payer: 'Employer' }],
      form16: { salaryTaxable: null, tdsDeducted: '150000.00' },
    });
    const t = row(input, 'TDS');
    expect(t.cells).toEqual({
      FORM16_BOOKS: '150000.00',
      FORM_26AS: '170000.00',
      AIS: '150000.00',
      ENTERED: '150000.00',
    });
    expect(t.spread).toBe('20000.00');
  });

  it('reports agreement only when two or more sources report and all match to the paisa', () => {
    const agree = base({
      credits: [{ id: id(), creditType: 'TDS', amount: '10.00', payer: 'E' }],
      imports: [tds('AIS', '10.00')],
    });
    expect(row(agree, 'TDS').allAgree).toBe(true);
    const off = base({
      credits: [{ id: id(), creditType: 'TDS', amount: '10.01', payer: 'E' }],
      imports: [tds('AIS', '10.00')],
    });
    expect(row(off, 'TDS')).toMatchObject({ allAgree: false, spread: '0.01' });
    const single = base({
      credits: [{ id: id(), creditType: 'TDS', amount: '10.00', payer: 'E' }],
    });
    expect(row(single, 'TDS').allAgree).toBe(false);
  });

  it('reads interest from entered other sources and AIS', () => {
    const input = base({
      otherSources: [
        {
          id: id(),
          subheadCode: 'BANK_INTEREST',
          sourceCategory: 'SAVINGS_ACCOUNT_INTEREST',
          gross: '4000.50',
        },
      ],
      imports: [
        fact('AIS', {
          source: 'AIS',
          recordType: 'SAVINGS_INTEREST',
          partyName: 'Bank',
          reportedAmount: '4000.00',
        }),
      ],
    });
    const savings = row(input, 'SAVINGS_INTEREST');
    expect(savings.cells).toMatchObject({ AIS: '4000.00', ENTERED: '4000.50' });
    expect(savings.differences[2]).toEqual({ source: 'AIS', versusEntered: '-0.50' });
  });

  it('is stored on the reconciliation run summary', () => {
    const result = reconcileImports(base({ imports: [tds('AIS', '5.00')] }));
    const matrix = result.summary['matrix'] as ReturnType<typeof buildReconciliationMatrix>;
    expect(matrix.rows.find((r) => r.category === 'TDS')?.cells.AIS).toBe('5.00');
  });
});

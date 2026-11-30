import { describe, expect, it } from 'vitest';
import { ITD_CORPUS } from './corpus';
import {
  RESULT_COLUMNS,
  compareCell,
  diffAgainstUtility,
  engineRowsCsv,
  entryLines,
  entrySheetMarkdown,
  parseCsv,
  resultsTemplateCsv,
  runEngine,
} from './run';

describe('ITD corpus', () => {
  it('holds 100 unique cases, none with a PAN or a name', () => {
    expect(ITD_CORPUS).toHaveLength(100);
    expect(new Set(ITD_CORPUS.map((item) => item.id)).size).toBe(100);
    expect(JSON.stringify(ITD_CORPUS)).not.toMatch(/[A-Z]{5}\d{4}[A-Z]/);
  });

  it('runs every case through the engine without throwing and yields both regimes', () => {
    for (const item of ITD_CORPUS) {
      const row = runEngine(item);
      expect(row.oldTax, item.id).not.toBe('');
      expect(row.newTax, item.id).not.toBe('');
    }
  });

  it('writes an entry block for every case and an empty results template', () => {
    expect(entrySheetMarkdown().match(/^## ITD-/gm)).toHaveLength(100);
    const template = parseCsv(resultsTemplateCsv());
    expect(template).toHaveLength(100);
    expect(template.every((row) => RESULT_COLUMNS.every((column) => row[column] === ''))).toBe(
      true,
    );
    expect(entryLines(ITD_CORPUS[0]!.input).join(' ')).toContain('Salary');
  });

  it('round-trips quoted CSV titles', () => {
    expect(parseCsv('case_id,title\nA,"Salary 1,00,000 ""x"""\n')).toEqual([
      { case_id: 'A', title: 'Salary 1,00,000 "x"' },
    ]);
  });
});

describe('diff against recorded utility figures', () => {
  it('reports nothing recorded as incomplete, not as a match', () => {
    const { summary } = diffAgainstUtility([]);
    expect(summary).toMatchObject({ MATCH: 0, DIFFERENT: 0, INCOMPLETE: 100 });
  });

  it('matches when the utility figure equals the engine, whole rupee for whole rupee', () => {
    const [first] = ITD_CORPUS;
    const engine = runEngine(first!);
    const recorded = [
      {
        case_id: first!.id,
        new_total_income: String(Math.round(Number(engine.newTotalIncome))),
        new_tax_before_interest: String(Math.round(Number(engine.newTax))),
      },
    ];
    const report = diffAgainstUtility(recorded).reports[0]!;
    expect(report.verdict).toBe('MATCH');
  });

  it('classes a ten-rupee gap on a rounded figure as rounding and anything else as different', () => {
    expect(compareCell('new_tax_before_interest', '12345.00', '12350').verdict).toBe('ROUNDING');
    expect(compareCell('new_tax_before_interest', '12345.00', '12345').verdict).toBe('MATCH');
    expect(compareCell('new_tax_before_interest', '12345.00', '12000').verdict).toBe('DIFFERENT');
    expect(compareCell('new_tax_before_interest', '12345.00', '').verdict).toBe('NOT_RECORDED');
    expect(compareCell('new_tax_before_interest', '', '100').verdict).toBe('ENGINE_NO_FIGURE');
  });

  it('writes the engine figures for every case', () => {
    expect(engineRowsCsv(ITD_CORPUS.map(runEngine)).split('\n')).toHaveLength(102);
  });
});

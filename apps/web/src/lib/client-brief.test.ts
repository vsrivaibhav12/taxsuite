import { describe, expect, it } from 'vitest';
import type { TaxComputationOutput } from '@taxsuite/domain';
import { briefAsText, buildClientBrief, nextAdvanceTaxDates } from './client-brief';

function output(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
  return {
    incomeByHead: { SALARY: '1500000.00', OTHER_SOURCES: '0.00', HOUSE_PROPERTY: '120000.00' },
    grossTotalIncome: '1620000.00',
    totalIncome: '1545000.00',
    regimeComparison: [
      {
        regimeCode: 'NEW',
        applied: true,
        totalIncome: '1545000.00',
        taxBeforeInterest: '150000.00',
      },
      {
        regimeCode: 'OLD',
        applied: false,
        totalIncome: '1470000.00',
        taxBeforeInterest: '180000.00',
      },
    ],
    interest: { status: 'COMPUTED', total: '2000.00', components: [] },
    taxCreditsAllowed: '100000.00',
    netPayableOrRefund: '52000.00',
    ...overrides,
  } as unknown as TaxComputationOutput;
}

const base = {
  clientName: 'Synthetic Client',
  periodCode: 'FY2025-26',
  assessmentYear: 'AY 2026-27',
};

describe('client brief', () => {
  it('restates the figures and leaves out an empty head', () => {
    const brief = buildClientBrief({ ...base, output: output(), final: true });
    const labels = brief.lines.map((line) => line.label);
    expect(labels).toContain('Salary');
    expect(labels).toContain('House property');
    expect(labels).not.toContain('Other sources (interest, dividends)');
    expect(brief.lines.find((line) => line.label === 'Balance to pay')).toBeDefined();
  });

  it('states the other regime as a difference, not advice', () => {
    const brief = buildClientBrief({ ...base, output: output(), final: true });
    expect(brief.notes.join(' ')).toMatch(/old regime would give .* more tax/);
    expect(brief.notes.join(' ')).toMatch(/not advice/);
  });

  it('shows a refund as a refund', () => {
    const brief = buildClientBrief({
      ...base,
      output: output({ netPayableOrRefund: '-8000.00' }),
      final: true,
    });
    expect(brief.lines.find((line) => line.label === 'Refund due to you')).toBeDefined();
    expect(brief.nextSteps.join(' ')).not.toMatch(/balance is paid by challan/);
  });

  it('says so when the balance is not final or the run is a draft', () => {
    const brief = buildClientBrief({
      ...base,
      output: output({ netPayableOrRefund: undefined }),
      final: false,
    });
    expect(brief.lines.find((line) => /pay|Refund/.test(line.label))).toBeUndefined();
    expect(brief.notes.join(' ')).toMatch(/not shown yet/);
    expect(brief.notes.join(' ')).toMatch(/draft summary/);
  });

  it('lists next year advance-tax dates and renders as text', () => {
    expect(nextAdvanceTaxDates('FY2025-26').map((entry) => entry.date)).toEqual([
      '15 June 2026',
      '15 September 2026',
      '15 December 2026',
      '15 March 2027',
    ]);
    const text = briefAsText(buildClientBrief({ ...base, output: output(), final: true }));
    expect(text).toContain('Return summary for Synthetic Client, AY 2026-27');
    expect(text).toContain('Next steps:');
  });
});

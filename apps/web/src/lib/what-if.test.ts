import { describe, expect, it } from 'vitest';
import type { CanvasData } from './canvas-data';
import { buildLiveInput } from './live-compute';
import { EMPTY_LEVERS, applyLevers, compareWhatIf, hasLevers } from './what-if';

const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function caseData(): CanvasData {
  return {
    taxCase: {
      id: ID(1),
      firmId: ID(2),
      clientId: ID(3),
      periodCode: 'FY2025-26',
      framework: 'ACT_1961',
      purpose: 'ORIGINAL',
      status: 'DRAFT',
      version: 1,
    },
    facts: [],
    income: [
      {
        id: ID(10),
        headCode: 'SALARY',
        sourceName: 'Employer',
        grossAmount: '1500000.00',
        exemptAmount: '0.00',
        details: { employerName: 'Employer', professionalTax: '0.00' },
      },
    ],
    capitalTransactions: [],
    deductions: [],
    credits: [],
    losses: [],
    elections: [],
    runs: [],
  } as unknown as CanvasData;
}

const input = () => {
  const built = buildLiveInput(caseData());
  if (typeof built === 'string') throw new Error(built);
  return built;
};

describe('what-if sandbox', () => {
  it('changes a copy and never the original case', () => {
    const original = input();
    const copy = applyLevers(original, {
      ...EMPTY_LEVERS,
      extraSalary: '100000',
      deductions: [{ code: 'SEC_80C', amount: '150000' }],
    });
    expect(copy.incomeItems[0]?.grossAmount).toBe('1600000.00');
    expect(copy.deductions).toHaveLength(1);
    expect(original.incomeItems[0]?.grossAmount).toBe('1500000.00');
    expect(original.deductions).toHaveLength(0);
  });

  it('shows an old-regime saving from 80C and no new-regime change', () => {
    const result = compareWhatIf(input(), {
      ...EMPTY_LEVERS,
      deductions: [{ code: 'SEC_80C', amount: '150000' }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const old = result.rows.find((row) => row.regimeCode === 'OLD')!;
    const next = result.rows.find((row) => row.regimeCode === 'NEW')!;
    expect(old.change.startsWith('-')).toBe(true);
    expect(next.change).toBe('0.00');
  });

  it('adds salary and clamps a cut at zero', () => {
    const more = compareWhatIf(input(), { ...EMPTY_LEVERS, extraSalary: '100000' });
    expect(more.ok && more.rows.every((row) => !row.change.startsWith('-'))).toBe(true);
    const cut = applyLevers(input(), { ...EMPTY_LEVERS, extraSalary: '-99999999' });
    expect(cut.incomeItems[0]?.grossAmount).toBe('0.00');
  });

  it('reports whether any lever is set', () => {
    expect(hasLevers(EMPTY_LEVERS)).toBe(false);
    expect(hasLevers({ ...EMPTY_LEVERS, extraInterest: '5000' })).toBe(true);
  });
});

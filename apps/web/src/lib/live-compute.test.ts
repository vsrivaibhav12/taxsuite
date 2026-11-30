import { describe, expect, it } from 'vitest';
import type { CanvasData } from './canvas-data';
import { buildLiveInput, liveEstimate, signedDifference } from './live-compute';

const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function caseData(overrides: Partial<Record<string, unknown>> = {}): CanvasData {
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
        grossAmount: '2000000.00',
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
    ...overrides,
  } as unknown as CanvasData;
}

describe('liveEstimate', () => {
  it('runs the engine in the browser on the loaded case', () => {
    const live = liveEstimate(caseData());
    expect(live.ok ? 'ok' : live.reason).toBe('ok');
    if (!live.ok) return;
    // Salary 20,00,000 under the new regime: standard deduction 75,000, so total income 19,25,000.
    expect(live.output.totalIncome).toBe('1925000.00');
    expect(live.output.computationMode).toBe('PREVIEW');
    expect(live.output.regimeComparison?.length).toBeGreaterThanOrEqual(2);
  });

  it('moves with an edit and never needs a snapshot', () => {
    const before = liveEstimate(caseData());
    const edited = caseData();
    (edited.income[0] as { grossAmount: string }).grossAmount = '2100000.00';
    const after = liveEstimate(edited);
    expect(before.ok && after.ok).toBe(true);
    if (!before.ok || !after.ok) return;
    const tax = (entry: typeof before) =>
      entry.output.regimeComparison?.find((regime) => regime.applied)?.taxBeforeInterest ?? '0';
    expect(Number(tax(after))).toBeGreaterThan(Number(tax(before)));
  });

  it('says why it cannot estimate instead of showing a number', () => {
    const other = caseData({
      taxCase: { ...caseData().taxCase, periodCode: 'TY2026-27', framework: 'ACT_2025' },
    });
    expect(buildLiveInput(other)).toMatch(/1961/);
    expect(liveEstimate(other)).toMatchObject({ ok: false });
    const books = caseData({
      income: [
        {
          id: ID(11),
          headCode: 'BUSINESS_PROFESSION',
          grossAmount: '0.00',
          exemptAmount: '0.00',
          details: { scheme: 'BOOKS' },
        },
      ],
    });
    expect(liveEstimate(books)).toMatchObject({ ok: false });
  });
});

describe('signedDifference', () => {
  it('is exact in paise', () => {
    expect(signedDifference('100.10', '100.00')).toBe('0.10');
    expect(signedDifference('100.00', '100.10')).toBe('-0.10');
    expect(signedDifference('0.00', '1234.56')).toBe('-1234.56');
    expect(signedDifference('5.00', '5.00')).toBe('0.00');
  });
});

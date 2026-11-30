import type { components } from '@taxsuite/api-client';
import { describe, expect, it } from 'vitest';
import { assessmentYearOf, buildChallanKit } from './challan-kit';

type Run = components['schemas']['CalculationRun'];

function output(overrides: Record<string, unknown> = {}, run: Record<string, unknown> = {}): Run {
  return {
    computationMode: 'FINAL',
    resultStatus: 'STATUTORY',
    output: {
      computationMode: 'FINAL',
      surcharge: '1000.00',
      cess: '400.00',
      interest: { status: 'COMPUTED', total: '500.00', components: [] },
      grossTaxLiability: '11900.00',
      netPayableOrRefund: '11900.00',
      ...overrides,
    },
    ...run,
  } as unknown as Run;
}

const OPTIONS = { periodCode: 'FY2025-26', paymentType: 'SELF_ASSESSMENT' as const, stale: false };
const field = (kit: ReturnType<typeof buildChallanKit>, key: string) =>
  kit.ok ? kit.fields.find((entry) => entry.key === key)?.value : undefined;

describe('challan kit', () => {
  it('splits a payable that covers everything and totals to the amount', () => {
    const kit = buildChallanKit(output(), OPTIONS);
    expect(kit.ok).toBe(true);
    expect(field(kit, 'interest')).toBe('500.00');
    // tax = 11,400: surcharge 1,000 and cess 400 are paid in full, income tax is the rest.
    expect(field(kit, 'surcharge')).toBe('1000.00');
    expect(field(kit, 'cess')).toBe('400.00');
    expect(field(kit, 'incomeTax')).toBe('10000.00');
    expect(field(kit, 'total')).toBe('11900.00');
  });

  it('applies a smaller payment to interest first, then shares tax proportionally', () => {
    const kit = buildChallanKit(output({ netPayableOrRefund: '5500.00' }), OPTIONS);
    expect(field(kit, 'interest')).toBe('500.00');
    const parts = ['incomeTax', 'surcharge', 'cess', 'interest'].map((key) =>
      Number(field(kit, key)),
    );
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(5500);
  });

  it('pays only interest when the payable is below the interest', () => {
    const kit = buildChallanKit(output({ netPayableOrRefund: '200.00' }), OPTIONS);
    expect(field(kit, 'interest')).toBe('200.00');
    expect(field(kit, 'incomeTax')).toBe('0.00');
  });

  it('refuses when interest is unresolved instead of showing zero', () => {
    const kit = buildChallanKit(
      output({
        netPayableOrRefund: undefined,
        grossTaxLiability: undefined,
        interest: { status: 'MISSING_FACTS', components: [] },
      }),
      OPTIONS,
    );
    expect(kit).toMatchObject({ ok: false });
    expect(kit.ok ? '' : kit.reason).toContain('MISSING_FACTS');
  });

  it('refuses previews, refunds and nil balances', () => {
    expect(buildChallanKit(output({}, { computationMode: 'PREVIEW' }), OPTIONS).ok).toBe(false);
    expect(buildChallanKit(output({ netPayableOrRefund: '-50.00' }), OPTIONS).ok).toBe(false);
    expect(buildChallanKit(output({ netPayableOrRefund: '0.00' }), OPTIONS).ok).toBe(false);
    expect(buildChallanKit(null, OPTIONS).ok).toBe(false);
  });

  it('names the advance-tax type of payment', () => {
    const kit = buildChallanKit(output(), { ...OPTIONS, paymentType: 'ADVANCE_TAX' });
    expect(field(kit, 'minorHead')).toContain('100');
  });

  it('derives the assessment year from a financial-year period code', () => {
    expect(assessmentYearOf('FY2025-26')).toBe('2026-27');
    expect(assessmentYearOf('FY2099-00')).toBe('2100-01');
    expect(assessmentYearOf('AY2026-27')).toBe('2026-27');
    expect(assessmentYearOf('TY2026-27')).toBeNull();
    expect(field(buildChallanKit(output(), OPTIONS), 'assessmentYear')).toBe('2026-27');
    expect(buildChallanKit(output(), { ...OPTIONS, periodCode: 'TY2026-27' }).ok).toBe(false);
  });

  it('refuses a stale run and a run that is not a statutory result', () => {
    expect(buildChallanKit(output(), { ...OPTIONS, stale: true }).ok).toBe(false);
    expect(buildChallanKit(output({}, { resultStatus: 'NOT_A_TAX_RESULT' }), OPTIONS).ok).toBe(
      false,
    );
  });

  it('applies the s.234F fee first, then interest, then tax, and shows the fee apart', () => {
    // interest.total 1,500.00 includes a 1,000.00 fee, so interest proper is 500.00.
    const late = output({
      interest: {
        status: 'COMPUTED',
        total: '1500.00',
        components: [
          { code: 'S234A', status: 'COMPUTED', months: 2, amount: '500.00' },
          { code: 'S234F', status: 'COMPUTED', months: 0, amount: '1000.00' },
        ],
      },
      grossTaxLiability: '12900.00',
      netPayableOrRefund: '12900.00',
    });
    const kit = buildChallanKit(late, OPTIONS);
    expect(field(kit, 'fee234F')).toBe('1000.00');
    expect(field(kit, 'interest')).toBe('500.00');
    expect(field(kit, 'total')).toBe('12900.00');
    // A small payment goes to the fee before anything else.
    const small = buildChallanKit(
      output({ ...late.output, netPayableOrRefund: '800.00' }),
      OPTIONS,
    );
    expect(field(small, 'fee234F')).toBe('800.00');
    expect(field(small, 'interest')).toBe('0.00');
    expect(field(small, 'incomeTax')).toBe('0.00');
  });

  it('carries the owner-unverified note', () => {
    const kit = buildChallanKit(output(), OPTIONS);
    expect(kit.ok && kit.notes.join(' ')).toContain('Owner-unverified');
  });
});

import { describe, expect, it } from 'vitest';
import { computeFirmInterest, type FirmInterestInput } from './firm-interest';

/**
 * Hand-worked checks of firm interest (assumption A-131, owner-unverified). Tax before interest is
 * Rs 1,00,000 on a total income of Rs 4,00,000 (round figures; the rates are the release's, not new).
 */
const base: FirmInterestInput = {
  periodCode: 'FY2025-26',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
  dueDate: '2026-07-31',
  filingDate: '2026-07-28',
  taxBeforeInterest: '100000.00',
  totalIncome: '400000.00',
  payments: [],
};

describe('firm interest', () => {
  it('charges 234B and 234C when nothing is paid in advance and the return is on time', () => {
    const result = computeFirmInterest(base);
    expect(result.status).toBe('COMPUTED');
    expect(result.s234A).toBe('0.00');
    expect(result.fee234F).toBe('0.00');
    // 234B: 1,00,000 x 1% x 4 months (April to July).
    expect(result.s234B).toBe('4000.00');
    expect(Number(result.s234C)).toBeGreaterThan(0);
    expect(Number(result.total)).toBeCloseTo(Number(result.s234B) + Number(result.s234C), 2);
  });

  it('charges 234A and the 234F fee when the return is late', () => {
    const result = computeFirmInterest({ ...base, filingDate: '2026-09-10' });
    // 234A: 1,00,000 x 1% x 2 months (a part month counts as a whole one).
    expect(result.s234A).toBe('2000.00');
    // Total income is below Rs 5 lakh, so the fee is capped at Rs 1,000.
    expect(result.fee234F).toBe('1000.00');
  });

  it('charges no 234B or 234C when advance tax paid on time covers the tax', () => {
    const result = computeFirmInterest({
      ...base,
      payments: [
        { type: 'ADVANCE_TAX', amount: '15000.00', date: '2025-06-14' },
        { type: 'ADVANCE_TAX', amount: '30000.00', date: '2025-09-14' },
        { type: 'ADVANCE_TAX', amount: '30000.00', date: '2025-12-14' },
        { type: 'ADVANCE_TAX', amount: '25000.00', date: '2026-03-14' },
      ],
    });
    expect(result.status).toBe('COMPUTED');
    expect(result.s234B).toBe('0.00');
    expect(result.s234C).toBe('0.00');
    expect(result.total).toBe('0.00');
  });

  it('stops at the first self-assessment payment (234B(2))', () => {
    const result = computeFirmInterest({
      ...base,
      payments: [{ type: 'SELF_ASSESSMENT_TAX', amount: '100000.00', date: '2026-06-15' }],
    });
    // 1,00,000 x 1% for the three months to 15 June, then nothing is left to charge.
    expect(result.s234B).toBe('3000.00');
  });

  it('says it cannot compute interest when a payment has no date', () => {
    const result = computeFirmInterest({
      ...base,
      payments: [{ type: 'ADVANCE_TAX', amount: '50000.00' }],
    });
    expect(result.status).toBe('NOT_COMPUTED');
    expect(result.total).toBe('');
    expect(result.notes.join(' ')).toMatch(/payment date/i);
  });
});

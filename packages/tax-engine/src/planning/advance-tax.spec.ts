import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { projectAdvanceTax } from './advance-tax';

const bundle = createAy202627Bundle();

describe('advance-tax projection (AY 2026-27)', () => {
  it('lays out 15/45/75/100% instalments on the net tax after TDS', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '300000.00',
      expectedTdsTcs: '100000.00',
      paid: [],
    });
    expect(result.status).toBe('SCHEDULE');
    expect(result.netTaxPayable).toBe('200000.00');
    expect(result.instalments.map((row) => row.cumulativeRequired)).toEqual([
      '30000.00',
      '90000.00',
      '150000.00',
      '200000.00',
    ]);
    expect(result.instalments.map((row) => row.amountDueThisInstalment)).toEqual([
      '30000.00',
      '60000.00',
      '60000.00',
      '50000.00',
    ]);
    expect(result.instalments.map((row) => row.dueDate)).toEqual([
      '2025-06-15',
      '2025-09-15',
      '2025-12-15',
      '2026-03-15',
    ]);
  });

  it('estimates s.234C interest on unpaid instalments at 1% a month', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '200000.00',
      expectedTdsTcs: '0.00',
      paid: [],
    });
    // 900 + 2,700 + 4,500 + 2,000 (shortfalls 30,000 / 90,000 / 150,000 x 3 months, 200,000 x 1 month).
    expect(result.estimatedInterest234C).toBe('10100.00');
  });

  it('charges nothing for an instalment when the 12% / 36% tolerance is met', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '200000.00',
      expectedTdsTcs: '0.00',
      paid: [
        { paidOn: '2025-06-10', amount: '24000.00' },
        { paidOn: '2025-09-10', amount: '48000.00' },
        { paidOn: '2025-12-10', amount: '78000.00' },
        { paidOn: '2026-03-10', amount: '50000.00' },
      ],
    });
    const [first, second, third, fourth] = result.instalments;
    expect(first?.withinTolerance).toBe(true);
    expect(first?.estimatedInterest).toBe('0.00');
    expect(second?.withinTolerance).toBe(true);
    expect(third?.shortfall).toBe('0.00');
    expect(fourth?.shortfall).toBe('0.00');
    expect(result.estimatedInterest234C).toBe('0.00');
    expect(result.totalShortfallAtYearEnd).toBe('0.00');
  });

  it('is not required below Rs 10,000 after TDS (s.208)', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '15000.00',
      expectedTdsTcs: '9000.00',
      paid: [],
    });
    expect(result.status).toBe('NOT_REQUIRED');
    expect(result.instalments).toEqual([]);
  });

  it('is not required for a senior citizen without business income (s.207)', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '500000.00',
      expectedTdsTcs: '0.00',
      paid: [],
      seniorCitizenWithoutBusinessIncome: true,
    });
    expect(result.status).toBe('NOT_REQUIRED');
  });

  it('uses one instalment for presumptive business income (s.211(1)(b))', () => {
    const result = projectAdvanceTax({
      bundle,
      projectedTaxLiability: '100000.00',
      expectedTdsTcs: '0.00',
      paid: [{ paidOn: '2026-03-10', amount: '100000.00' }],
      presumptiveBusiness: true,
    });
    expect(result.instalments).toHaveLength(1);
    expect(result.instalments[0]?.cumulativeRequired).toBe('100000.00');
    expect(result.estimatedInterest234C).toBe('0.00');
  });
});

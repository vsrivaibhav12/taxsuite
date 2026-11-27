import { describe, expect, it } from 'vitest';
import type { IncomeItem } from '@taxsuite/domain';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computePresumptiveIncome } from './presumptive';
import { syntheticInput, syntheticRequest, testContext, withFyPeriodCode } from './test-support';

/**
 * Hand-worked checks of ss.44AD, 44ADA and 44AE in release ACT1961.AY2026-27.R1.
 * Owner-unverified; see docs/ASSUMPTION_REGISTER.md A-028, A-029.
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function business(n: number, details: Record<string, unknown>): IncomeItem {
  return {
    id: ID(n),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: `Business ${n}`,
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { natureOfBusiness: '09028', ...details },
  } as IncomeItem;
}

function run(items: IncomeItem[]) {
  const context = testContext(createAy202627Bundle());
  const input = { ...withFyPeriodCode(syntheticInput()), incomeItems: items };
  const result = computePresumptiveIncome({
    input,
    reader: context.reader,
    trace: context.trace,
    issues: context.issues,
  });
  return { result, codes: context.issues.list().map((issue) => issue.code) };
}

const income = (items: IncomeItem[]) => run(items).result.income.toFixed(2);

describe('presumptive income s.44AD', () => {
  it('is 6% of digital turnover and 8% of other turnover', () => {
    // 10,00,000 x 6% + 5,00,000 x 8% = 60,000 + 40,000.
    expect(
      income([
        business(1, { scheme: 'S44AD', receiptsDigital: '1000000.00', receiptsOther: '500000.00' }),
      ]),
    ).toBe('100000.00');
  });

  it('blocks turnover over Rs 2 crore when cash receipts exceed 5%', () => {
    const { codes } = run([
      business(1, { scheme: 'S44AD', receiptsDigital: '20000000.00', receiptsOther: '5000000.00' }),
    ]);
    expect(codes).toContain('PRESUMPTIVE_LIMIT_EXCEEDED');
  });

  it('allows up to Rs 3 crore when cash receipts are at most 5%', () => {
    // 2,42,50,000 digital + 7,50,000 other (3%): 14,55,000 + 60,000.
    const items = [
      business(1, { scheme: 'S44AD', receiptsDigital: '24250000.00', receiptsOther: '750000.00' }),
    ];
    expect(run(items).codes).not.toContain('PRESUMPTIVE_LIMIT_EXCEEDED');
    expect(income(items)).toBe('1515000.00');
  });

  it('takes a higher declared income and blocks a lower one', () => {
    const base = { scheme: 'S44AD', receiptsDigital: '1000000.00', receiptsOther: '500000.00' };
    expect(income([business(1, { ...base, declaredIncome: '150000.00' })])).toBe('150000.00');
    expect(run([business(1, { ...base, declaredIncome: '90000.00' })]).codes).toContain(
      'PRESUMPTIVE_INCOME_BELOW_DEEMED',
    );
  });

  it('blocks a declared income that is not a decimal string', () => {
    const base = { scheme: 'S44AD', receiptsDigital: '1000000.00', receiptsOther: '500000.00' };
    expect(run([business(1, { ...base, declaredIncome: 150000 })]).codes).toContain(
      'INVALID_INPUT_AMOUNT',
    );
  });
});

describe('presumptive income s.44ADA', () => {
  it('is 50% of gross receipts', () => {
    expect(income([business(1, { scheme: 'S44ADA', receiptsDigital: '4000000.00' })])).toBe(
      '2000000.00',
    );
  });

  it('blocks receipts over Rs 50 lakh unless cash is at most 5%, then allows Rs 75 lakh', () => {
    const over = business(1, {
      scheme: 'S44ADA',
      receiptsDigital: '5400000.00',
      receiptsOther: '600000.00',
    });
    expect(run([over]).codes).toContain('PRESUMPTIVE_LIMIT_EXCEEDED');
    const ok = business(1, {
      scheme: 'S44ADA',
      receiptsDigital: '5880000.00',
      receiptsOther: '120000.00',
    });
    expect(run([ok]).codes).not.toContain('PRESUMPTIVE_LIMIT_EXCEEDED');
    expect(income([ok])).toBe('3000000.00');
  });
});

describe('presumptive income s.44AE', () => {
  it('charges Rs 1,000 per tonne per month for a heavy vehicle and Rs 7,500 per month otherwise', () => {
    // Heavy 16,000 kg x 12 months = 16 x 1,000 x 12 = 1,92,000.
    // Heavy 12,500 kg x 6 months = 13 tonnes (part tonne rounded up) x 1,000 x 6 = 78,000.
    // Other 7,500 x 12 = 90,000.
    const items = [
      business(1, {
        scheme: 'S44AE',
        vehicles: [
          { grossWeightKg: '16000', months: 12 },
          { grossWeightKg: '12500', months: 6 },
          { grossWeightKg: '9000', months: 12 },
        ],
      }),
    ];
    const { result } = run(items);
    expect(result.income.toFixed(2)).toBe('360000.00');
    expect(result.lines[0]?.vehicles.map((vehicle) => vehicle.kind)).toEqual([
      'HEAVY',
      'HEAVY',
      'OTHER',
    ]);
  });

  it('blocks more than ten goods carriages and a vehicle with no months', () => {
    const many = business(1, {
      scheme: 'S44AE',
      vehicles: Array.from({ length: 11 }, () => ({ grossWeightKg: '9000', months: 12 })),
    });
    expect(run([many]).codes).toContain('PRESUMPTIVE_LIMIT_EXCEEDED');
    const bad = business(2, { scheme: 'S44AE', vehicles: [{ grossWeightKg: '9000', months: 0 }] });
    expect(run([bad]).codes).toContain('INVALID_INPUT_AMOUNT');
  });
});

describe('presumptive input checks and the full computation', () => {
  it('blocks a business item with no scheme instead of guessing books of account', () => {
    expect(run([business(1, {})]).codes).toContain('BUSINESS_SCHEME_REQUIRED');
  });

  it('adds presumptive income to gross total income and reports the head', () => {
    const base = withFyPeriodCode(syntheticInput());
    const request = syntheticRequest({
      input: {
        ...base,
        incomeItems: [
          business(1, { scheme: 'S44AD', receiptsDigital: '2000000.00', receiptsOther: '0.00' }),
        ],
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    });
    const output = computeTaxCase(request);
    expect(output.incomeByHead['BUSINESS_PROFESSION']).toBe('120000.00');
    expect(output.grossTotalIncome).toBe('120000.00');
    expect(output.selectedRegimeDetail?.presumptive.income).toBe('120000.00');
  });
});

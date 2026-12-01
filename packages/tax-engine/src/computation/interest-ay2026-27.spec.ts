import { describe, expect, it } from 'vitest';
import type { TaxCredit } from '@taxsuite/domain';
import { computeTaxCase } from '../compute';
import { createAy202627Bundle } from '../ay2026-27-release';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Engineering-derived checks of ss.234A/234B/234C in release ACT1961.AY2026-27.R1.
 * Salary 20,00,000, new regime: taxable 19,25,000, slab tax 1,85,000, cess 7,400,
 * so tax before interest is 1,92,400. Every expected figure below is worked by
 * hand from that number; none is owner-verified (docs/VERIFICATION_REGISTER.md).
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function credit(
  n: number,
  creditType: TaxCredit['creditType'],
  amount: string,
  paymentDate?: string,
): TaxCredit {
  return {
    id: ID(n),
    creditType,
    amountClaimed: amount,
    ...(paymentDate ? { paymentDate } : {}),
    details: {},
  } as TaxCredit;
}

function run(options: {
  credits: TaxCredit[];
  filing?: string;
  extraFacts?: Array<{ factCode: string; value: string }>;
}) {
  const base = withFyPeriodCode(syntheticInput());
  const facts = base.facts
    .filter((fact) => fact.factCode !== 'ITR_FILING_DATE')
    .concat(
      [
        { factCode: 'ITR_FILING_DATE', value: options.filing ?? '2026-07-31' },
        ...(options.extraFacts ?? []),
      ].map((entry, index) => ({
        id: ID(900 + index),
        caseId: base.case.id,
        factCode: entry.factCode,
        value: entry.value,
        status: 'CONFIRMED' as const,
        provenance: {},
        version: 1,
      })),
    );
  const output = computeTaxCase(
    syntheticRequest({
      input: {
        ...base,
        facts,
        incomeItems: [
          {
            id: ID(1),
            headCode: 'SALARY',
            sourceName: 'Employer A',
            grossAmount: '2000000.00',
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: { employerName: 'Employer A', professionalTax: '0.00' },
          },
        ],
        deductions: [],
        credits: options.credits,
      },
      rules: createAy202627Bundle(),
    }),
  );
  const amounts = Object.fromEntries(
    output.interest.components.map((component) => [component.code, component.amount]),
  );
  return { output, amounts };
}

describe('AY 2026-27 interest (ss.234A, 234B, 234C)', () => {
  it('tax before interest is Rs 1,92,400 and gross liability adds the interest', () => {
    const { output } = run({ credits: [credit(2, 'TDS', '100000.00')] });
    expect(output.totalIncome).toBe('1925000.00');
    expect(output.normalRateTax).toBe('185000.00');
    expect(output.cess).toBe('7400.00');
    // Gross liability includes interest: 1,92,400 + 3,696.00 (234B) + 4,662.00 (234C). Each
    // instalment shortfall is rounded down to a multiple of Rs 100 first (rule 119A(c)).
    expect(output.interest.total).toBe('8358.00');
    expect(output.grossTaxLiability).toBe('200758.00');
  });

  it('charges 234B for 4 months and 234C at 3/3/3/1 months when nothing is paid in advance', () => {
    const { output, amounts } = run({ credits: [credit(2, 'TDS', '100000.00')] });
    expect(output.interest.status).toBe('COMPUTED');
    expect(amounts['S234A']).toBe('0.00'); // filed on the due date
    expect(amounts['S234B']).toBe('3696.00'); // 92,400 x 1% x 4 (April to July)
    // Shortfalls 13,860, 41,580, 69,300 and 92,400 round down to 13,800, 41,500, 69,300 and
    // 92,400 (rule 119A(c)): 13,800 x 3% + 41,500 x 3% + 69,300 x 3% + 92,400 x 1%.
    expect(amounts['S234C']).toBe('4662.00');
  });

  it('applies the 12%/36% provisos and reduces the 234B base by advance tax paid', () => {
    const { amounts } = run({
      credits: [credit(2, 'TDS', '100000.00'), credit(3, 'ADVANCE_TAX', '20000.00', '2025-06-10')],
    });
    // 20,000 >= 12% of 92,400, so the June instalment carries no interest; September
    // is short of 36% (33,264): 21,580 rounds down to 21,500, so 21,500 x 3% + 49,300 x 3% +
    // 72,400 x 1%.
    expect(amounts['S234C']).toBe('2848.00');
    expect(amounts['S234B']).toBe('2896.00'); // 72,400 x 1% x 4
  });

  it('charges no 234B when advance tax paid by 31 March reaches 90% of assessed tax', () => {
    const { amounts } = run({
      credits: [credit(2, 'TDS', '100000.00'), credit(3, 'ADVANCE_TAX', '85000.00', '2025-12-10')],
    });
    expect(amounts['S234B']).toBe('0.00'); // 85,000 >= 90% of 92,400 (83,160)
  });

  it('charges 234A for part of a month when the return is filed late', () => {
    const { amounts } = run({
      credits: [credit(2, 'TDS', '100000.00')],
      filing: '2026-08-15',
    });
    expect(amounts['S234A']).toBe('924.00'); // 92,400 x 1% x 1 month
    expect(amounts['S234B']).toBe('4620.00'); // 92,400 x 1% x 5 (April to mid-August)
  });

  it('charges no advance-tax interest when tax after TDS is below Rs 10,000', () => {
    const { amounts } = run({ credits: [credit(2, 'TDS', '190000.00')] });
    expect(amounts['S234B']).toBe('0.00');
    expect(amounts['S234C']).toBe('0.00');
  });

  it('charges no advance-tax interest for a confirmed senior-citizen exemption', () => {
    const { amounts } = run({
      credits: [credit(2, 'TDS', '100000.00')],
      extraFacts: [{ factCode: 'ADVANCE_TAX_EXEMPT_SENIOR', value: 'true' }],
    });
    expect(amounts['S234B']).toBe('0.00');
    expect(amounts['S234C']).toBe('0.00');
  });
  it('stops 234B on the part covered by self-assessment tax from the month it is paid (s.234B(2))', () => {
    const { amounts } = run({
      credits: [
        credit(2, 'TDS', '100000.00'),
        credit(3, 'SELF_ASSESSMENT_TAX', '92400.00', '2026-06-15'),
      ],
    });
    // 92,400 x 1% for the three months to 15 June, then nothing is left to charge.
    expect(amounts['S234B']).toBe('2772.00');
  });
});

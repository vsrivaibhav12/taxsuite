import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from './test-support';

/**
 * Section 234F fee for a late return (A-020, owner-unverified). Rs 5,000 when the return is
 * furnished on or before 31 December of the assessment year, Rs 10,000 otherwise, and no more
 * than Rs 1,000 when total income does not exceed Rs 5 lakh. The expected amounts are worked from
 * the statute's text as published on the department's site, not taken from the engine.
 */
const ID = (n: number): string => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;

function fee(salaryGross: string, filing: string) {
  const base = withFyPeriodCode(syntheticInput());
  const facts = base.facts
    .filter((fact) => fact.factCode !== 'ITR_FILING_DATE')
    .concat([
      {
        id: ID(900),
        caseId: base.case.id,
        factCode: 'ITR_FILING_DATE',
        value: filing,
        status: 'CONFIRMED' as const,
        provenance: {},
        version: 1,
      },
    ]);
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
            grossAmount: salaryGross,
            exemptAmount: '0.00',
            currencyCode: 'INR',
            details: { employerName: 'Employer A', professionalTax: '0.00' },
          },
        ],
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    }),
  );
  return output.interest.components.find((component) => component.code === 'S234F');
}

describe('s.234F fee for a late return', () => {
  it('is nil when the return is filed on the due date', () => {
    expect(fee('2000000.00', '2026-07-31')?.amount).toBe('0.00');
  });

  it('is Rs 5,000 for a late return filed on or before 31 December', () => {
    expect(fee('2000000.00', '2026-08-01')?.amount).toBe('5000.00');
    expect(fee('2000000.00', '2026-12-31')?.amount).toBe('5000.00');
  });

  it('is Rs 10,000 for a return filed after 31 December', () => {
    expect(fee('2000000.00', '2027-01-01')?.amount).toBe('10000.00');
  });

  it('is capped at Rs 1,000 when total income does not exceed Rs 5 lakh', () => {
    // 5,00,000 less the Rs 75,000 standard deduction: total income Rs 4,25,000.
    expect(fee('500000.00', '2026-08-01')?.amount).toBe('1000.00');
    expect(fee('500000.00', '2027-01-01')?.amount).toBe('1000.00');
    // Rs 5,75,000 gross: total income exactly Rs 5,00,000 is still within the cap.
    expect(fee('575000.00', '2027-01-01')?.amount).toBe('1000.00');
    // One step above the cap threshold the full fee applies (rounded total income Rs 5,00,010).
    expect(fee('575010.00', '2027-01-01')?.amount).toBe('10000.00');
  });

  it('is part of the interest total, so the liability and payable include it', () => {
    const base = fee('2000000.00', '2026-08-01');
    expect(base?.status).toBe('COMPUTED');
    const input = withFyPeriodCode(syntheticInput());
    const withFee = computeTaxCase(
      syntheticRequest({
        input: {
          ...input,
          facts: input.facts.map((entry) =>
            entry.factCode === 'ITR_FILING_DATE' ? { ...entry, value: '2026-08-01' } : entry,
          ),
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
          credits: [],
        },
        rules: createAy202627Bundle(),
      }),
    );
    const sum = withFee.interest.components.reduce(
      (total, component) => total + Number(component.amount ?? '0'),
      0,
    );
    expect(Number(withFee.interest.total)).toBeCloseTo(sum, 2);
    expect(withFee.interest.components.map((component) => component.code)).toContain('S234F');
  });
});

import { describe, expect, it } from 'vitest';
import {
  formatPaise,
  provenanceRows,
  summariseInputs,
  type InputsPayload,
} from './preview-summary';

const payload: InputsPayload = {
  confirmedFacts: [{ factCode: 'SALARY_TAXABLE' }, { factCode: 'TDS_DEDUCTED' }],
  incomeItems: [
    { headCode: 'SALARY', grossAmount: '1200000.00', sourceDocumentId: 'doc-1' },
    { headCode: 'SALARY', grossAmount: '300000.10' },
    { headCode: 'OTHER_SOURCES', subheadCode: 'BANK_INTEREST', grossAmount: '12500.00' },
    {
      headCode: 'OTHER_SOURCES',
      subheadCode: 'DIVIDEND',
      grossAmount: '0.20',
      sourceDocumentId: 'd',
    },
  ],
  deductionClaims: [
    { provisionCode: 'SEC_80C', claimedAmount: '150000.00', evidenceStatus: 'SUPPORTED' },
    { provisionCode: 'SEC_80D', claimedAmount: '25000.00', evidenceStatus: 'NOT_REVIEWED' },
  ],
  taxCredits: [
    { creditType: 'TDS', amountClaimed: '100000.00' },
    { creditType: 'ADVANCE_TAX', amountClaimed: '0.10', sourceDocumentId: 'x' },
  ],
  taxElections: [{ electionCode: 'REGIME_PREFERENCE', selectedValue: 'OLD_REGIME' }],
};

describe('summariseInputs', () => {
  const sections = Object.fromEntries(summariseInputs(payload).map((s) => [s.id, s]));

  it('reports every section in a fixed order', () => {
    expect(summariseInputs(payload).map((section) => section.id)).toEqual([
      'salary',
      'otherSources',
      'deductions',
      'credits',
      'elections',
      'facts',
      'losses',
    ]);
  });

  it('sums recorded amounts exactly and counts entries', () => {
    expect(sections.salary).toMatchObject({ count: 2, recordedTotal: '1500000.10' });
    expect(sections.otherSources).toMatchObject({ count: 2, recordedTotal: '12500.20' });
    expect(sections.deductions).toMatchObject({ count: 2, recordedTotal: '175000.00' });
    expect(sections.credits).toMatchObject({ count: 2, recordedTotal: '100000.10' });
    expect(sections.facts?.count).toBe(2);
  });

  it('flags unsupported entries without judging them', () => {
    expect(sections.salary?.unconfirmed).toBe(1);
    expect(sections.otherSources?.unconfirmed).toBe(1);
    expect(sections.deductions?.unconfirmed).toBe(1);
    expect(sections.credits?.unconfirmed).toBe(1);
  });

  it('lists elections as recorded', () => {
    expect(sections.elections?.lines).toEqual([
      { label: 'REGIME_PREFERENCE', value: 'OLD_REGIME' },
    ]);
  });

  it('handles an empty payload and ignores malformed amounts instead of guessing', () => {
    const empty = summariseInputs({});
    expect(empty.every((section) => section.count === 0)).toBe(true);
    const odd = summariseInputs({ incomeItems: [{ headCode: 'SALARY', grossAmount: '1,000' }] });
    expect(odd.find((section) => section.id === 'salary')?.recordedTotal).toBe('0.00');
  });

  it('reports recorded loss balances from a snapshot and says when they are not loaded', () => {
    const loaded = summariseInputs({
      lossBalances: [{ id: 'l1', closingAmount: '5000.50' }],
    }).find((section) => section.id === 'losses');
    expect(loaded).toMatchObject({ count: 1, recordedTotal: '5000.50', link: null });
    expect(loaded?.lines[0]?.value).toBe('blocked');
    const notLoaded = summariseInputs({}).find((section) => section.id === 'losses');
    expect(notLoaded?.recordedTotal).toBeNull();
    expect(notLoaded?.lines[0]?.label).toContain('snapshot');
  });

  it('formats paise without floating point', () => {
    expect(formatPaise(5n)).toBe('0.05');
    expect(formatPaise(123456789012345678901n)).toBe('1234567890123456789.01');
  });
});

describe('provenanceRows', () => {
  it('marks entries with a source document as document-backed and the rest as manual', () => {
    const rows = provenanceRows({
      confirmedFacts: [
        { factCode: 'SALARY_TAXABLE', sourceDocumentId: 'doc-1', sourceReference: 'p1' },
      ],
      incomeItems: [{ headCode: 'SALARY', sourceName: 'Employer', grossAmount: '1.00' }],
      deductionClaims: [{ provisionCode: 'SEC_80C', sourceDocumentId: 'doc-2' }],
      taxCredits: [{ creditType: 'TDS' }],
    });
    expect(rows.map((r) => [r.section, r.origin])).toEqual([
      ['Confirmed fact', 'DOCUMENT'],
      ['Income', 'MANUAL'],
      ['Deduction', 'DOCUMENT'],
      ['Tax credit', 'MANUAL'],
    ]);
    expect(rows[0]).toMatchObject({ sourceDocumentId: 'doc-1', sourceReference: 'p1' });
    expect(rows[1]?.label).toBe('SALARY · Employer');
  });

  it('returns nothing for an empty payload', () => {
    expect(provenanceRows({})).toEqual([]);
  });
});

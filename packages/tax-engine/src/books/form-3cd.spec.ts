import { describe, expect, it } from 'vitest';
import type { IncomeItem } from '@taxsuite/domain';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { syntheticInput, syntheticRequest, withFyPeriodCode } from '../computation/test-support';
import { FORM_3CD_NOTICE, buildForm3cdDraft } from './form-3cd';

/**
 * Hand-worked Form 3CD draft figures. Numbering is ASSUMPTION_OWNER_UNVERIFIED; see form-3cd.ts.
 */
const ITEM = '00000000-0000-4000-8000-000000000001';

function business(details: Record<string, unknown>): IncomeItem {
  return {
    id: ITEM,
    headCode: 'BUSINESS_PROFESSION',
    sourceName: 'Trader',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { scheme: 'BOOKS', natureOfBusiness: '09028', ...details },
  } as IncomeItem;
}

function draftFor(details: Record<string, unknown>) {
  const input = withFyPeriodCode(syntheticInput());
  const output = computeTaxCase(
    syntheticRequest({
      input: {
        ...input,
        incomeItems: [business(details)],
        capitalTransactions: [],
        deductions: [],
        credits: [],
      },
      rules: createAy202627Bundle(),
    }),
  );
  const draft = buildForm3cdDraft({
    businessBooks: output.selectedRegimeDetail?.businessBooks,
    input,
    blockLabels: { PLANT_MACHINERY_GENERAL: 'Plant and machinery (general rate)' },
  });
  return { draft, output };
}

const clauseOf = (draft: ReturnType<typeof buildForm3cdDraft>, n: number) =>
  draft.clauses.find((c) => c.number === n)!;
const rowOf = (draft: ReturnType<typeof buildForm3cdDraft>, n: number, code: string) =>
  clauseOf(draft, n).rows.find((r) => r.code === code)!;

describe('Form 3CD draft from the books computation', () => {
  const { draft, output } = draftFor({
    netProfitPerBooks: '500000.00',
    bookDepreciation: '150000.00',
    additions: [
      { section: 'S36_1_VA', amount: '12000.00' },
      { section: 'S37', amount: '5000.00' },
      { section: 'S40A_IA', amount: '40000.00' },
      { section: 'S40A_3', amount: '25000.00' },
      { section: 'S40A_3', amount: '5000.00' },
      { section: 'S43B', amount: '18000.00' },
      { section: 'S40A_2B', amount: '7000.00' },
      { section: 'OTHER_DISALLOWED', amount: '900.00' },
    ],
    deductions: [
      { section: 'S43B_PAID', amount: '15000.00' },
      { section: 'OTHER_ALLOWED', amount: '300.00' },
    ],
    depreciationBlocks: [
      {
        code: 'PLANT_MACHINERY_GENERAL',
        openingWdv: '100000.00',
        additionsFull: '20000.00',
        additionsHalf: '40000.00',
        saleProceeds: '10000.00',
      },
    ],
  });

  it('is marked a draft, not an audit report, with the numbering unverified', () => {
    expect(draft.state).toBe('DRAFT');
    expect(draft.notice).toBe(FORM_3CD_NOTICE);
    expect(draft.notice).toMatch(/not a tax audit report/);
    expect(draft.numberingAssumption).toBe('ASSUMPTION_OWNER_UNVERIFIED');
  });

  it('clause 18: depreciation by block, tying to the computation', () => {
    // Full-rate base 1,00,000 + 20,000 - 10,000 = 1,10,000 x 15% = 16,500;
    // half-rate base 40,000 x 15% / 2 = 3,000; depreciation 19,500;
    // closing WDV 1,00,000 + 60,000 - 10,000 - 19,500 = 1,30,500.
    const block = rowOf(draft, 18, '18');
    expect(block.label).toBe('Plant and machinery (general rate)');
    expect(block.amount).toBe('19500.00');
    expect(block.columns?.['Rate of depreciation']).toBe('15.00%');
    expect(block.columns?.['WDV at the end of the year']).toBe('130500.00');
    expect(block.sources[0]).toMatchObject({
      kind: 'RULE_PARAMETER',
      ref: 'BP.DEPRECIATION.BLOCKS',
    });
    expect(rowOf(draft, 18, '18 total').amount).toBe('19500.00');
    expect(output.selectedRegimeDetail?.businessBooks?.lines[0]?.taxDepreciation).toBe('19500.00');
    expect(clauseOf(draft, 18).status).toBe('AVAILABLE');
  });

  it('clause 20(b): the s.36(1)(va) amount, with the missing columns said so', () => {
    const row = rowOf(draft, 20, '20(b)');
    expect(row.amount).toBe('12000.00');
    expect(row.sources[0]).toMatchObject({ kind: 'ADJUSTMENT', ref: 'S36_1_VA' });
    expect(row.note).toMatch(/due date/);
    expect(rowOf(draft, 20, '20(a)').status).toBe('NOT_AVAILABLE');
    expect(rowOf(draft, 20, '20(a)').amount).toBeUndefined();
  });

  it('clause 21: each disallowance, repeated entries summed, absent ones not zero-filled', () => {
    expect(rowOf(draft, 21, '21(a)').amount).toBe('5000.00');
    expect(rowOf(draft, 21, '21(b)(B)').amount).toBe('40000.00');
    // 25,000 + 5,000.
    expect(rowOf(draft, 21, '21(d)').amount).toBe('30000.00');
    expect(rowOf(draft, 21, '21(d)').sources).toHaveLength(2);
    const absent = rowOf(draft, 21, '21(c)');
    expect(absent.status).toBe('NOT_AVAILABLE');
    expect(absent.amount).toBeUndefined();
    expect(clauseOf(draft, 21).status).toBe('PARTIAL');
  });

  it('clause 23 and 26: related persons and s.43B', () => {
    expect(rowOf(draft, 23, '23').amount).toBe('7000.00');
    expect(rowOf(draft, 26, '26(B)').amount).toBe('18000.00');
    expect(rowOf(draft, 26, '26(A)').amount).toBe('15000.00');
    expect(clauseOf(draft, 26).status).toBe('AVAILABLE');
  });

  it('clauses 22 and 34 are not available, with a reason and no rows of figures', () => {
    for (const n of [22, 34]) {
      const c = clauseOf(draft, n);
      expect(c.status).toBe('NOT_AVAILABLE');
      expect(c.reason).toBeTruthy();
      expect(c.rows).toHaveLength(0);
    }
  });

  it('does not drop an adjustment: what no clause carries is listed as unplaced', () => {
    expect(draft.unplaced).toEqual([
      expect.objectContaining({
        section: 'OTHER_DISALLOWED',
        direction: 'ADDITION',
        amount: '900.00',
      }),
      expect.objectContaining({
        section: 'OTHER_ALLOWED',
        direction: 'DEDUCTION',
        amount: '300.00',
      }),
    ]);
  });

  it('reconciles with the income computation: every addition is placed or unplaced', () => {
    const line = output.selectedRegimeDetail!.businessBooks!.lines[0]!;
    const placed = (['S36_1_VA', 'S37', 'S40A_IA', 'S40A_3', 'S43B', 'S40A_2B'] as const).reduce(
      (total, code) =>
        total +
        line.additions
          .filter((entry) => entry.section === code)
          .reduce((t, entry) => t + Number(entry.amount) * 100, 0),
      0,
    );
    // 12,000 + 5,000 + 40,000 + 30,000 + 18,000 + 7,000 = 1,12,000.00 in paise.
    expect(placed).toBe(11_200_000);
    expect(placed + 90_000).toBe(
      line.additions.reduce((t, entry) => t + Number(entry.amount) * 100, 0),
    );
  });
});

describe('Form 3CD draft edge cases', () => {
  it('with nothing entered beyond the profit, every clause is not available, never nil', () => {
    const { draft } = draftFor({ netProfitPerBooks: '100000.00' });
    expect(draft.state).toBe('DRAFT');
    for (const c of draft.clauses) {
      expect(c.status).toBe('NOT_AVAILABLE');
      expect(c.rows.every((row) => row.amount === undefined || row.status === 'REFERENCE')).toBe(
        true,
      );
    }
    expect(draft.unplaced).toEqual([]);
  });

  it('a case without regular-books business income yields no clauses', () => {
    const draft = buildForm3cdDraft({ businessBooks: undefined });
    expect(draft.state).toBe('NO_BOOKS_BUSINESS');
    expect(draft.clauses).toEqual([]);
    expect(draft.notice).toBe(FORM_3CD_NOTICE);
  });

  it('shows ledgers of the confirmed trial balance as reference, signed against the line side', () => {
    const input = withFyPeriodCode(syntheticInput());
    const withBooks = {
      ...input,
      books: {
        importId: 'imp',
        snapshotSha256: 'a'.repeat(64),
        companyName: 'Acme Traders',
        periodStart: '2025-04-01',
        periodEnd: '2026-03-31',
        ledgers: [
          {
            ledgerName: 'Diwali Bonus',
            tallyGroup: 'Indirect Expenses',
            primaryGroup: 'Indirect Expenses',
            closingAmount: '60000.00',
            closingSide: 'DR' as const,
            line: 'PL_EXP_BONUS',
          },
          {
            ledgerName: 'Bonus refund',
            tallyGroup: 'Indirect Expenses',
            primaryGroup: 'Indirect Expenses',
            closingAmount: '5000.00',
            closingSide: 'CR' as const,
            line: 'PL_EXP_BONUS',
          },
        ],
      },
    };
    const { output } = draftFor({ netProfitPerBooks: '1.00' });
    const draft = buildForm3cdDraft({
      businessBooks: output.selectedRegimeDetail?.businessBooks,
      input: withBooks,
    });
    const refs = clauseOf(draft, 20).rows.filter((row) => row.status === 'REFERENCE');
    expect(refs.map((row) => row.amount)).toEqual(['60000.00', '-5000.00']);
    expect(refs[0]?.sources[0]).toMatchObject({ kind: 'LEDGER', ref: 'Diwali Bonus' });
    expect(draft.books?.companyName).toBe('Acme Traders');
    // Reference rows are not reported figures: clause 20(a) stays not available.
    expect(rowOf(draft, 20, '20(a)').status).toBe('NOT_AVAILABLE');
  });
});

import { describe, expect, it } from 'vitest';
import {
  reconcileImports,
  type EnteredCredit,
  type ImportReconciliationInput,
  type ImportedFact,
} from './import-reconciliation';

let counter = 0;
const id = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

function fact(
  documentType: string,
  factCode: string,
  value: unknown,
  documentId = '00000000-0000-4000-8000-0000000000d1',
): ImportedFact {
  return { id: id(), documentId, documentType, factCode, value, reviewState: 'PENDING' };
}

const aisTds = (tan: string, amount: string, over: Record<string, unknown> = {}, doc?: string) =>
  fact(
    'AIS',
    `AIS.TDS_ENTRY.${tan.slice(0, 4).toLowerCase()}${amount.length}aaaaa`,
    {
      source: 'AIS',
      recordType: 'TDS',
      partyName: 'Synthetic Employer Pvt Ltd',
      partyTan: tan,
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: amount,
      transactionDate: '2026-03-31',
      ...over,
    },
    doc,
  );
const f26Tds = (tan: string, amount: string, over: Record<string, unknown> = {}, doc?: string) =>
  fact(
    'FORM_26AS',
    'FORM26AS.TDS_ENTRY.bbbbbbbbbb',
    {
      source: 'FORM_26AS',
      recordType: 'TDS',
      partyName: 'Synthetic Employer Pvt Ltd',
      partyTan: tan,
      section: '192',
      amountPaid: '1500000.00',
      taxDeducted: amount,
      taxDeposited: amount,
      transactionDate: '2026-03-31',
      ...over,
    },
    doc ?? '00000000-0000-4000-8000-0000000000d2',
  );

const credit = (amount: string, payer = 'Synthetic Employer Pvt Ltd'): EnteredCredit => ({
  id: id(),
  creditType: 'TDS',
  amount,
  payer,
});

function base(overrides: Partial<ImportReconciliationInput> = {}): ImportReconciliationInput {
  return {
    imports: [],
    salary: [],
    otherSources: [],
    credits: [],
    form16: { salaryTaxable: null, tdsDeducted: null },
    profile: {
      clientName: 'Synthetic Taxpayer',
      clientKind: 'INDIVIDUAL',
      residentialStatus: 'RESIDENT',
      citizenship: 'Indian',
      identityCategory: 'INDIVIDUAL',
      assessmentYear: 'AY 2026-27',
    },
    ...overrides,
  };
}

const statuses = (input: ImportReconciliationInput) =>
  reconcileImports(input).items.map((item) => [item.itemData.subject, item.matchStatus]);

describe('nothing imported', () => {
  it('produces no items and invents no missing record', () => {
    const result = reconcileImports(
      base({
        salary: [{ id: id(), sourceName: 'E', gross: '100.00', exempt: '0.00', taxable: null }],
      }),
    );
    expect(result.items).toEqual([]);
    expect(result.summary).toMatchObject({ itemCount: 0, importedFactCount: 0 });
  });
});

describe('salary: entered vs Form 16 vs AIS', () => {
  const salary = (gross: string) => [
    { id: id(), sourceName: 'Employer', gross, exempt: '0.00', taxable: null },
  ];
  const ais = (amount: string) =>
    fact('AIS', 'AIS.SALARY_ENTRY.cccccccccc', {
      source: 'AIS',
      recordType: 'SALARY',
      partyName: 'Employer',
      partyTan: 'SYNE12345A',
      reportedAmount: amount,
    });

  it('compares the three sources pairwise to the paisa', () => {
    const items = reconcileImports(
      base({
        salary: salary('1500000.00'),
        imports: [ais('1500000.00')],
        form16: { salaryTaxable: '1500000.00', tdsDeducted: null },
      }),
    ).items;
    expect(items.map((item) => item.itemData.subject)).toEqual([
      'Salary: entered vs Form 16',
      'Salary: entered vs AIS',
      'Salary: Form 16 vs AIS',
    ]);
    expect(items.every((item) => item.matchStatus === 'MATCHED')).toBe(true);
    expect(items[1]).toMatchObject({
      amountA: '1500000.00',
      amountB: '1500000.00',
      differenceAmount: '0.00',
    });
  });

  it('reports a one-paisa difference as a mismatch with the signed difference', () => {
    const [item] = reconcileImports(
      base({ salary: salary('1500000.01'), imports: [ais('1500000.00')] }),
    ).items;
    expect(item).toMatchObject({ matchStatus: 'MISMATCHED', differenceAmount: '0.01' });
  });

  it('flags salary reported by AIS but not entered, and links the facts and correction field', () => {
    const imported = ais('900000.00');
    const [item] = reconcileImports(base({ imports: [imported] })).items;
    expect(item).toMatchObject({ matchStatus: 'MISSING_A', amountA: null, amountB: '900000.00' });
    expect(item?.itemData.factIds).toEqual([imported.id]);
    expect(item?.itemData.correctable).toEqual({ factId: imported.id, field: 'reportedAmount' });
    expect(item?.itemData.enteredIds).toEqual([]);
  });

  it('makes no AIS item when no AIS data was imported', () => {
    expect(
      statuses(
        base({ salary: salary('1.00'), form16: { salaryTaxable: '1.00', tdsDeducted: null } }),
      ),
    ).toEqual([['Salary: entered vs Form 16', 'MATCHED']]);
  });
});

describe('savings and fixed-deposit interest vs AIS', () => {
  const entered = (subhead: string, category: string, gross: string) => ({
    id: id(),
    subheadCode: subhead,
    sourceCategory: category,
    gross,
  });
  const ais = (type: 'SAVINGS_INTEREST' | 'FD_INTEREST', amount: string) =>
    fact('AIS', `AIS.${type}_ENTRY.dddddddddd`, {
      source: 'AIS',
      recordType: type,
      partyName: 'Bank',
      reportedAmount: amount,
    });

  it('keeps the two categories separate', () => {
    const result = reconcileImports(
      base({
        otherSources: [
          entered('BANK_INTEREST', 'SAVINGS_ACCOUNT_INTEREST', '12500.00'),
          entered('FIXED_DEPOSIT_INTEREST', 'FIXED_DEPOSIT_INTEREST', '30000.00'),
        ],
        imports: [ais('SAVINGS_INTEREST', '12500.00'), ais('FD_INTEREST', '31000.00')],
      }),
    );
    expect(result.items.map((item) => [item.itemData.category, item.matchStatus])).toEqual([
      ['SAVINGS_INTEREST', 'MATCHED'],
      ['FD_INTEREST', 'MISMATCHED'],
    ]);
    expect(result.items[1]).toMatchObject({
      amountA: '30000.00',
      amountB: '31000.00',
      differenceAmount: '-1000.00',
    });
  });

  it('flags entered interest that AIS does not report, only when something was imported', () => {
    const rows = [entered('BANK_INTEREST', 'SAVINGS_ACCOUNT_INTEREST', '100.00')];
    expect(reconcileImports(base({ otherSources: rows })).items).toEqual([]);
    const [item] = reconcileImports(
      base({ otherSources: rows, imports: [ais('FD_INTEREST', '5.00')] }),
    ).items;
    expect(item?.itemData.category).toBe('SAVINGS_INTEREST');
    expect(item?.matchStatus).toBe('MISSING_B');
  });
});

describe('TDS across entered credits, Form 16, AIS and Form 26AS', () => {
  it('counts an AIS and Form 26AS record for the same credit once', () => {
    const result = reconcileImports(
      base({
        credits: [credit('100000.00')],
        imports: [aisTds('SYNE12345A', '100000.00'), f26Tds('SYNE12345A', '100000.00')],
        form16: { salaryTaxable: null, tdsDeducted: '100000.00' },
      }),
    );
    const tds = result.items.filter((item) => item.itemData.subject.startsWith('TDS 192'));
    expect(tds).toHaveLength(1);
    expect(tds[0]).toMatchObject({
      matchStatus: 'MATCHED',
      amountA: '100000.00',
      amountB: '100000.00',
    });
    expect(tds[0]?.itemData.factIds).toHaveLength(2);
    expect(result.summary['tds']).toMatchObject({
      entriesImported: 2,
      importedSumBeforeOverlap: '200000.00',
      importedSumCountedOnce: '100000.00',
      overlapRemoved: '100000.00',
    });
    const salaryTds = result.items.find((item) => item.itemData.subject.startsWith('Salary TDS'));
    expect(salaryTds).toMatchObject({ matchStatus: 'MATCHED', amountB: '100000.00' });
  });

  it('flags a credit reported by only one of two imported sources', () => {
    const [item] = reconcileImports(
      base({
        credits: [credit('3000.00')],
        imports: [
          aisTds('SYNB12345B', '3000.00', { section: '194A' }),
          f26Tds('SYNE12345A', '100000.00'),
        ],
      }),
    ).items.filter((entry) => entry.itemData.subject.includes('SYNB12345B'));
    expect(item?.matchStatus).toBe('NEEDS_REVIEW');
    expect(item?.explanation).toContain('only in AIS');
  });

  it('flags an imported credit that was never entered and an entered credit nothing reports', () => {
    const result = reconcileImports(
      base({
        credits: [credit('777.00', 'Someone Else')],
        imports: [aisTds('SYNE12345A', '100000.00')],
      }),
    );
    const byStatus = Object.fromEntries(result.items.map((item) => [item.matchStatus, item]));
    expect(byStatus['MISSING_A']).toMatchObject({ amountA: null, amountB: '100000.00' });
    expect(byStatus['MISSING_B']).toMatchObject({ amountA: '777.00', amountB: null });
    expect(byStatus['MISSING_B']?.itemData.enteredIds).toHaveLength(1);
  });

  it('prefers the credit whose payer name matches when amounts are equal', () => {
    const a = credit('500.00', 'Other Payer');
    const b = credit('500.00', 'Synthetic Employer Pvt Ltd');
    const result = reconcileImports(
      base({ credits: [a, b], imports: [aisTds('SYNE12345A', '500.00')] }),
    );
    const matched = result.items.find((item) => item.matchStatus === 'MATCHED');
    expect(matched?.itemData.enteredIds).toEqual([b.id]);
    expect(
      result.items.find((item) => item.matchStatus === 'MISSING_B')?.itemData.enteredIds,
    ).toEqual([a.id]);
  });

  it('flags identical entries within one source as a possible duplicate and counts the credit once', () => {
    const result = reconcileImports(
      base({
        credits: [credit('100000.00')],
        imports: [aisTds('SYNE12345A', '100000.00'), aisTds('SYNE12345A', '100000.00')],
      }),
    );
    const duplicate = result.items.find((item) => item.matchStatus === 'POSSIBLE_DUPLICATE');
    expect(duplicate).toBeDefined();
    expect(duplicate?.itemData['countedOnce']).toBe(true);
    expect(duplicate?.itemData.factIds).toHaveLength(2);
    expect(result.summary['tds']).toMatchObject({
      importedSumBeforeOverlap: '200000.00',
      importedSumCountedOnce: '100000.00',
    });
    expect(result.items.filter((item) => item.matchStatus === 'MATCHED')).toHaveLength(1);
  });

  it('keeps entries on different dates as different credits', () => {
    const result = reconcileImports(
      base({
        credits: [credit('1000.00'), credit('1000.00')],
        imports: [
          aisTds('SYNE12345A', '1000.00', { transactionDate: '2025-09-30' }),
          aisTds('SYNE12345A', '1000.00', { transactionDate: '2026-03-31' }),
        ],
      }),
    );
    expect(result.items.filter((item) => item.matchStatus === 'MATCHED')).toHaveLength(2);
    expect(result.items.some((item) => item.matchStatus === 'POSSIBLE_DUPLICATE')).toBe(false);
  });

  it('compares the entered TDS total with Form 16', () => {
    const [item] = reconcileImports(
      base({
        credits: [credit('40000.00'), credit('60000.00', 'B')],
        form16: { salaryTaxable: null, tdsDeducted: '99999.99' },
      }),
    ).items;
    expect(item).toMatchObject({
      matchStatus: 'MISMATCHED',
      amountA: '100000.00',
      amountB: '99999.99',
      differenceAmount: '0.01',
    });
  });

  it('marks the correction field only for a single-entry credit', () => {
    const single = reconcileImports(base({ imports: [aisTds('SYNE12345A', '10.00')] })).items[0];
    expect(single?.itemData.correctable).toMatchObject({ field: 'taxDeducted' });
    const both = reconcileImports(
      base({ imports: [aisTds('SYNE12345A', '10.00'), f26Tds('SYNE12345A', '10.00')] }),
    ).items[0];
    expect(both?.itemData.correctable).toBeNull();
  });
});

describe('TDS identity and period rules', () => {
  it('never pairs an entered credit with an imported one on amount alone', () => {
    const entered = credit('150000.00', 'Some Other Payer Ltd');
    const items = reconcileImports(
      base({ imports: [aisTds('SYNE12345A', '150000.00')], credits: [entered] }),
    ).items.filter((item) => String(item.itemData.subject).startsWith('TDS 192'));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ matchStatus: 'NEEDS_REVIEW' });
    expect(items[0]?.explanation).toContain('not established');
    expect(items[0]?.itemData['candidateEnteredIds']).toEqual([entered.id]);
    expect(items[0]?.itemData.enteredIds).toEqual([]);
  });

  it('does not pair a payerless entered credit with an imported one', () => {
    const entered = { ...credit('150000.00'), payer: null };
    const [item] = reconcileImports(
      base({ imports: [aisTds('SYNE12345A', '150000.00')], credits: [entered] }),
    ).items;
    expect(item?.matchStatus).toBe('NEEDS_REVIEW');
  });

  it('does not pair when the imported record has no deductor name', () => {
    const [item] = reconcileImports(
      base({
        imports: [aisTds('SYNE12345A', '150000.00', { partyName: '' })],
        credits: [credit('150000.00')],
      }),
    ).items;
    expect(item?.matchStatus).toBe('NEEDS_REVIEW');
  });

  it('flags a matching credit dated outside the case financial year', () => {
    const [item] = reconcileImports(
      base({
        imports: [aisTds('SYNE12345A', '150000.00', { transactionDate: '2025-03-31' })],
        credits: [credit('150000.00')],
      }),
    ).items;
    expect(item?.matchStatus).toBe('NEEDS_REVIEW');
    expect(item?.explanation).toContain('outside the financial year');
  });

  it('accepts dates on both edges of the financial year', () => {
    for (const transactionDate of ['2025-04-01', '2026-03-31']) {
      const [item] = reconcileImports(
        base({
          imports: [aisTds('SYNE12345A', '150000.00', { transactionDate })],
          credits: [credit('150000.00')],
        }),
      ).items;
      expect(item?.matchStatus).toBe('MATCHED');
    }
  });
});

describe('taxpayer prefill vs client and case', () => {
  const prefill = (code: string, value: string) => fact('TAXPAYER_PREFILL', code, value);

  it('matches names ignoring case and spacing and flags real differences', () => {
    const result = reconcileImports(
      base({
        imports: [
          prefill('PREFILL.NAME', '  synthetic   TAXPAYER '),
          prefill('PREFILL.RESIDENTIAL_STATUS', 'NON_RESIDENT'),
          prefill('PREFILL.CITIZENSHIP', 'indian'),
          prefill('PREFILL.IDENTITY_CATEGORY', 'INDIVIDUAL'),
          prefill('PREFILL.ASSESSMENT_YEAR', '2026-27'),
        ],
      }),
    );
    expect(result.items.map((item) => item.matchStatus)).toEqual([
      'MATCHED',
      'MISMATCHED',
      'MATCHED',
      'MATCHED',
      'MATCHED',
    ]);
    expect(result.items[1]?.explanation).toContain('"RESIDENT"');
  });

  it('reports a field the client record does not hold as missing on the entered side', () => {
    const [item] = reconcileImports(
      base({
        imports: [prefill('PREFILL.CITIZENSHIP', 'Indian')],
        profile: { ...base().profile, citizenship: null },
      }),
    ).items;
    expect(item).toMatchObject({ matchStatus: 'MISSING_A' });
  });

  it('falls back to the client kind for the identity category', () => {
    const [item] = reconcileImports(
      base({
        imports: [prefill('PREFILL.IDENTITY_CATEGORY', 'INDIVIDUAL')],
        profile: { ...base().profile, identityCategory: null },
      }),
    ).items;
    expect(item?.matchStatus).toBe('MATCHED');
  });
});

describe('determinism and safety', () => {
  it('returns the same items whatever order the inputs arrive in', () => {
    const imports = [
      aisTds('SYNE12345A', '100000.00'),
      f26Tds('SYNE12345A', '100000.00'),
      aisTds('SYNB12345B', '3000.00', { section: '194A' }),
    ];
    const credits = [credit('100000.00'), credit('3000.00', 'Bank')];
    const forward = reconcileImports(base({ imports, credits }));
    const reversed = reconcileImports(
      base({ imports: [...imports].reverse(), credits: [...credits].reverse() }),
    );
    const view = (result: typeof forward) =>
      result.items.map((item) => [
        item.itemData.subject,
        item.matchStatus,
        item.amountA,
        item.amountB,
      ]);
    expect(view(reversed)).toEqual(view(forward));
    expect(reversed.summary).toEqual(forward.summary);
  });

  it('never mutates its inputs', () => {
    const input = base({
      imports: [aisTds('SYNE12345A', '1.00')],
      credits: [credit('1.00')],
    });
    const frozen = JSON.stringify(input);
    reconcileImports(input);
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it('ignores an imported record whose amount is not a decimal instead of guessing', () => {
    const result = reconcileImports(base({ imports: [aisTds('SYNE12345A', 'abc')] }));
    expect(result.items).toEqual([]);
  });
});

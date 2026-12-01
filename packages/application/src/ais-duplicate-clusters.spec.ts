import { describe, expect, it } from 'vitest';
import { clusterAisDuplicates } from './ais-duplicate-clusters';
import { reconcileImports, type ImportedFact } from './import-reconciliation';

let counter = 0;
const id = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const fact = (value: Record<string, unknown>): ImportedFact => ({
  id: id(),
  documentId: '00000000-0000-4000-8000-0000000000d1',
  documentType: 'AIS',
  factCode: `AIS.X.${counter}`,
  value: { source: 'AIS', ...value },
  reviewState: 'PENDING',
});
const sft = (amount: string, over: Record<string, unknown> = {}) =>
  fact({
    recordType: 'FD_INTEREST',
    partyName: 'Synthetic Bank Ltd',
    partyTan: 'SYNB12345A',
    reportedAmount: amount,
    ...over,
  });
const t194a = (paid: string, over: Record<string, unknown> = {}) =>
  fact({
    recordType: 'TDS',
    partyName: 'Synthetic Bank Ltd',
    partyTan: 'SYNB12345A',
    section: '194A',
    amountPaid: paid,
    taxDeducted: '1000.00',
    transactionDate: '2026-03-31',
    ...over,
  });

describe('clusterAisDuplicates', () => {
  it('pairs a 194A TDS line with the SFT line on amount paid, not tax deducted', () => {
    const line = sft('10000.00');
    const tds = t194a('10000.00');
    const [cluster] = clusterAisDuplicates([line, tds]);
    expect(cluster).toMatchObject({
      kind: 'TDS_194A_SFT_OVERLAP',
      category: 'FD_INTEREST',
      amount: '10000.00',
      sftFactIds: [line.id],
      tdsFactIds: [tds.id],
      countedWithoutMerge: '20000.00',
    });
  });

  it('does not pair when the tax deducted equals the interest but the amount paid differs', () => {
    expect(clusterAisDuplicates([sft('1000.00'), t194a('10000.00')])).toEqual([]);
  });

  it('ignores other sections and other payers', () => {
    expect(clusterAisDuplicates([sft('10000.00'), t194a('10000.00', { section: '194' })])).toEqual(
      [],
    );
    expect(
      clusterAisDuplicates([
        sft('10000.00'),
        t194a('10000.00', { partyTan: 'SYNX99999Z', partyName: 'Other Bank' }),
      ]),
    ).toEqual([]);
  });

  it('refuses to pair when both TANs are present and differ, even if the names match', () => {
    expect(
      clusterAisDuplicates([sft('10000.00'), t194a('10000.00', { partyTan: 'SYNZ00000Z' })]),
    ).toEqual([]);
  });

  it('falls back to the name when a line carries no TAN', () => {
    const [cluster] = clusterAisDuplicates([
      sft('10000.00', { partyTan: undefined, partyName: 'synthetic  BANK ltd.' }),
      t194a('10000.00'),
    ]);
    expect(cluster?.kind).toBe('TDS_194A_SFT_OVERLAP');
  });

  it('groups repeated SFT lines as possible joint holders and keeps a matching TDS line apart', () => {
    const a = sft('5000.00', { recordType: 'SAVINGS_INTEREST' });
    const b = sft('5000.00', { recordType: 'SAVINGS_INTEREST' });
    const tds = t194a('5000.00');
    const [cluster] = clusterAisDuplicates([b, a, tds]);
    expect(cluster?.kind).toBe('JOINT_HOLDER_SFT');
    expect(cluster?.sftFactIds).toEqual([a.id, b.id].sort());
    expect(cluster?.tdsFactIds).toEqual([tds.id]);
    expect(cluster?.countedWithoutMerge).toBe('15000.00');
  });

  it('leaves a TDS line that fits two SFT groups unpaired (ambiguous)', () => {
    expect(
      clusterAisDuplicates([
        sft('10000.00'),
        sft('10000.00', { recordType: 'SAVINGS_INTEREST' }),
        t194a('10000.00'),
      ]),
    ).toEqual([]);
  });

  it('finds nothing in a clean AIS', () => {
    expect(clusterAisDuplicates([sft('10000.00'), t194a('9999.00')])).toEqual([]);
  });
});

describe('reconcileImports emits cluster items', () => {
  const profile = {
    clientName: 'X',
    clientKind: 'INDIVIDUAL',
    residentialStatus: 'RESIDENT',
    citizenship: 'Indian',
    identityCategory: 'INDIVIDUAL',
    assessmentYear: 'AY 2026-27',
  };
  it('links the SFT facts only, never the TDS facts, and leaves entered data as given', () => {
    const line = sft('10000.00');
    const tds = t194a('10000.00');
    const entered = {
      id: id(),
      subheadCode: 'FIXED_DEPOSIT_INTEREST',
      sourceCategory: 'FIXED_DEPOSIT_INTEREST',
      gross: '20000.00',
    };
    const result = reconcileImports({
      imports: [line, tds],
      salary: [],
      otherSources: [entered],
      credits: [],
      form16: { salaryTaxable: null, tdsDeducted: null },
      profile,
    });
    const item = result.items.find(
      (i) => i.matchStatus === 'POSSIBLE_DUPLICATE' && i.itemData['cluster'] !== undefined,
    );
    expect(item).toMatchObject({
      amountA: '20000.00',
      amountB: '10000.00',
      differenceAmount: '10000.00',
    });
    expect(item?.itemData).toMatchObject({
      category: 'FD_INTEREST',
      factIds: [line.id],
      enteredIds: [entered.id],
      countedOnce: true,
    });
    expect(item?.itemData.factIds).not.toContain(tds.id);
  });
});

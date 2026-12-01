import { describe, expect, it } from 'vitest';
import type { components } from '@taxsuite/api-client';
import { postKind } from './accept-and-post';
import { AIS_FEEDBACK_TAG, clusterOf, isAisFeedbackMarked } from './imports';
import { matrixFromSummary, rowVerdict } from './reconciliation-matrix';

type Item = components['schemas']['ReconciliationItem'];

const cluster = {
  kind: 'TDS_194A_SFT_OVERLAP',
  payerName: 'Bank',
  amount: '10000.00',
  countedWithoutMerge: '20000.00',
  sftFactIds: ['a'],
  tdsFactIds: ['b'],
};

function item(over: Partial<Item> & { data?: Record<string, unknown> } = {}): Item {
  const { data, ...rest } = over;
  return {
    id: '00000000-0000-4000-8000-000000000001',
    matchStatus: 'POSSIBLE_DUPLICATE',
    resolutionCode: null,
    version: 1,
    amountA: null,
    amountB: '10000.00',
    itemData: { category: 'FD_INTEREST', enteredIds: [], cluster, ...data },
    ...rest,
  } as Item;
}

describe('AIS duplicate cluster items', () => {
  it('reads the cluster summary and ignores ordinary items', () => {
    expect(clusterOf(item())).toMatchObject({ sftCount: 1, tdsCount: 1, amount: '10000.00' });
    expect(clusterOf(item({ data: { cluster: null } }))).toBeNull();
    expect(clusterOf(item({ data: { cluster: { kind: 'OTHER' } } }))).toBeNull();
  });

  it('offers Accept & Post for a cluster with nothing entered, or one differing entered row', () => {
    expect(postKind(item())).toBe('FD_INTEREST');
    expect(postKind(item({ amountA: '20000.00', data: { enteredIds: ['e1'] } }))).toBe(
      'FD_INTEREST',
    );
  });

  it('does not offer posting when the entered row already agrees or several rows exist', () => {
    expect(postKind(item({ amountA: '10000.00', data: { enteredIds: ['e1'] } }))).toBeNull();
    expect(postKind(item({ amountA: '5.00', data: { enteredIds: ['e1', 'e2'] } }))).toBeNull();
  });

  it('never offers posting for a duplicate without a cluster (plain TDS duplicates)', () => {
    expect(postKind(item({ data: { cluster: undefined, category: 'TDS' } }))).toBeNull();
  });

  it('recognises an AIS feedback mark only when escalated with the tag', () => {
    expect(
      isAisFeedbackMarked(
        item({ resolutionCode: 'ESCALATED', resolutionNote: `${AIS_FEEDBACK_TAG}wrong bank` }),
      ),
    ).toBe(true);
    expect(
      isAisFeedbackMarked(item({ resolutionCode: 'ESCALATED', resolutionNote: 'later' })),
    ).toBe(false);
    expect(
      isAisFeedbackMarked(item({ resolutionCode: 'ACCEPTED', resolutionNote: AIS_FEEDBACK_TAG })),
    ).toBe(false);
  });
});

describe('matrix view model', () => {
  const row = (cells: Record<string, string | null>, allAgree = false) => ({
    category: 'TDS',
    label: 'Tax deducted at source',
    cells: { FORM16_BOOKS: null, FORM_26AS: null, AIS: null, ENTERED: null, ...cells },
    differences: [{ source: 'AIS', versusEntered: '1.00' }],
    spread: null,
    allAgree,
    notes: [],
  });

  it('parses a stored matrix and rejects malformed amounts', () => {
    const good = matrixFromSummary({
      matrix: { rows: [row({ AIS: '5.00' })], limitations: ['x'] },
    });
    expect(good?.rows[0]?.cells.AIS).toBe('5.00');
    expect(matrixFromSummary({ matrix: { rows: [row({ AIS: '5' })] } })).toBeNull();
    expect(
      matrixFromSummary({ matrix: { rows: [row({ AIS: 5 as unknown as string })] } }),
    ).toBeNull();
  });

  it('returns null for a run without a matrix', () => {
    expect(matrixFromSummary({ itemCount: 0 })).toBeNull();
    expect(matrixFromSummary(null)).toBeNull();
  });

  it('does not call a single reporting source a match', () => {
    const parsed = matrixFromSummary({ matrix: { rows: [row({ AIS: '5.00' }, false)] } });
    expect(rowVerdict(parsed!.rows[0]!)).toBe('single');
    const two = matrixFromSummary({
      matrix: { rows: [row({ AIS: '5.00', ENTERED: '5.00' }, true)] },
    });
    expect(rowVerdict(two!.rows[0]!)).toBe('agree');
    const none = matrixFromSummary({ matrix: { rows: [row({})] } });
    expect(rowVerdict(none!.rows[0]!)).toBe('empty');
  });
});

import { describe, expect, it } from 'vitest';
import type { components } from '@taxsuite/api-client';
import {
  IMPORT_KINDS,
  correctableField,
  correctedValueError,
  fileProblem,
  groupQueue,
  importKind,
  isDecidable,
  isImportDocument,
  linkedCounts,
  noteError,
  queueTotals,
  sha256Hex,
} from './imports';

type Item = components['schemas']['ReconciliationItem'];

let n = 0;
function item(overrides: Partial<Item> & { data?: Record<string, unknown> } = {}): Item {
  const { data, ...rest } = overrides;
  return {
    id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    matchStatus: 'MISMATCHED',
    resolutionCode: null,
    version: 1,
    itemData: {
      category: 'TDS',
      subject: 'subject',
      factIds: ['f1'],
      enteredIds: [],
      correctable: null,
      ...data,
    },
    ...rest,
  } as Item;
}

describe('import kinds', () => {
  it('lists exactly the three supported sources and no JSON Form 26AS', () => {
    expect(IMPORT_KINDS.map((kind) => [kind.documentType, kind.mimeType, kind.extension])).toEqual([
      ['AIS', 'application/json', '.json'],
      ['FORM_26AS', 'text/csv', '.csv'],
      ['TAXPAYER_PREFILL', 'application/json', '.json'],
    ]);
    expect(isImportDocument('AIS')).toBe(true);
    expect(isImportDocument('FORM_16')).toBe(false);
    expect(importKind('FORM_26AS')?.contract).toBe('taxsuite.form26as.v1');
  });

  it('checks the file before it is sent', () => {
    const ais = importKind('AIS')!;
    const f26 = importKind('FORM_26AS')!;
    expect(fileProblem(ais, null)).toContain('Choose a file');
    expect(fileProblem(ais, { name: 'a.json', size: 0 })).toContain('empty');
    expect(fileProblem(ais, { name: 'a.json', size: 11 * 1024 * 1024 })).toContain('10 MB');
    expect(fileProblem(f26, { name: 'a.json', size: 10 })).toContain('.csv');
    expect(fileProblem(f26, { name: 'A.CSV', size: 10 })).toBeNull();
  });

  it('hashes bytes as lowercase SHA-256 hex', async () => {
    const bytes = new TextEncoder().encode('abc');
    expect(await sha256Hex(bytes.buffer as ArrayBuffer)).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('discrepancy queue helpers', () => {
  it('lets only unsettled differences take a decision, and an escalated one again', () => {
    expect(isDecidable(item())).toBe(true);
    expect(isDecidable(item({ matchStatus: 'MATCHED' }))).toBe(false);
    expect(isDecidable(item({ resolutionCode: 'ACCEPTED' }))).toBe(false);
    expect(isDecidable(item({ resolutionCode: 'REJECTED' }))).toBe(false);
    expect(isDecidable(item({ resolutionCode: 'ESCALATED' }))).toBe(true);
    expect(isDecidable(item({ matchStatus: 'POSSIBLE_DUPLICATE' }))).toBe(true);
  });

  it('groups by category in a fixed order and can show only open items', () => {
    const items = [
      item({ data: { category: 'PREFILL' } }),
      item({ data: { category: 'SALARY' } }),
      item({ data: { category: 'TDS' }, matchStatus: 'MATCHED' }),
      item({ data: { category: 'TDS' } }),
    ];
    expect(
      groupQueue(items, false).map((group) => [group.category, group.items.length, group.open]),
    ).toEqual([
      ['SALARY', 1, 1],
      ['TDS', 2, 1],
      ['PREFILL', 1, 1],
    ]);
    expect(groupQueue(items, true).map((group) => [group.category, group.items.length])).toEqual([
      ['SALARY', 1],
      ['TDS', 1],
      ['PREFILL', 1],
    ]);
    expect(groupQueue([], false)).toEqual([]);
  });

  it('counts matched, open and decided items', () => {
    expect(
      queueTotals([
        item({ matchStatus: 'MATCHED' }),
        item(),
        item({ resolutionCode: 'ACCEPTED' }),
        item({ resolutionCode: 'ESCALATED' }),
      ]),
    ).toEqual({ total: 4, matched: 1, open: 2, decided: 1 });
  });

  it('reads the correctable field and linked counts defensively', () => {
    expect(
      correctableField(item({ data: { correctable: { factId: 'f', field: 'taxDeducted' } } })),
    ).toEqual({
      factId: 'f',
      field: 'taxDeducted',
    });
    expect(correctableField(item())).toBeNull();
    expect(correctableField(item({ data: { correctable: 'x' } }))).toBeNull();
    expect(linkedCounts(item({ data: { factIds: ['a', 'b'], enteredIds: ['c'] } }))).toEqual({
      imported: 2,
      entered: 1,
    });
    expect(linkedCounts({ ...item(), itemData: undefined } as unknown as Item)).toEqual({
      imported: 0,
      entered: 0,
    });
  });

  it('validates the reason and the corrected amount like the server', () => {
    expect(noteError('abcd')).not.toBeNull();
    expect(noteError('abcde')).toBeNull();
    expect(noteError('x'.repeat(2001))).not.toBeNull();
    for (const bad of ['', '1,000', '12.345', '-1', 'abc'])
      expect(correctedValueError(bad)).not.toBeNull();
    expect(correctedValueError('3500.00')).toBeNull();
    expect(correctedValueError('0')).toBeNull();
  });
});

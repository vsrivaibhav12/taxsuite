import { describe, expect, it } from 'vitest';
import { provenanceOf } from './provenance';

const documents = [
  { id: 'd1', filename: 'Form16_PartA.pdf' },
  { id: 'd2', filename: 'statement.pdf' },
];

describe('provenance tag', () => {
  it('says a record with no source was entered by hand', () => {
    expect(provenanceOf({ sourceReference: 'Manual entry' }, documents).tag).toBe('MAN');
    expect(provenanceOf({}, documents).tag).toBe('MAN');
  });

  it('reads the source from the linked document or the reference', () => {
    expect(provenanceOf({ sourceDocumentId: 'd1' }, documents)).toMatchObject({
      tag: 'F16',
      documentName: 'Form16_PartA.pdf',
    });
    expect(provenanceOf({ sourceReference: 'Imported: AIS savings interest' }, documents).tag).toBe(
      'AIS',
    );
    expect(provenanceOf({ sourceReference: 'Imported: FORM_26AS TDS 194A' }, documents).tag).toBe(
      '26AS',
    );
    expect(provenanceOf({ sourceReference: 'Tally trial balance 2025-26' }, documents).tag).toBe(
      'TALLY',
    );
  });

  it('falls back to a plain linked document when its name says nothing', () => {
    expect(provenanceOf({ sourceDocumentId: 'd2' }, documents).tag).toBe('DOC');
  });

  it('marks broker imports and carries a typed formula', () => {
    const result = provenanceOf(
      { details: { source: 'BROKER_IMPORT', amountExpression: '=12000*12' } },
      documents,
    );
    expect(result.tag).toBe('BRK');
    expect(result.formula).toBe('=12000*12');
  });
});

import { describe, expect, it } from 'vitest';
import { classifyPortalFile } from './classify.js';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('classifyPortalFile', () => {
  it('recognises a prefill JSON by content, whatever the file is called', () => {
    expect(classifyPortalFile(bytes('{"pan":"AAAAA0000A"}'), 'download (3)').kind).toBe(
      'PREFILL_JSON',
    );
  });

  it('recognises the encrypted AIS export by its hex header', () => {
    const header = 'ab'.repeat(32);
    const encrypted = bytes(`${header}${'c2VjcmV0'.repeat(20)}`);
    expect(classifyPortalFile(encrypted, 'ais.json').kind).toBe('AIS_JSON');
  });

  it('recognises 26AS text and the zip the portal also offers', () => {
    const statement = 'PART-I^Details of Tax Deducted at Source^x\n';
    expect(classifyPortalFile(bytes(statement), 'statement.txt').kind).toBe('FORM_26AS_TXT');
    expect(classifyPortalFile(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]), 'x.zip').kind).toBe(
      'FORM_26AS_TXT',
    );
  });

  it('splits PDFs by filename and otherwise asks the preparer to choose', () => {
    const pdf = bytes('%PDF-1.7 body');
    expect(classifyPortalFile(pdf, 'TIS_2025-26.pdf').kind).toBe('TIS_PDF');
    expect(classifyPortalFile(pdf, 'Form26AS.pdf').kind).toBe('FORM_26AS_PDF');
    expect(classifyPortalFile(pdf, 'AIS.pdf').kind).toBe('AIS_PDF');
    expect(classifyPortalFile(pdf, 'report.pdf')).toEqual({
      kind: null,
      candidates: ['AIS_PDF', 'TIS_PDF', 'FORM_26AS_PDF'],
    });
  });

  it('does not guess for empty, binary or unrelated files', () => {
    expect(classifyPortalFile(new Uint8Array(), 'a.json').kind).toBeNull();
    expect(classifyPortalFile(Uint8Array.from([1, 0, 2, 0, 3]), 'a.bin').kind).toBeNull();
    expect(classifyPortalFile(bytes('hello world'), 'a.txt').kind).toBeNull();
    expect(classifyPortalFile(bytes('{ not json'), 'a.json').kind).toBeNull();
  });
});

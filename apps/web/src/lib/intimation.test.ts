import { describe, expect, it } from 'vitest';
import { bytesToBase64, confidenceLabel, diffStatusLabel, intimationFormatFor } from './intimation';

describe('intimation helpers', () => {
  it('chooses the upload format from the file name', () => {
    expect(intimationFormatFor('Notice.EML')).toBe('EML_BASE64');
    expect(intimationFormatFor('a.pdf')).toBe('PDF_BASE64');
    expect(intimationFormatFor('a.txt')).toBe('TEXT');
    expect(intimationFormatFor('a.docx')).toBeNull();
  });

  it('encodes bytes to base64', () => {
    expect(bytesToBase64(new TextEncoder().encode('hello'))).toBe('aGVsbG8=');
  });

  it('labels statuses and confidence', () => {
    expect(diffStatusLabel('MISMATCH')).toBe('Differs');
    expect(confidenceLabel(0.856)).toBe('86%');
  });
});

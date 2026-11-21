import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SignatureContentScanner,
  UnconfiguredContentScanner,
  type ScanRequest,
} from './content-scanner';

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function request(body: Buffer, mimeType = 'application/json'): ScanRequest {
  return { bytes: body, mimeType, filename: 'synthetic.pdf' };
}

describe('SignatureContentScanner', () => {
  it('reports ordinary PDF bytes as clean and hashes exactly what it scanned', async () => {
    const bytes = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 'latin1');
    const result = await new SignatureContentScanner().scan(request(bytes, 'application/pdf'));

    expect(result.verdict).toBe('CLEAN');
    expect(result.findings).toEqual([]);
    expect(result.engine).toBe('signature-scanner');
    expect(result.engineVersion).toBe(SignatureContentScanner.VERSION);
    expect(result.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('treats the EICAR test signature as infected', async () => {
    const result = await new SignatureContentScanner().scan(request(Buffer.from(EICAR)));

    expect(result.verdict).toBe('INFECTED');
    expect(result.findings).toEqual([
      expect.objectContaining({ code: 'EICAR_TEST_SIGNATURE', severity: 'CRITICAL' }),
    ]);
  });

  it('warns about active content in PDFs without quarantining them', async () => {
    const bytes = Buffer.from(
      '%PDF-1.7\n<< /Type /Catalog /OpenAction 5 0 R /AcroForm << >> >>\n',
      'latin1',
    );
    const result = await new SignatureContentScanner().scan(request(bytes, 'application/pdf'));

    expect(result.verdict).toBe('CLEAN');
    expect(result.findings.map((finding) => finding.code)).toEqual([
      'PDF_ACTIVE_CONTENT',
      'PDF_ACTIVE_CONTENT',
    ]);
    expect(result.findings.every((finding) => finding.severity === 'WARNING')).toBe(true);
  });

  it('flags a PDF whose magic bytes do not match its declared type', async () => {
    const result = await new SignatureContentScanner().scan(
      request(Buffer.from('not a pdf at all'), 'application/pdf'),
    );

    expect(result.verdict).toBe('INFECTED');
    expect(result.findings.map((finding) => finding.code)).toContain('PDF_MAGIC_MISMATCH');
  });
});

describe('UnconfiguredContentScanner', () => {
  it('fails closed instead of assuming unscanned bytes are clean', async () => {
    const result = await new UnconfiguredContentScanner().scan(request(Buffer.from('{}')));

    expect(result.verdict).toBe('FAILED');
    expect(result.findings).toEqual([
      expect.objectContaining({ code: 'SCANNER_UNAVAILABLE', severity: 'CRITICAL' }),
    ]);
  });
});

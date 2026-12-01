import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { extractPdfText } from './pdf-text';

/** Synthetic PDF built in the test; no real notice. */
async function buildPdf(
  lines: Array<{ y: number; cells: Array<[number, string]> }>,
): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve) => {
    document.on('end', () => resolve(Buffer.concat(chunks)));
  });
  document.font('Helvetica').fontSize(10);
  for (const line of lines)
    for (const [x, text] of line.cells) document.text(text, x, line.y, { lineBreak: false });
  document.end();
  return finished;
}

describe('extractPdfText', () => {
  it('rebuilds table rows on one line, top to bottom', async () => {
    const pdf = await buildPdf([
      { y: 60, cells: [[50, 'Intimation u/s 143(1)']] },
      {
        y: 100,
        cells: [
          [50, 'Total income'],
          [300, '10,50,000.00'],
          [420, '11,00,000.00'],
        ],
      },
    ]);
    const text = await extractPdfText(new Uint8Array(pdf));
    const rows = text.split('\n');
    expect(rows[0]).toContain('Intimation u/s 143(1)');
    expect(rows[1]).toMatch(/Total income\s+10,50,000\.00\s+11,00,000\.00/);
  });

  it('returns empty text for a PDF without a text layer', async () => {
    const pdf = await buildPdf([]);
    expect((await extractPdfText(new Uint8Array(pdf))).trim()).toBe('');
  });

  it('rejects bytes that are not a PDF', async () => {
    await expect(extractPdfText(new TextEncoder().encode('not a pdf'))).rejects.toThrow();
  });
});

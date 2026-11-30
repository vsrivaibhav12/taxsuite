/**
 * Plain-text reader for a text-based PDF (no OCR). Used to read a notice PDF attached to a
 * forwarded e-mail. Lines are rebuilt from text-item positions so table rows stay on one
 * line. A scanned (image-only) PDF yields an empty string; the caller must say so.
 */
interface PdfTextItem {
  str: string;
  transform: number[];
}
interface PdfPage {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  cleanup(): void;
}
interface PdfDocument {
  numPages: number;
  getPage(page: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
interface PdfModule {
  getDocument(options: Record<string, unknown>): { promise: Promise<PdfDocument> };
}

export const MAX_PDF_TEXT_PAGES = 30;

async function loadPdfjs(): Promise<PdfModule> {
  const specifier = 'pdfjs-dist/legacy/build/pdf.mjs';
  const loaded = (await import(specifier)) as unknown as {
    getDocument?: PdfModule['getDocument'];
    default?: PdfModule;
  };
  if (loaded.getDocument) return loaded as unknown as PdfModule;
  if (loaded.default) return loaded.default;
  throw new Error('pdf.js did not expose getDocument');
}

export async function extractPdfText(content: Uint8Array): Promise<string> {
  const pdfjs = await loadPdfjs();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(content),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  try {
    const out: string[] = [];
    const pages = Math.min(document.numPages, MAX_PDF_TEXT_PAGES);
    for (let number = 1; number <= pages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const rows = new Map<number, Array<{ x: number; text: string }>>();
      for (const item of items) {
        if (!item.str.trim()) continue;
        const y = Math.round((item.transform[5] ?? 0) / 3);
        const row = rows.get(y) ?? [];
        row.push({ x: item.transform[4] ?? 0, text: item.str });
        rows.set(y, row);
      }
      [...rows.entries()]
        .sort((a, b) => b[0] - a[0])
        .forEach(([, row]) => {
          out.push(
            row
              .sort((a, b) => a.x - b.x)
              .map((cell) => cell.text)
              .join('   '),
          );
        });
      page.cleanup();
    }
    return out.join('\n');
  } finally {
    await document.destroy();
  }
}

import type {
  CandidateFact,
  DocumentExtractor,
  ExtractionInput,
  ExtractionResult,
  SourceFormat,
} from './index';

/**
 * Form 16 PDF extractor for one explicitly defined layout.
 *
 * Supported layout (deterministic text, not scanned images):
 *   Part A  "FORM 16", "PART A", assessment year, certificate number,
 *           employer name/address, employee name/address, employer TAN,
 *           employee PAN and the salary period.
 *   Part B  "PART B", labelled salary rows whose amounts sit on the same line
 *           (or the immediately following line), including gross salary,
 *           section 10 allowances, perquisites, profits in lieu of salary,
 *           income chargeable under the head Salaries and total tax deducted.
 *
 * The parser reads PDF text operators through pdf.js. It never OCRs, never
 * guesses a missing value and never fills a field that is absent from the
 * page. Each candidate cites the page and the label line it came from.
 */

export const FORM16_PDF_CODE = 'form16.pdf';
export const FORM16_PDF_VERSION = '1.0.0';

interface PdfTextItem {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
}

interface PdfPage {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getViewport(options: { scale: number }): { height: number };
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

interface LineItem {
  text: string;
  x: number;
}

interface TextLine {
  page: number;
  /** Distance from the top of the page, so ascending order reads top to bottom. */
  y: number;
  text: string;
  items: LineItem[];
}

interface PageLines {
  page: number;
  lines: TextLine[];
  textUpper: string;
}

const NUMBERING = /^\s*(?:\(?[0-9ivxa]{1,3}[.)]|\([a-z]\))\s+/i;
const AMOUNT = /(-?\d[\d,]*(?:\.\d{1,2})?)\s*$/;

function normalise(value: string): string {
  return value
    .replace(NUMBERING, '')
    .replace(/\.{2,}\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toAmount(raw: string): string | null {
  const cleaned = raw.replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  return `${whole}.${(fraction + '00').slice(0, 2)}`;
}

function amountAtEnd(text: string): string | null {
  const match = AMOUNT.exec(text);
  return match?.[1] ? toAmount(match[1]) : null;
}

function groupLines(page: number, items: PdfTextItem[], pageHeight: number): TextLine[] {
  const positioned = items
    .filter((item) => typeof item.str === 'string' && item.str.trim().length > 0)
    .map((item) => {
      const x = item.transform[4] ?? 0;
      const y = pageHeight - (item.transform[5] ?? 0);
      return { text: item.str, x, y };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const lines: TextLine[] = [];
  for (const item of positioned) {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current.y - item.y) <= 3) {
      current.items.push({ text: item.text, x: item.x });
      continue;
    }
    lines.push({ page, y: item.y, text: '', items: [{ text: item.text, x: item.x }] });
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items
      .map((item) => item.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return lines.filter((line) => line.text.length > 0);
}

interface Located {
  value: string;
  page: number;
  line: TextLine;
  nextLine: boolean;
}

class LayoutReader {
  constructor(private readonly pages: PageLines[]) {}

  get allLines(): TextLine[] {
    return this.pages.flatMap((page) => page.lines);
  }

  pageTextUpper(): string {
    return this.pages.map((page) => page.textUpper).join('\n');
  }

  findLabel(label: string): Located | null {
    const wanted = normalise(label);
    for (const page of this.pages) {
      for (let index = 0; index < page.lines.length; index += 1) {
        const line = page.lines[index];
        if (!line) continue;
        const normalised = normalise(line.text);
        if (!normalised.startsWith(wanted)) continue;
        const inline = line.text.slice(line.text.toLowerCase().indexOf(wanted.split(' ')[0] ?? ''));
        const remainder = inline
          .split(/:\s*|\s{2,}/)
          .slice(1)
          .join(' ')
          .trim();
        const value = remainder || this.nextLineValue(page.lines, index + 1) || '';
        return {
          value,
          page: page.page,
          line,
          nextLine: !remainder,
        };
      }
    }
    return null;
  }

  findAmount(label: string): Located | null {
    const wanted = normalise(label);
    for (const page of this.pages) {
      for (let index = 0; index < page.lines.length; index += 1) {
        const line = page.lines[index];
        if (!line) continue;
        const normalised = normalise(line.text);
        if (!normalised.startsWith(wanted)) continue;
        // Remove the label part first so digits in "section 10" are not amounts.
        const labelLength = line.text.length - line.text.replace(/^[\s\d().ivxa]+/i, '').length;
        const remainder = line.text.slice(labelLength + wanted.length).trim();
        const inline = amountAtEnd(remainder) ?? amountAtEnd(line.text);
        if (inline) {
          return { value: inline, page: page.page, line, nextLine: false };
        }
        const next = page.lines[index + 1];
        if (next) {
          const amount = amountAtEnd(next.text);
          if (amount && normalise(next.text).replace(AMOUNT, '').trim() === '') {
            return { value: amount, page: page.page, line: next, nextLine: true };
          }
        }
      }
    }
    return null;
  }

  private nextLineValue(lines: TextLine[], start: number): string | null {
    for (let index = start; index < Math.min(lines.length, start + 3); index += 1) {
      const candidate = lines[index];
      if (candidate && candidate.text.trim().length > 0) return candidate.text.trim();
    }
    return null;
  }
}

function candidate(
  input: ExtractionInput,
  factCode: string,
  value: string,
  confidence: number,
  located: Located,
  section: 'PART_A' | 'PART_B',
): CandidateFact {
  return {
    factCode,
    value,
    confidence,
    provenance: {
      sourceDocumentId: input.sourceDocumentId,
      page: located.page,
      locator: {
        section,
        labelLine: located.line.text.slice(0, 300),
        x: Math.round(located.line.items[0]?.x ?? 0),
        y: Math.round(located.line.y),
        source: 'PDF_TEXT',
        nextLine: located.nextLine,
      },
    },
  };
}

export class Form16PdfExtractor implements DocumentExtractor {
  readonly descriptor = {
    extractorCode: FORM16_PDF_CODE,
    parserVersion: FORM16_PDF_VERSION,
    documentFamily: 'FORM_16_PDF',
    formats: ['PDF'] as readonly SourceFormat[],
    limitations: [
      'One defined text-based Form 16 layout; scanned images need the OCR fallback',
      'Extracted values are proposals until a reviewer confirms them',
    ],
  };

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    let document: PdfDocument | undefined;
    try {
      const pdfjs = await loadPdfjs();
      document = await pdfjs.getDocument({
        data: new Uint8Array(input.content),
        isEvalSupported: false,
        useSystemFonts: false,
        disableFontFace: true,
        verbosity: 0,
      }).promise;

      const pages: PageLines[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const height = page.getViewport({ scale: 1 }).height;
        const lines = groupLines(pageNumber, content.items, height);
        pages.push({
          page: pageNumber,
          lines,
          textUpper: lines
            .map((line) => line.text)
            .join('\n')
            .toUpperCase(),
        });
        page.cleanup();
      }

      const reader = new LayoutReader(pages);
      const text = reader.pageTextUpper();
      if (!text.includes('FORM 16') && !text.includes('FORM16')) {
        return {
          status: 'FAILED',
          candidates: [],
          warnings: ['The PDF does not contain the FORM 16 heading; no layout was recognised'],
        };
      }

      const candidates: CandidateFact[] = [];
      const warnings: string[] = [];
      const missing: string[] = [];

      const partA = text.includes('PART A');
      const partB = text.includes('PART B');
      if (!partA) warnings.push('Part A heading was not found');
      if (!partB) warnings.push('Part B heading was not found');

      const textField = (
        factCode: string,
        label: string,
        section: 'PART_A' | 'PART_B',
        required: boolean,
      ): void => {
        const located = reader.findLabel(label);
        if (located && located.value) {
          candidates.push(
            candidate(
              input,
              factCode,
              located.value,
              located.nextLine ? 0.9 : 0.96,
              located,
              section,
            ),
          );
        } else if (required) {
          missing.push(`${section}: ${label}`);
        }
      };

      const amountField = (factCode: string, label: string, section: 'PART_A' | 'PART_B'): void => {
        const located = reader.findAmount(label);
        if (located) {
          candidates.push(
            candidate(
              input,
              factCode,
              located.value,
              located.nextLine ? 0.92 : 0.96,
              located,
              section,
            ),
          );
        } else {
          missing.push(`${section}: ${label}`);
        }
      };

      textField('EMPLOYER_NAME', 'name and address of the employer', 'PART_A', true);
      textField('EMPLOYER_TAN', 'tan of the deductor', 'PART_A', true);
      textField('EMPLOYEE_NAME', 'name and address of the employee', 'PART_A', true);
      textField('ASSESSMENT_YEAR', 'assessment year', 'PART_A', true);

      amountField('SALARY_GROSS', 'gross salary', 'PART_B');
      amountField('SALARY_EXEMPT_ALLOWANCES', 'allowances exempt under section 10', 'PART_B');
      const taxable = reader.findAmount('income chargeable under the head salaries');
      if (taxable) {
        candidates.push(candidate(input, 'SALARY_TAXABLE', taxable.value, 0.96, taxable, 'PART_B'));
      } else {
        missing.push('PART_B: income chargeable under the head salaries');
      }
      amountField('TDS_DEDUCTED', 'total tax deducted', 'PART_B');
      const deductor = reader.findLabel('name of the deductor');
      if (deductor?.value) {
        candidates.push(candidate(input, 'TDS_DEDUCTOR', deductor.value, 0.9, deductor, 'PART_B'));
      }

      const perquisites = reader.findAmount('perquisites');
      if (perquisites) {
        candidates.push(
          candidate(input, 'SALARY_PERQUISITES', perquisites.value, 0.94, perquisites, 'PART_B'),
        );
      }

      if (missing.length > 0) {
        warnings.push(
          `Missing or unreadable sections: ${missing.join('; ')}. No value was inferred for them.`,
        );
      }
      const status = missing.length > 0 || !partA || !partB ? 'PARTIAL' : 'COMPLETED';
      const year = candidates.find((entry) => entry.factCode === 'ASSESSMENT_YEAR')?.value;
      return {
        status,
        candidates,
        warnings,
        // Text read from a PDF is never a hard guard: a different year is only flagged for the preparer.
        ...(typeof year === 'string'
          ? { declaredIdentity: { assessmentYears: [year], structured: false } }
          : {}),
      };
    } catch (error) {
      return {
        status: 'FAILED',
        candidates: [],
        warnings: [
          `PDF text extraction failed: ${error instanceof Error ? error.message : String(error)}`,
        ],
      };
    } finally {
      if (document) await document.destroy().catch(() => undefined);
    }
  }
}

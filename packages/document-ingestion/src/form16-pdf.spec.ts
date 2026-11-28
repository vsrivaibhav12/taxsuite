import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { createProductionExtractionExecutor } from './factory';
import { FORM16_PDF_CODE, Form16PdfExtractor } from './form16-pdf';
import type { ExtractionInput } from './index';

const SOURCE = '66666666-6666-4666-8666-666666666666';
const CASE = '77777777-7777-4777-8777-777777777777';

interface FixtureOptions {
  omitEmployerTan?: boolean;
  omitPartB?: boolean;
}

async function buildForm16Pdf(options: FixtureOptions = {}): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve) => {
    document.on('end', () => resolve(Buffer.concat(chunks)));
  });

  document.font('Helvetica-Bold').fontSize(16).text('FORM 16', 50, 50);
  document
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('PART A - DETAILS OF DEDUCTOR AND EMPLOYEE', 50, 90);
  document.font('Helvetica').fontSize(10);
  const partA = [
    'Assessment Year: 2026-27',
    'Certificate No.: SYNTH-CERT-0001',
    'Name and address of the Employer',
    'Example Analytics Pvt Ltd',
    'Name and address of the Employee',
    'Synthetic Employee',
    ...(options.omitEmployerTan ? [] : ['TAN of the Deductor: HYDE01234B']),
    'PAN of the Employee: SYNTH-PAN-0001',
    'Period: 01-Apr-2025 to 31-Mar-2026',
  ];
  let y = 120;
  for (const line of partA) {
    document.text(line, 50, y);
    y += 20;
  }

  if (!options.omitPartB) {
    document.addPage();
    document
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('PART B - DETAILS OF SALARY PAID AND TAX DEDUCTED', 50, 50);
    document.font('Helvetica').fontSize(10);
    const partB = [
      '1. Gross Salary 1,800,000.00',
      '2. Allowances exempt under section 10 300,000.00',
      '3. Perquisites 0.00',
      '4. Income chargeable under the head Salaries 1,500,000.00',
      '5. Total tax deducted 125,000.00',
      'Name of the Deductor: Example Analytics Pvt Ltd',
    ];
    let partBy = 90;
    for (const line of partB) {
      document.text(line, 50, partBy);
      partBy += 20;
    }
  }

  document.end();
  return finished;
}

function input(content: Buffer): ExtractionInput {
  return {
    sourceDocumentId: SOURCE,
    caseId: CASE,
    documentType: 'FORM_16',
    objectKey: `documents/firm/case/${SOURCE}.pdf`,
    sha256: 'b'.repeat(64),
    mimeType: 'application/pdf',
    format: 'PDF',
    content,
  };
}

function byCode(result: Awaited<ReturnType<Form16PdfExtractor['extract']>>) {
  return new Map(result.candidates.map((candidate) => [candidate.factCode, candidate]));
}

describe('Form 16 PDF extractor', () => {
  it('parses the defined layout and keeps a page and locator for every field', async () => {
    const result = await new Form16PdfExtractor().extract(input(await buildForm16Pdf()));
    expect(result.status).toBe('COMPLETED');
    const facts = byCode(result);
    expect(facts.get('EMPLOYER_NAME')?.value).toBe('Example Analytics Pvt Ltd');
    expect(facts.get('EMPLOYEE_NAME')?.value).toBe('Synthetic Employee');
    expect(facts.get('EMPLOYER_TAN')?.value).toBe('HYDE01234B');
    expect(facts.get('ASSESSMENT_YEAR')?.value).toBe('2026-27');
    expect(facts.get('SALARY_GROSS')?.value).toBe('1800000.00');
    expect(facts.get('SALARY_EXEMPT_ALLOWANCES')?.value).toBe('300000.00');
    expect(facts.get('SALARY_TAXABLE')?.value).toBe('1500000.00');
    expect(facts.get('TDS_DEDUCTED')?.value).toBe('125000.00');
    for (const candidate of result.candidates) {
      expect(candidate.provenance.sourceDocumentId).toBe(SOURCE);
      expect(candidate.provenance.page).toBeGreaterThanOrEqual(1);
      expect(typeof candidate.provenance.locator?.['labelLine']).toBe('string');
      expect(candidate.confidence).toBeGreaterThan(0.8);
    }
    expect(facts.get('SALARY_GROSS')?.provenance.page).toBe(2);
  });

  it('reports PARTIAL and invents nothing when a required Part A field is absent', async () => {
    const result = await new Form16PdfExtractor().extract(
      input(await buildForm16Pdf({ omitEmployerTan: true })),
    );
    expect(result.status).toBe('PARTIAL');
    const facts = byCode(result);
    expect(facts.has('EMPLOYER_TAN')).toBe(false);
    expect(result.warnings.join(' ')).toMatch(/Missing or unreadable sections/);
    expect(result.warnings.join(' ')).toMatch(/PART_A/);
  });

  it('reports PARTIAL when Part B is absent', async () => {
    const result = await new Form16PdfExtractor().extract(
      input(await buildForm16Pdf({ omitPartB: true })),
    );
    expect(result.status).toBe('PARTIAL');
    expect(result.warnings.join(' ')).toMatch(/PART_B/);
    expect(byCode(result).has('SALARY_GROSS')).toBe(false);
  });

  it('fails a PDF that is not a recognisable Form 16 layout', async () => {
    const result = await new Form16PdfExtractor().extract(
      input(Buffer.from('%PDF-1.4\nnot a form16')),
    );
    expect(result.status).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('is selected for FORM_16 PDFs by the production executor', async () => {
    const executor = createProductionExtractionExecutor();
    const outcome = await executor.execute({
      documentId: SOURCE,
      caseId: CASE,
      documentType: 'FORM_16',
      mimeType: 'application/pdf',
      sha256: 'b'.repeat(64),
      content: await buildForm16Pdf(),
    });
    expect(outcome.status).toBe('COMPLETED');
    expect(outcome.extractorName).toBe(FORM16_PDF_CODE);
    expect(outcome.candidates.length).toBeGreaterThanOrEqual(8);
  });
});

import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { createProductionExtractionExecutor, createSyntheticForm16TestExecutor } from './factory';

const SOURCE = '66666666-6666-4666-8666-666666666666';
const CASE = '77777777-7777-4777-8777-777777777777';

const SYNTHETIC_FORM16 = Buffer.from(
  JSON.stringify({
    synthetic: true,
    documentType: 'FORM_16',
    employer: { name: 'Example Analytics Pvt Ltd', tan: 'HYDE01234B' },
    employee: {
      name: 'Synthetic Employee',
      syntheticIdentifier: 'SYNTH-EMP-0001',
      assessmentYear: '2026-27',
    },
    salary: { gross: '1800000.00', exemptAllowances: '300000.00', taxable: '1500000.00' },
    tds: { deducted: '125000.00', deductor: 'Example Analytics Pvt Ltd' },
  }),
);

async function buildForm16Pdf(): Promise<Buffer> {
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
    'TAN of the Deductor: HYDE01234B',
    'PAN of the Employee: SYNTH-PAN-0001',
    'Period: 01-Apr-2025 to 31-Mar-2026',
  ];
  let y = 120;
  for (const line of partA) {
    document.text(line, 50, y);
    y += 20;
  }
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
  document.end();
  return finished;
}

function request(content: Buffer, documentType: string, mimeType: string) {
  return {
    documentId: SOURCE,
    caseId: CASE,
    documentType,
    mimeType,
    sha256: 'b'.repeat(64),
    content,
  };
}

describe('shared extraction factory', () => {
  it('produces an identical registry and result in API and worker construction modes', async () => {
    const apiMode = createProductionExtractionExecutor();
    const workerMode = createProductionExtractionExecutor();
    expect(apiMode.descriptors()).toEqual(workerMode.descriptors());
    expect(apiMode.descriptors().map((item) => item.extractorCode)).toEqual([
      'form16.pdf',
      'prefill.json',
      'ais.json',
      'form26as.csv',
      'raw.official.source',
      'portal.original',
    ]);
    // No synthetic Form 16 test double is ever part of the production registry.
    expect(apiMode.descriptors().map((item) => item.extractorCode)).not.toContain(
      'form16.synthetic',
    );

    const pdf = await buildForm16Pdf();
    const first = await apiMode.execute(request(pdf, 'FORM_16', 'application/pdf'));
    const second = await workerMode.execute(request(pdf, 'FORM_16', 'application/pdf'));
    expect(second).toEqual(first);
    expect(first.status).toBe('COMPLETED');
  });

  it('rejects synthetic JSON at the production boundary', async () => {
    const executor = createProductionExtractionExecutor();
    const outcome = await executor.execute(
      request(SYNTHETIC_FORM16, 'FORM_16', 'application/json'),
    );
    expect(outcome.status).toBe('FAILED');
    expect(outcome.extractorName).toBe('unresolved');
    expect(outcome.candidates).toEqual([]);
    expect(outcome.warnings.join(' ')).toMatch(/No approved extractor/);
  });

  it('rejects unsupported JSON document types at the production boundary', async () => {
    const executor = createProductionExtractionExecutor();
    const outcome = await executor.execute(
      request(SYNTHETIC_FORM16, 'FORM_26AS', 'application/json'),
    );
    expect(outcome.status).toBe('FAILED');
    expect(outcome.candidates).toEqual([]);
  });

  it('keeps the synthetic fixture available to isolated tests only', async () => {
    const executor = createSyntheticForm16TestExecutor();
    const outcome = await executor.execute(
      request(SYNTHETIC_FORM16, 'FORM_16', 'application/json'),
    );
    expect(outcome.status).toBe('COMPLETED');
    expect(outcome.extractorName).toBe('form16.synthetic');
  });

  it('refuses to construct the synthetic executor in a production process', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => createSyntheticForm16TestExecutor()).toThrow(/not available in production/);
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});

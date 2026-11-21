import type { CandidateFact, DocumentExtractor, ExtractionInput, ExtractionResult } from './index';

const AMOUNT = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

interface SyntheticForm16 {
  synthetic: true;
  documentType: 'FORM_16';
  employer: { name: string; tan: string };
  employee: { name: string; syntheticIdentifier: string; assessmentYear: string };
  salary: { gross: string; exemptAllowances: string; taxable: string };
  tds: { deducted: string; deductor: string };
}

export const SYNTHETIC_FORM16_CODE = 'form16.synthetic';
export const SYNTHETIC_FORM16_VERSION = '1.0.0';
export const SYNTHETIC_FORM16_JOB = 'document.extract';

function invalid(message: string): never {
  throw new Error(`Synthetic Form 16 rejected: ${message}`);
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 300) {
    invalid(`${field} must be non-empty text`);
  }
  return value.trim();
}

function requireAmount(value: unknown, field: string): string {
  const text = requireText(value, field);
  if (!AMOUNT.test(text)) invalid(`${field} must be a non-negative decimal string`);
  return text;
}

function parseSynthetic(bytes: Buffer): SyntheticForm16 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    invalid('input is not JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    invalid('input must be a JSON object');
  }
  const value = parsed as Record<string, unknown>;
  if (value.synthetic !== true) {
    invalid('the synthetic fixture marker is required; real Form 16 extraction is not implemented');
  }
  if (value.documentType !== 'FORM_16') invalid('documentType must be FORM_16');
  const employer = value.employer as Record<string, unknown> | undefined;
  const employee = value.employee as Record<string, unknown> | undefined;
  const salary = value.salary as Record<string, unknown> | undefined;
  const tds = value.tds as Record<string, unknown> | undefined;
  if (!employer || !employee || !salary || !tds)
    invalid('employer, employee, salary and tds are required');

  return {
    synthetic: true,
    documentType: 'FORM_16',
    employer: {
      name: requireText(employer.name, 'employer.name'),
      tan: requireText(employer.tan, 'employer.tan'),
    },
    employee: {
      name: requireText(employee.name, 'employee.name'),
      syntheticIdentifier: requireText(
        employee.syntheticIdentifier,
        'employee.syntheticIdentifier',
      ),
      assessmentYear: requireText(employee.assessmentYear, 'employee.assessmentYear'),
    },
    salary: {
      gross: requireAmount(salary.gross, 'salary.gross'),
      exemptAllowances: requireAmount(salary.exemptAllowances, 'salary.exemptAllowances'),
      taxable: requireAmount(salary.taxable, 'salary.taxable'),
    },
    tds: {
      deducted: requireAmount(tds.deducted, 'tds.deducted'),
      deductor: requireText(tds.deductor, 'tds.deductor'),
    },
  };
}

function candidate(
  input: ExtractionInput,
  factCode: string,
  value: string,
  pointer: string,
): CandidateFact {
  return {
    factCode,
    value,
    confidence: 0.99,
    provenance: {
      sourceDocumentId: input.sourceDocumentId,
      locator: { jsonPointer: pointer, excerpt: `${factCode}=${value}` },
    },
  };
}

/**
 * Deterministic parser for the synthetic Form 16 fixture used to prove the
 * workflow. It refuses any input without the `synthetic: true` marker; it is
 * not a production Form 16/PDF extractor and must not be represented as one.
 */
export class SyntheticForm16Extractor implements DocumentExtractor {
  readonly descriptor = Object.freeze({
    extractorCode: SYNTHETIC_FORM16_CODE,
    parserVersion: SYNTHETIC_FORM16_VERSION,
    documentFamily: 'FORM_16',
    formats: ['JSON'] as const,
    limitations: Object.freeze([
      'Synthetic JSON fixtures only; real Form 16 PDFs are rejected',
      'No OCR, signature validation or employer identity verification',
      'Facts are proposals until a reviewer confirms them',
    ]),
  });

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    if (input.format !== 'JSON') {
      return {
        status: 'FAILED',
        candidates: [],
        warnings: ['The synthetic Form 16 extractor accepts JSON fixtures only'],
      };
    }
    const form = parseSynthetic(input.content);
    return {
      status: 'COMPLETED',
      candidates: Object.freeze([
        candidate(input, 'EMPLOYER_NAME', form.employer.name, '/employer/name'),
        candidate(input, 'EMPLOYER_TAN', form.employer.tan, '/employer/tan'),
        candidate(input, 'EMPLOYEE_NAME', form.employee.name, '/employee/name'),
        candidate(
          input,
          'EMPLOYEE_SYNTHETIC_ID',
          form.employee.syntheticIdentifier,
          '/employee/syntheticIdentifier',
        ),
        candidate(
          input,
          'ASSESSMENT_YEAR',
          form.employee.assessmentYear,
          '/employee/assessmentYear',
        ),
        candidate(input, 'SALARY_GROSS', form.salary.gross, '/salary/gross'),
        candidate(
          input,
          'SALARY_EXEMPT_ALLOWANCES',
          form.salary.exemptAllowances,
          '/salary/exemptAllowances',
        ),
        candidate(input, 'SALARY_TAXABLE', form.salary.taxable, '/salary/taxable'),
        candidate(input, 'TDS_DEDUCTED', form.tds.deducted, '/tds/deducted'),
        candidate(input, 'TDS_DEDUCTOR', form.tds.deductor, '/tds/deductor'),
      ]),
      warnings: Object.freeze([
        'Synthetic fixture: values are illustrative and are not a real Form 16 or a tax computation',
      ]),
    };
  }
}

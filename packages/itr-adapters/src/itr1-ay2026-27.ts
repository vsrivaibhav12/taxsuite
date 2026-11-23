import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney } from '@taxsuite/tax-engine';

/**
 * ITR-1 (AY 2026-27, income FY 2025-26, Income-tax Act 1961) draft mapper.
 *
 * Status: CANDIDATE MAPPING. The mapping intent has not passed Gate A (CA
 * approval of the field subset), the schema release has not passed Gate B, and
 * the only rule release in existence is the non-statutory engineering one.
 * Output is therefore a review draft and must never be exported or filed.
 *
 * Principles (R2, R5, R6):
 *  - Nothing is invented. A schema field with no source in the case or the
 *    computation is left out and reported as a gap; the pinned schema's own
 *    `required` rules then surface it at validation time.
 *  - No statutory rounding is applied. The form wants whole rupees; a value
 *    with paise is left out and reported as ROUNDING_POLICY_REQUIRED until an
 *    approved rounding policy exists (s.288A/288B sources are unarchived).
 *  - Pure and deterministic: no clock, network or filesystem access.
 */
export const ITR1_AY2026_27_ADAPTER_VERSION = '0.1.0-candidate';

export type MappingStatus =
  /** Written to the payload from a single computed or recorded value. */
  | 'MAPPED_DIRECT'
  /** Written to the payload from arithmetic over several computed values. */
  | 'MAPPED_DERIVED'
  /** A source exists but the value has paise and no rounding policy is approved. */
  | 'ROUNDING_POLICY_REQUIRED'
  /** A source exists but is not trustworthy (interest unverified, credits unreconciled). */
  | 'SOURCE_NOT_ASSERTED'
  /** No source exists in the case model; the preparer must supply it. */
  | 'NO_SOURCE';

export interface MappingEntry {
  /** JSON pointer into the ITR-1 payload. */
  path: string;
  status: MappingStatus;
  /** Where the value came from (trace line, computation field, schema constant). */
  source: string;
  note?: string;
}

export interface Itr1DraftResult {
  adapterVersion: string;
  formCode: 'ITR-1';
  assessmentYear: '2026-27';
  payload: Record<string, unknown>;
  mapping: MappingEntry[];
  /** True while the draft rests on a preview run or the engineering release. */
  engineeringOnly: boolean;
}

export interface Itr1DraftInput {
  input: TaxCaseInput;
  computation: TaxComputationOutput;
  /** Whether the run's rule release is the non-statutory engineering release. */
  engineeringRelease: boolean;
}

type Json = Record<string, unknown>;

class DraftBuilder {
  readonly payload: Json = {};
  readonly mapping: MappingEntry[] = [];

  set(path: string, value: unknown, status: MappingStatus, source: string, note?: string): void {
    const keys = path.split('/').filter(Boolean);
    let cursor: Json = this.payload;
    for (const key of keys.slice(0, -1)) {
      const next = cursor[key];
      if (typeof next === 'object' && next !== null) {
        cursor = next as Json;
      } else {
        const created: Json = {};
        cursor[key] = created;
        cursor = created;
      }
    }
    const leaf = keys[keys.length - 1];
    if (leaf === undefined) throw new Error('A mapping path must name a property');
    cursor[leaf] = value;
    this.mapping.push({ path, status, source, ...(note ? { note } : {}) });
  }

  gap(
    path: string,
    status: Exclude<MappingStatus, 'MAPPED_DIRECT' | 'MAPPED_DERIVED'>,
    source: string,
    note?: string,
  ): void {
    this.mapping.push({ path, status, source, ...(note ? { note } : {}) });
  }

  /** Whole-rupee amount, or a recorded gap when the value carries paise. */
  amount(path: string, value: string | undefined, source: string, derived = false): void {
    if (value === undefined) {
      this.gap(path, 'SOURCE_NOT_ASSERTED', source, 'The computation did not assert this value');
      return;
    }
    const decimal = parseMoney(value);
    if (!decimal.isInteger()) {
      this.gap(
        path,
        'ROUNDING_POLICY_REQUIRED',
        source,
        `${formatDecimal(decimal)} has paise; no approved rounding policy exists to convert it to whole rupees`,
      );
      return;
    }
    this.set(path, decimal.toNumber(), derived ? 'MAPPED_DERIVED' : 'MAPPED_DIRECT', source);
  }
}

function traceAmount(computation: TaxComputationOutput, lineCode: string): string | undefined {
  return computation.trace.find((line) => line.lineCode === lineCode)?.amount;
}

const TAX_PAID_TYPES = {
  ADVANCE_TAX: 'AdvanceTax',
  TDS: 'TDS',
  TCS: 'TCS',
  SELF_ASSESSMENT_TAX: 'SelfAssessmentTax',
} as const;

/**
 * Builds the review draft. The caller validates it against the pinned schema;
 * structural errors on the paths listed as NO_SOURCE are expected and are the
 * work list for completing the case, not defects of the mapper.
 */
export function buildItr1Ay2026_27Draft(request: Itr1DraftInput): Itr1DraftResult {
  const { input, computation } = request;
  const b = new DraftBuilder();
  const base = '/ITR/ITR1';

  // Constants fixed by the pinned schema, not by the case.
  b.set(`${base}/Form_ITR1/FormName`, 'ITR-1', 'MAPPED_DIRECT', 'schema constant (pattern ITR-1)');
  b.set(
    `${base}/Form_ITR1/AssessmentYear`,
    '2026',
    'MAPPED_DIRECT',
    'schema constant (pattern 2026)',
  );
  b.set(
    `${base}/Form_ITR1/SchemaVer`,
    'Ver1.0',
    'MAPPED_DIRECT',
    'schema constant (pattern Ver1.0)',
  );
  b.set(`${base}/Form_ITR1/FormVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant (pattern Ver1.0)');
  b.gap(
    `${base}/CreationInfo`,
    'NO_SOURCE',
    'software identity',
    'SWCreatedBy / JSONCreatedBy are department-issued software IDs; the product has none',
  );
  b.gap(
    `${base}/PersonalInfo`,
    'NO_SOURCE',
    'client profile',
    'PAN, name, DOB and address are protected client data; the adapter is not given them in this release',
  );
  b.gap(
    `${base}/Verification`,
    'NO_SOURCE',
    'verification',
    'Declaration, capacity and place are supplied at filing, by the assessee',
  );
  b.gap(
    `${base}/Refund/BankAccountDtls`,
    'NO_SOURCE',
    'bank details',
    'Bank accounts are not held in the case model',
  );

  // Regime election: ITR-1 asks whether the assessee opts out of the new regime.
  if (computation.selectedRegimeCode === 'OLD') {
    b.set(
      `${base}/FilingStatus/OptOutNewTaxRegime`,
      'Y',
      'MAPPED_DERIVED',
      'selectedRegimeCode=OLD',
    );
  } else if (computation.selectedRegimeCode === 'NEW') {
    b.set(
      `${base}/FilingStatus/OptOutNewTaxRegime`,
      'N',
      'MAPPED_DERIVED',
      'selectedRegimeCode=NEW',
    );
  } else {
    b.gap(`${base}/FilingStatus/OptOutNewTaxRegime`, 'SOURCE_NOT_ASSERTED', 'selectedRegimeCode');
  }
  b.gap(
    `${base}/FilingStatus/ReturnFileSec`,
    'NO_SOURCE',
    'case purpose',
    'Return-filing section depends on due date and purpose; not mapped without CA approval',
  );

  // Income and deductions.
  const inc = `${base}/ITR1_IncomeDeductions`;
  b.amount(`${inc}/GrossSalary`, traceAmount(computation, 'SALARY.GROSS'), 'trace SALARY.GROSS');
  b.amount(`${inc}/IncomeFromSal`, computation.incomeByHead.SALARY, 'incomeByHead.SALARY');
  b.amount(
    `${inc}/IncomeOthSrc`,
    computation.incomeByHead.OTHER_SOURCES,
    'incomeByHead.OTHER_SOURCES',
  );
  b.amount(`${inc}/GrossTotIncome`, computation.grossTotalIncome, 'grossTotalIncome');
  b.amount(
    `${inc}/DeductUndChapVIA/TotalChapVIADeductions`,
    computation.deductionsAllowed,
    'deductionsAllowed',
  );
  b.amount(`${inc}/TotalIncome`, computation.totalIncome, 'totalIncome');
  b.gap(
    `${inc}/NetSalary`,
    'NO_SOURCE',
    'salary exemptions',
    'Section 10 exemptions are record-only in the engine, so net salary is not asserted',
  );
  b.gap(
    `${inc}/DeductionUs16`,
    'NO_SOURCE',
    'trace SALARY.STANDARD_DEDUCTION + SALARY.PROFESSIONAL_TAX',
    'Composition of the s.16 deduction awaits CA mapping approval (Gate A)',
  );
  b.gap(
    `${inc}/DeductUndChapVIA`,
    'NO_SOURCE',
    'per-section allowed amounts',
    'The engine publishes a total, not allowed amounts per section',
  );

  // Tax computation.
  const tax = `${base}/ITR1_TaxComputation`;
  b.amount(`${tax}/Rebate87A`, computation.rebate, 'rebate');
  b.amount(`${tax}/EducationCess`, computation.cess, 'cess');
  b.amount(
    `${tax}/TotalTaxPayable`,
    formatDecimal(
      parseMoney(computation.normalRateTax).plus(parseMoney(computation.specialRateTax)),
    ),
    'normalRateTax + specialRateTax',
    true,
  );
  b.gap(
    `${tax}/GrossTaxLiability`,
    'SOURCE_NOT_ASSERTED',
    'grossTaxLiability',
    'The engine figure includes interest; the form field excludes it, so it is not copied across',
  );
  b.gap(`${tax}/Section89`, 'NO_SOURCE', 'relief under section 89', 'Not modelled');
  if (computation.interest.status === 'COMPUTED') {
    // Component codes are defined by the rule release; match on the cited provision.
    for (const [provision, field] of [
      ['234A', 'IntrstPayUs234A'],
      ['234B', 'IntrstPayUs234B'],
      ['234C', 'IntrstPayUs234C'],
    ] as const) {
      const component = computation.interest.components.find((item) =>
        item.legalProvision?.includes(provision),
      );
      b.amount(
        `${tax}/IntrstPay/${field}`,
        component?.amount,
        `interest component citing ${provision}`,
      );
    }
  } else {
    b.gap(
      `${tax}/IntrstPay`,
      'SOURCE_NOT_ASSERTED',
      'interest',
      `Interest status is ${computation.interest.status}; a missing interest amount is never written as zero`,
    );
  }

  // Taxes paid, only when every credit is one of the four ITR-1 heads and the
  // per-head totals agree with what the engine applied.
  const paid = `${base}/TaxPaid/TaxesPaid`;
  const totals = new Map<string, ReturnType<typeof parseMoney>>();
  let unsupportedCredit = false;
  for (const credit of input.credits) {
    const field = TAX_PAID_TYPES[credit.creditType as keyof typeof TAX_PAID_TYPES];
    if (!field) {
      unsupportedCredit = true;
      continue;
    }
    totals.set(
      field,
      (totals.get(field) ?? parseMoney('0')).plus(parseMoney(credit.amountClaimed)),
    );
  }
  const allowed = computation.taxCreditsAllowed;
  if (unsupportedCredit || allowed === undefined) {
    b.gap(
      paid,
      'SOURCE_NOT_ASSERTED',
      'credits',
      unsupportedCredit
        ? 'A credit type has no ITR-1 head'
        : 'The engine did not assert credits allowed',
    );
  } else {
    let sum = parseMoney('0');
    for (const field of Object.values(TAX_PAID_TYPES)) {
      const amount = totals.get(field) ?? parseMoney('0');
      sum = sum.plus(amount);
      b.amount(`${paid}/${field}`, formatDecimal(amount), `sum of ${field} credits claimed`, true);
    }
    if (formatDecimal(sum) !== allowed) {
      b.gap(
        `${paid}/TotalTaxesPaid`,
        'SOURCE_NOT_ASSERTED',
        'credits',
        `Claimed ${formatDecimal(sum)} differs from allowed ${allowed}; the difference is for the reviewer`,
      );
    } else {
      b.amount(`${paid}/TotalTaxesPaid`, allowed, 'taxCreditsAllowed');
    }
  }

  // Payable or refund.
  if (computation.netPayableOrRefund === undefined) {
    b.gap(
      `${base}/TaxPaid/BalTaxPayable`,
      'SOURCE_NOT_ASSERTED',
      'netPayableOrRefund',
      'Not asserted while interest is unverified',
    );
    b.gap(
      `${base}/Refund/RefundDue`,
      'SOURCE_NOT_ASSERTED',
      'netPayableOrRefund',
      'Not asserted while interest is unverified',
    );
  } else {
    const net = parseMoney(computation.netPayableOrRefund);
    const zero = parseMoney('0');
    b.amount(
      `${base}/TaxPaid/BalTaxPayable`,
      formatDecimal(net.greaterThan(zero) ? net : zero),
      'netPayableOrRefund (positive part)',
      true,
    );
    b.amount(
      `${base}/Refund/RefundDue`,
      formatDecimal(net.lessThan(zero) ? net.negated() : zero),
      'netPayableOrRefund (negative part, sign reversed)',
      true,
    );
  }

  return {
    adapterVersion: ITR1_AY2026_27_ADAPTER_VERSION,
    formCode: 'ITR-1',
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly: request.engineeringRelease || computation.computationMode === 'PREVIEW',
  };
}

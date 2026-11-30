import type { IncomeItem } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

export interface ExemptionResult {
  /** Exempt amount that may be deducted from gross salary. */
  exemptAmount: Decimal;
  /** Taxable residue (gross - exempt). */
  taxableAmount: Decimal;
  method: string;
  legalProvision: string;
  explanation: string;
}

export type SalaryExemptionType =
  'HRA' | 'LTA' | 'GRATUITY' | 'COMMUTED_PENSION' | 'LEAVE_ENCASHMENT' | 'RETRENCHMENT' | 'VRS';

const SUPPORTED_EXEMPTION_TYPES: Set<string> = new Set([
  'HRA',
  'LTA',
  'GRATUITY',
  'COMMUTED_PENSION',
  'LEAVE_ENCASHMENT',
  'RETRENCHMENT',
  'VRS',
]);

const ASSUMPTION_TAG = 'ASSUMPTION_OWNER_UNVERIFIED';

function detailString(item: IncomeItem, field: string): string | undefined {
  const value = item.details[field];
  return typeof value === 'string' ? value.trim() : undefined;
}

function detailBoolean(item: IncomeItem, field: string): boolean {
  return item.details[field] === true;
}

function detailMoney(item: IncomeItem, field: string, issues: IssueCollector): Decimal {
  const raw = detailString(item, field);
  return raw === undefined
    ? parseMoney('0')
    : safeMoney(raw, `incomeItems[${item.id}].details.${field}`, issues);
}

function detailInteger(item: IncomeItem, field: string): number {
  const raw = item.details[field];
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) return raw;
  if (typeof raw === 'string') {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0) return parsed;
  }
  return 0;
}

function decimalMin(left: Decimal, right: Decimal): Decimal {
  return left.lessThan(right) ? left : right;
}

function decimalMax(left: Decimal, right: Decimal): Decimal {
  return left.greaterThan(right) ? left : right;
}

/**
 * Computes the approved exemption for a single salary income item.
 *
 * STATUS: OWNER-UNVERIFIED. The formulas below are engineering candidates
 * derived from the commonly cited text of ss.10(5), 10(10), 10(10A), 10(10AA),
 * 10(10B), 10(10C), 10(13A) and Rules 2A/2B. Primary source bytes for the
 * Income-tax Act, 1961 and the Income-tax Rules, 1962 are not archived for AY
 * 2026-27, so every threshold and limit is tagged ASSUMPTION_OWNER_UNVERIFIED
 * and must be reviewed before release.
 */
export function computeSalaryExemption(args: {
  item: IncomeItem;
  regime: string;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): ExemptionResult {
  const { item, regime, reader, trace, issues } = args;
  const gross = safeMoney(item.grossAmount, `incomeItems[${item.id}].grossAmount`, issues);
  const type = detailString(item, 'exemptionType')?.toUpperCase();

  if (!type || !SUPPORTED_EXEMPTION_TYPES.has(type)) {
    if (type) {
      issues.blocker(
        'SALARY_EXEMPTION_UNSUPPORTED',
        `salary item ${item.id} declares exemption type ${type}; no approved rule is in the release`,
        `incomeItems[${item.id}].details.exemptionType`,
      );
    }
    return {
      exemptAmount: parseMoney('0'),
      taxableAmount: gross,
      method: 'no supported salary exemption declared',
      legalProvision: 'Section 15',
      explanation: 'No approved salary exemption applies; gross salary is fully taxable.',
    };
  }

  let result: ExemptionResult;
  switch (type) {
    case 'HRA':
      result = computeHra(item, gross, regime, reader, issues);
      break;
    case 'LTA':
      result = computeLta(item, gross, regime, reader, issues);
      break;
    case 'GRATUITY':
      result = computeGratuity(item, gross, reader, issues);
      break;
    case 'COMMUTED_PENSION':
      result = computeCommutedPension(item, gross, reader, issues);
      break;
    case 'LEAVE_ENCASHMENT':
      result = computeLeaveEncashment(item, gross, reader, issues);
      break;
    case 'RETRENCHMENT':
      result = computeRetrenchment(item, gross, reader, issues);
      break;
    case 'VRS':
      result = computeVrs(item, gross, reader, issues);
      break;
    default:
      result = {
        exemptAmount: parseMoney('0'),
        taxableAmount: gross,
        method: 'unsupported exemption type',
        legalProvision: 'Section 15',
        explanation: 'No approved salary exemption applies.',
      };
  }

  trace.add({
    lineCode: `SALARY.EXEMPTION.${type}`,
    label: `${type} exemption`,
    amount: formatDecimal(result.exemptAmount),
    method: result.method,
    legalProvision: result.legalProvision,
    sourceFactIds: [item.id],
    explanation: `${result.explanation} [${ASSUMPTION_TAG}]`,
  });

  return result;
}

function computeHra(
  item: IncomeItem,
  gross: Decimal,
  regime: string,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  if (regime === 'NEW') {
    issues.warning(
      'HRA_NOT_ALLOWED_NEW_REGIME',
      `HRA exemption is not available in the new regime; the claim was ignored`,
      `incomeItems[${item.id}].details.exemptionType`,
    );
    return {
      exemptAmount: parseMoney('0'),
      taxableAmount: gross,
      method: 'excluded in new regime',
      legalProvision: 'Section 10(13A) read with section 115BAC(2)',
      explanation: 'HRA exemption is not allowed under the new tax regime.',
    };
  }

  const hraReceived = detailMoney(item, 'hraReceived', issues);
  const rentPaid = detailMoney(item, 'rentPaid', issues);
  const basicSalary = detailMoney(item, 'basicSalary', issues);
  const da = detailMoney(item, 'dearnessAllowance', issues);
  const metro = detailBoolean(item, 'metroCity');
  const salaryForHra = basicSalary.plus(da);
  const percentCap = metro
    ? parseMoney(reader.decimal('SALARY.HRA.METRO_PERCENT'))
    : parseMoney(reader.decimal('SALARY.HRA.NON_METRO_PERCENT'));
  const fractionCap = salaryForHra.times(percentCap);
  const rentExcess = decimalMax(rentPaid.minus(salaryForHra.times('0.10')), parseMoney('0'));
  const exempt = decimalMin(decimalMin(hraReceived, rentExcess), fractionCap);

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: 'min(HRA received, rent paid - 10% salary, metro/non-metro % of salary)',
    legalProvision: 'Section 10(13A) read with Rule 2A',
    explanation: `HRA ${formatDecimal(hraReceived)}, rent ${formatDecimal(rentPaid)}, salary ${formatDecimal(salaryForHra)}, ${metro ? 'metro' : 'non-metro'}; exempt ${formatDecimal(exempt)}.`,
  };
}

function computeLta(
  item: IncomeItem,
  gross: Decimal,
  regime: string,
  _reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  if (regime === 'NEW') {
    issues.warning(
      'LTA_NOT_ALLOWED_NEW_REGIME',
      `LTA exemption is not available in the new regime; the claim was ignored`,
      `incomeItems[${item.id}].details.exemptionType`,
    );
    return {
      exemptAmount: parseMoney('0'),
      taxableAmount: gross,
      method: 'excluded in new regime',
      legalProvision: 'Section 10(5) read with section 115BAC(2)',
      explanation: 'LTA exemption is not allowed under the new tax regime.',
    };
  }

  const travelExpenditure = detailMoney(item, 'travelExpenditure', issues);
  const ltaReceived = detailMoney(item, 'ltaReceived', issues);
  const exempt = decimalMin(travelExpenditure, ltaReceived);

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: 'min(actual travel expenditure, LTA received)',
    legalProvision: 'Section 10(5) read with Rule 2B',
    explanation: `LTA received ${formatDecimal(ltaReceived)}, travel expenditure ${formatDecimal(travelExpenditure)}; exempt ${formatDecimal(exempt)}.`,
  };
}

function computeGratuity(
  item: IncomeItem,
  gross: Decimal,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  const received = detailMoney(item, 'gratuityReceived', issues);
  const covered = detailBoolean(item, 'coveredByGratuityAct');
  const serviceYears = detailInteger(item, 'completedYearsOfService');
  const cap = parseMoney(reader.decimal('SALARY.GRATUITY.CAP'));
  let exempt: Decimal;

  if (covered) {
    const lastDrawn = detailMoney(item, 'lastDrawnSalary', issues);
    const statutory = lastDrawn.times(15).dividedBy(26).times(serviceYears);
    exempt = decimalMin(decimalMin(received, statutory), cap);
  } else {
    const avgSalary = detailMoney(item, 'averageSalary', issues);
    const halfMonth = avgSalary.times(0.5).times(serviceYears);
    exempt = decimalMin(decimalMin(received, halfMonth), cap);
  }

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: covered
      ? 'min(received, 15/26 x last drawn salary x years, cap)'
      : 'min(received, 1/2 x average salary x years, cap)',
    legalProvision: 'Section 10(10)',
    explanation: `Gratuity received ${formatDecimal(received)}, ${covered ? 'covered' : 'not covered'} by Act, ${serviceYears} year(s); exempt ${formatDecimal(exempt)}.`,
  };
}

function computeCommutedPension(
  item: IncomeItem,
  gross: Decimal,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  const commuted = detailMoney(item, 'commutedPensionReceived', issues);
  const govt = detailBoolean(item, 'governmentEmployee');
  const gratuityReceived = detailBoolean(item, 'gratuityReceived');
  let exempt: Decimal;

  if (govt) {
    // Fully exempt, with no cap.
    exempt = commuted;
  } else {
    // One-third (gratuity received) or one-half of the full value of the pension, which is what
    // the commuted part would be if all of it were commuted; never more than what was received.
    const fullValue = detailMoney(item, 'fullCommutableValue', issues);
    const basis = fullValue.greaterThan(0) ? fullValue : commuted;
    if (!fullValue.greaterThan(0)) {
      issues.warning(
        'COMMUTED_PENSION_FULL_VALUE_MISSING',
        'The full commutable value of the pension was not supplied; the commuted amount received was used instead, which understates the exemption when only part of the pension was commuted',
        `incomeItems[${item.id}].details.fullCommutableValue`,
      );
    }
    const fraction = gratuityReceived ? parseMoney('1').dividedBy(3) : parseMoney('0.5');
    exempt = decimalMin(basis.times(fraction), commuted);
    const cap = parseMoney(reader.decimal('SALARY.COMMUTED_PENSION.CAP'));
    exempt = decimalMin(exempt, cap);
  }

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: govt
      ? 'fully exempt for government employees'
      : `${gratuityReceived ? 'one-third' : 'one-half'} of commuted pension`,
    legalProvision: 'Section 10(10A)',
    explanation: `Commuted pension ${formatDecimal(commuted)}, ${govt ? 'government employee' : 'non-government'}, gratuity ${gratuityReceived ? 'received' : 'not received'}; exempt ${formatDecimal(exempt)}.`,
  };
}

function computeLeaveEncashment(
  item: IncomeItem,
  gross: Decimal,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  const received = detailMoney(item, 'leaveEncashmentReceived', issues);
  const govt = detailBoolean(item, 'governmentEmployee');
  if (govt) {
    return {
      exemptAmount: received.isNegative() ? parseMoney('0') : received,
      taxableAmount: gross.minus(received).isNegative() ? parseMoney('0') : gross.minus(received),
      method: 'fully exempt for government employees',
      legalProvision: 'Section 10(10AA)',
      explanation: 'Leave encashment at retirement is fully exempt for government employees.',
    };
  }

  const avgSalary = detailMoney(item, 'averageSalary', issues);
  const earnedLeaveDays = detailInteger(item, 'earnedLeaveDays');
  const statutory = avgSalary.times(earnedLeaveDays).dividedBy(30);
  const cap = parseMoney(reader.decimal('SALARY.LEAVE_ENCASHMENT.CAP'));
  // s.10(10AA)(ii): also no more than ten months' average salary.
  const tenMonths = avgSalary.times(10);
  const exempt = decimalMin(decimalMin(decimalMin(received, statutory), tenMonths), cap);

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: 'min(received, average salary x earned leave days / 30, 10 x average salary, cap)',
    legalProvision: 'Section 10(10AA)',
    explanation: `Leave encashment ${formatDecimal(received)}, ${earnedLeaveDays} day(s), average salary ${formatDecimal(avgSalary)}; exempt ${formatDecimal(exempt)}.`,
  };
}

function computeRetrenchment(
  item: IncomeItem,
  gross: Decimal,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  const received = detailMoney(item, 'retrenchmentCompensationReceived', issues);
  const cap = parseMoney(reader.decimal('SALARY.RETRENCHMENT.CAP'));
  const exempt = decimalMin(received, cap);

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: 'min(received, statutory cap)',
    legalProvision: 'Section 10(10B)',
    explanation: `Retrenchment compensation ${formatDecimal(received)}; exempt ${formatDecimal(exempt)}.`,
  };
}

function computeVrs(
  item: IncomeItem,
  gross: Decimal,
  reader: RuleParameterReader,
  issues: IssueCollector,
): ExemptionResult {
  const received = detailMoney(item, 'vrsCompensationReceived', issues);
  const cap = parseMoney(reader.decimal('SALARY.VRS.CAP'));
  const exempt = decimalMin(received, cap);

  return {
    exemptAmount: exempt.isNegative() ? parseMoney('0') : exempt,
    taxableAmount: gross.minus(exempt).isNegative() ? parseMoney('0') : gross.minus(exempt),
    method: 'min(received, statutory cap)',
    legalProvision: 'Section 10(10C)',
    explanation: `VRS compensation ${formatDecimal(received)}; exempt ${formatDecimal(exempt)}.`,
  };
}

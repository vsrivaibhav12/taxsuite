import type { IncomeItem, TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { computeSalaryExemption } from './salary-exemptions';

/** Money parsing at the input boundary: invalid data blocks instead of defaulting silently. */
export function safeMoney(
  value: string | undefined,
  field: string,
  issues: IssueCollector,
): Decimal {
  try {
    return parseMoney(value ?? '0', field);
  } catch (error) {
    issues.blocker('INVALID_INPUT_AMOUNT', (error as Error).message, field);
    return parseMoney('0');
  }
}

export function taxableAmount(item: IncomeItem, issues: IssueCollector): Decimal {
  const gross = safeMoney(item.grossAmount, `incomeItems[${item.id}].grossAmount`, issues);
  const exempt = safeMoney(item.exemptAmount, `incomeItems[${item.id}].exemptAmount`, issues);
  const taxable =
    item.taxableAmount === undefined
      ? gross.minus(exempt)
      : safeMoney(item.taxableAmount, `incomeItems[${item.id}].taxableAmount`, issues);
  if (taxable.isNegative()) {
    issues.blocker(
      'NEGATIVE_TAXABLE_INCOME',
      `income item ${item.id} has negative taxable income ${formatDecimal(taxable)}`,
      `incomeItems[${item.id}]`,
    );
  }
  return taxable;
}

export interface SalaryComputation {
  gross: Decimal;
  exemptions: Decimal;
  exemptionsByType: Record<string, Decimal>;
  standardDeduction: Decimal;
  professionalTax: Decimal;
  income: Decimal;
  sourceItemIds: UUID[];
}

/**
 * Section 16 deductions only: the standard deduction and professional tax.
 * Any salary exemption (for example HRA) must arrive through an approved rule;
 * an exempt amount on a salary item blocks the computation instead of being
 * silently netted off.
 */
export function computeSalaryIncome(args: {
  input: TaxCaseInput;
  regime: string;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): SalaryComputation {
  const { input, regime, reader, trace, issues } = args;
  const items = input.incomeItems.filter((item) => item.headCode === 'SALARY');

  let gross = parseMoney('0');
  let exemptions = parseMoney('0');
  const exemptionsByType: Record<string, Decimal> = {};
  let professionalTax = parseMoney('0');
  const sourceItemIds: UUID[] = [];

  for (const item of items) {
    sourceItemIds.push(item.id);
    const itemGross = safeMoney(item.grossAmount, `incomeItems[${item.id}].grossAmount`, issues);
    gross = gross.plus(itemGross);

    const hasExemptionType = typeof item.details['exemptionType'] === 'string';
    if (hasExemptionType) {
      const exemption = computeSalaryExemption({ item, regime, reader, trace, issues });
      exemptions = exemptions.plus(exemption.exemptAmount);
      const type = String(item.details['exemptionType']).toUpperCase();
      exemptionsByType[type] = (exemptionsByType[type] ?? parseMoney('0')).plus(
        exemption.exemptAmount,
      );
    } else if (safeMoney(item.exemptAmount, `incomeItems[${item.id}].exemptAmount`, issues).gt(0)) {
      issues.blocker(
        'SALARY_EXEMPTION_UNSUPPORTED',
        `salary item ${item.id} claims an exemption but has no supported exemptionType; the exemption is neither applied nor ignored`,
        `incomeItems[${item.id}]`,
      );
    }
    recordOnlyExemptions(item.id, item.details['exemptionClaims'], issues);
    const declaredTax = item.details['professionalTax'];
    if (declaredTax !== undefined) {
      if (typeof declaredTax !== 'string') {
        issues.blocker(
          'INVALID_INPUT_AMOUNT',
          `professionalTax on income item ${item.id} must be a decimal string`,
          `incomeItems[${item.id}].professionalTax`,
        );
      } else {
        professionalTax = professionalTax.plus(
          safeMoney(declaredTax, `incomeItems[${item.id}].professionalTax`, issues),
        );
      }
    }
  }

  const grossAfterExemptions = DecimalMaxZero(gross.minus(exemptions));

  const employerGroups = groupByEmployer(items, issues);

  trace.add({
    lineCode: 'SALARY.EMPLOYERS',
    label: 'Employer count',
    method: 'normalized employer identity from name and TAN',
    sourceFactIds: sourceItemIds,
    explanation:
      employerGroups.length === 0
        ? 'No salary employers.'
        : `${employerGroups.length} distinct employer(s) from ${items.length} salary item(s).`,
  });

  const standardDeductionParameter = `SALARY.STANDARD_DEDUCTION.${regime}`;
  const standardDeductionCap = reader.decimal(standardDeductionParameter);
  const standardDeduction = decimalMin(parseMoney(standardDeductionCap), grossAfterExemptions);
  if (standardDeductionCap.startsWith('-')) {
    issues.blocker(
      'INVALID_RULE_PARAMETER',
      `${standardDeductionParameter} must not be negative`,
      `/parameters/${standardDeductionParameter}`,
    );
  }

  // A release may set a per-regime cap (0 where the regime disallows the s.16(iii) deduction).
  const regimeCapCode = `SALARY.PROFESSIONAL_TAX_CAP.${regime}`;
  const professionalTaxCapCode = reader.has(regimeCapCode)
    ? regimeCapCode
    : 'SALARY.PROFESSIONAL_TAX_CAP';
  const professionalTaxCap = parseMoney(reader.decimal(professionalTaxCapCode));
  if (professionalTax.greaterThan(professionalTaxCap) && professionalTaxCap.isZero()) {
    professionalTax = professionalTaxCap;
  } else if (professionalTax.greaterThan(professionalTaxCap)) {
    issues.warning(
      'PROFESSIONAL_TAX_CAPPED',
      `professional tax ${formatDecimal(professionalTax)} exceeds the approved cap and was capped`,
    );
    professionalTax = professionalTaxCap;
  }

  const income = DecimalMaxZero(
    grossAfterExemptions.minus(standardDeduction).minus(professionalTax),
  );
  const citation = reader.citation(standardDeductionParameter);

  trace.add({
    lineCode: 'SALARY.GROSS',
    label: 'Gross salary',
    amount: formatDecimal(gross),
    method: 'sum of confirmed salary income items',
    sourceFactIds: sourceItemIds,
    explanation:
      items.length === 0
        ? 'No salary income items were confirmed for this case.'
        : `Sum of ${items.length} salary income item(s).`,
  });

  trace.add({
    lineCode: 'SALARY.EXEMPTIONS',
    label: 'Salary exemptions',
    amount: formatDecimal(exemptions),
    method: 'approved exemption rules applied per item',
    sourceFactIds: sourceItemIds,
    explanation: exemptions.isZero()
      ? 'No approved salary exemptions apply.'
      : `Approved exemptions total ${formatDecimal(exemptions)}; gross after exemptions ${formatDecimal(grossAfterExemptions)}.`,
  });

  trace.add({
    lineCode: 'SALARY.STANDARD_DEDUCTION',
    label: 'Standard deduction',
    amount: formatDecimal(standardDeduction),
    method: `min(gross salary after exemptions, ${standardDeductionParameter})`,
    legalProvision: citation?.legalProvision,
    ruleParameterCode: standardDeductionParameter,
    sourceFactIds: sourceItemIds,
    explanation: `Standard deduction allowed under the ${regime} regime, limited to gross salary after exemptions.`,
  });

  trace.add({
    lineCode: 'SALARY.PROFESSIONAL_TAX',
    label: 'Professional tax',
    amount: formatDecimal(professionalTax),
    method: 'sum of confirmed professional tax, capped by rule parameter',
    legalProvision: 'Section 16(iii)',
    ruleParameterCode: professionalTaxCapCode,
    sourceFactIds: sourceItemIds,
    explanation: 'Professional tax actually paid, limited to the approved cap.',
  });

  trace.add({
    lineCode: 'SALARY.INCOME',
    label: 'Income from salary',
    amount: formatDecimal(income),
    method: 'gross salary - exemptions - standard deduction - professional tax',
    legalProvision: 'Section 15 to section 17',
    sourceFactIds: sourceItemIds,
    explanation:
      'Salary head income after approved exemptions and the deductions permitted by section 16.',
  });

  return {
    gross,
    exemptions,
    exemptionsByType,
    standardDeduction,
    professionalTax,
    income,
    sourceItemIds,
  };
}

interface EmployerGroup {
  key: string;
  displayName: string;
  items: IncomeItem[];
}

function normalizeEmployerName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeTan(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

function employerKey(item: IncomeItem): string {
  const tan = normalizeTan(item.details['employerTan']);
  if (tan) return `tan:${tan}`;
  const name = normalizeEmployerName(item.details['employerName'] ?? item.sourceName);
  if (name) return `name:${name}`;
  return `item:${item.id}`;
}

function employerDisplayName(item: IncomeItem): string {
  return String(
    item.details['employerName'] ?? item.details['employerTan'] ?? item.sourceName ?? item.id,
  );
}

/**
 * Groups salary items by normalized employer identity and blocks duplicate entries
 * unless the preparer has confirmed they are separate employments.
 *
 * - Same name + same TAN = same employer (blocked unless confirmed separate).
 * - Same name + different TAN = different employers (different keys).
 * - No TAN + same name = ambiguous (blocked unless confirmed separate).
 */
function groupByEmployer(items: IncomeItem[], issues: IssueCollector): EmployerGroup[] {
  const groups = new Map<string, EmployerGroup>();
  for (const item of items) {
    const key = employerKey(item);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(key, { key, displayName: employerDisplayName(item), items: [item] });
    }
  }

  for (const group of groups.values()) {
    if (group.items.length > 1) {
      const allConfirmed = group.items.every(
        (item) => item.details['confirmedSeparateEmployment'] === true,
      );
      if (!allConfirmed) {
        issues.blocker(
          'DUPLICATE_EMPLOYER',
          `${group.items.length} salary items appear to be the same employer (${group.displayName}); confirm them as separate employments or remove the duplicate`,
          '/incomeItems',
        );
      }
    }
  }

  return [...groups.values()];
}

export function decimalMin(left: Decimal, right: Decimal): Decimal {
  return left.lessThan(right) ? left : right;
}

export function DecimalMaxZero(value: Decimal): Decimal {
  return value.isNegative() ? parseMoney('0') : value;
}

/**
 * Salary exemptions a preparer states are stored as typed claims on the item:
 * `{ label, claimedAmount, sourceReference, treatment: 'RECORD_ONLY',
 * computation: 'NOT_COMPUTED' }`. They never reduce taxable salary. A non-zero
 * claim blocks the run, in preview as well, so no result can silently include
 * or ignore an exemption that no approved rule supports.
 */
function recordOnlyExemptions(itemId: UUID, raw: unknown, issues: IssueCollector): void {
  if (raw === undefined) return;
  const path = `incomeItems[${itemId}].exemptionClaims`;
  if (!Array.isArray(raw)) {
    issues.blocker('INVALID_INPUT_AMOUNT', 'exemptionClaims must be an array', path);
    return;
  }
  let total = parseMoney('0');
  let count = 0;
  raw.forEach((entry, index) => {
    const claim = entry as Record<string, unknown> | null;
    if (claim === null || typeof claim !== 'object' || Array.isArray(claim)) {
      issues.blocker('INVALID_INPUT_AMOUNT', 'each exemption claim must be an object', path);
      return;
    }
    if (claim['treatment'] !== 'RECORD_ONLY' || claim['computation'] !== 'NOT_COMPUTED') {
      issues.blocker(
        'INVALID_INPUT_AMOUNT',
        'an exemption claim must be marked RECORD_ONLY and NOT_COMPUTED',
        `${path}[${index}]`,
      );
      return;
    }
    const amount = typeof claim['claimedAmount'] === 'string' ? claim['claimedAmount'] : '';
    const claimed = safeMoney(amount, `${path}[${index}].claimedAmount`, issues);
    if (claimed.gt(0)) {
      total = total.plus(claimed);
      count += 1;
    }
  });
  if (count > 0) {
    issues.blocker(
      'SALARY_EXEMPTION_CLAIM_RECORD_ONLY',
      `salary item ${itemId} records ${count} exemption claim(s) totalling ${formatDecimal(total)} as RECORD_ONLY / NOT_COMPUTED; no approved salary-exemption rule exists, so the claim is neither applied nor ignored`,
      path,
    );
  }
}

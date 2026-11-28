import type { TaxComputationOutput } from '@taxsuite/domain';
import { parseMoney } from '@taxsuite/tax-engine';

export interface InvariantViolation {
  invariantCode: string;
  message: string;
  regimeCode?: string;
  values?: Record<string, string>;
}

export interface InvariantResult {
  passed: boolean;
  violations: InvariantViolation[];
}

const REGIME_STANDARD_DEDUCTION_CAP: Record<string, string> = {
  OLD: '50000.00',
  NEW: '75000.00',
};

/**
 * Five structural invariants that every TaxSuite AY 2026-27 computation must
 * satisfy, independent of the itr-wala reference. They are sanity checks on
 * the engine, not assertions of tax-law correctness.
 */
export const DIFFERENTIAL_INVARIANTS = [
  {
    code: 'TOTAL_INCOME_NON_NEGATIVE',
    description: 'Total income is never negative in any computed regime.',
  },
  {
    code: 'TAX_BEFORE_INTEREST_NON_NEGATIVE',
    description: 'Tax before interest is never negative in any computed regime.',
  },
  {
    code: 'DEDUCTIONS_CAPPED_BY_GTI',
    description: 'Allowed deductions do not exceed gross total income in the selected regime.',
  },
  {
    code: 'STANDARD_DEDUCTION_CAPPED',
    description: 'Standard deduction is limited to gross salary and the released regime cap.',
  },
  {
    code: 'CESS_RATE',
    description: 'Cess equals 4% of (tax after rebate + surcharge) in the selected regime.',
  },
] as const;

export function checkDifferentialInvariants(output: TaxComputationOutput): InvariantResult {
  const violations: InvariantViolation[] = [];

  for (const entry of output.regimeComparison ?? []) {
    if (parseMoney(entry.totalIncome).isNegative()) {
      violations.push({
        invariantCode: 'TOTAL_INCOME_NON_NEGATIVE',
        message: `Regime ${entry.regimeCode} has negative total income ${entry.totalIncome}`,
        regimeCode: entry.regimeCode,
        values: { totalIncome: entry.totalIncome },
      });
    }
    if (parseMoney(entry.taxBeforeInterest).isNegative()) {
      violations.push({
        invariantCode: 'TAX_BEFORE_INTEREST_NON_NEGATIVE',
        message: `Regime ${entry.regimeCode} has negative tax before interest ${entry.taxBeforeInterest}`,
        regimeCode: entry.regimeCode,
        values: { taxBeforeInterest: entry.taxBeforeInterest },
      });
    }
  }

  const detail = output.selectedRegimeDetail;
  if (detail) {
    const deductions = parseMoney(output.deductionsAllowed);
    const gti = parseMoney(output.grossTotalIncome);
    if (deductions.greaterThan(gti)) {
      violations.push({
        invariantCode: 'DEDUCTIONS_CAPPED_BY_GTI',
        message: `Deductions ${output.deductionsAllowed} exceed gross total income ${output.grossTotalIncome}`,
        values: {
          deductionsAllowed: output.deductionsAllowed,
          grossTotalIncome: output.grossTotalIncome,
        },
      });
    }

    const standardDeduction = parseMoney(detail.standardDeduction);
    const salaryGross = parseMoney(detail.salaryGross);
    const cap = parseMoney(REGIME_STANDARD_DEDUCTION_CAP[output.selectedRegimeCode] ?? '0.00');
    if (standardDeduction.greaterThan(salaryGross)) {
      violations.push({
        invariantCode: 'STANDARD_DEDUCTION_CAPPED',
        message: `Standard deduction ${detail.standardDeduction} exceeds gross salary ${detail.salaryGross}`,
        values: { standardDeduction: detail.standardDeduction, salaryGross: detail.salaryGross },
      });
    }
    if (standardDeduction.greaterThan(cap)) {
      violations.push({
        invariantCode: 'STANDARD_DEDUCTION_CAPPED',
        message: `Standard deduction ${detail.standardDeduction} exceeds regime cap ${cap.toFixed(2)}`,
        values: { standardDeduction: detail.standardDeduction, cap: cap.toFixed(2) },
      });
    }

    const normalTax = parseMoney(output.normalRateTax);
    const specialTax = parseMoney(output.specialRateTax);
    const rebate = parseMoney(output.rebate);
    const surcharge = parseMoney(output.surcharge);
    const cess = parseMoney(output.cess);
    const expectedCess = normalTax.plus(specialTax).minus(rebate).plus(surcharge).times('0.04');
    // Money is reported to the paisa, so a third decimal in the unrounded figure is not a violation.
    if (cess.minus(expectedCess).abs().greaterThan('0.01')) {
      violations.push({
        invariantCode: 'CESS_RATE',
        message: `Cess ${output.cess} does not equal 4% of tax after rebate plus surcharge (${expectedCess.toFixed(2)})`,
        values: {
          cess: output.cess,
          normalRateTax: output.normalRateTax,
          specialRateTax: output.specialRateTax,
          rebate: output.rebate,
          surcharge: output.surcharge,
        },
      });
    }
  }

  return { passed: violations.length === 0, violations };
}

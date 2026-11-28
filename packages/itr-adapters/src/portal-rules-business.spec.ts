import { describe, expect, it } from 'vitest';
import { BusinessRuleSet } from '@taxsuite/validation';
import {
  PORTAL_ARITHMETIC_BUSINESS_RULE,
  ITR1_VALIDATION_RULES_RELEASE,
} from './portal-rules-business';

function validItr1Payload() {
  return {
    ITR: {
      ITR1: {
        ITR1_IncomeDeductions: {
          GrossSalary: 1000000,
          NetSalary: 1000000,
          IncomeFromSal: 950000,
          DeductionUs16: 50000,
          DeductionUs16ia: 50000,
          EntertainmentAlw16ii: 0,
          ProfessionalTaxUs16iii: 0,
          TotalIncome: 900000,
          GrossTotIncome: 900000,
          DeductUndChapVIA: {
            TotalChapVIADeductions: 0,
          },
        },
        ITR1_TaxComputation: {
          TotalTaxPayable: 0,
        },
        TaxPaid: {
          TaxesPaid: {
            AdvanceTax: 0,
            TDS: 0,
            TCS: 0,
            SelfAssessmentTax: 0,
            TotalTaxesPaid: 0,
          },
        },
        Refund: {
          RefundDue: 0,
        },
        FilingStatus: {
          OptOutNewTaxRegime: 'Y',
        },
      },
    },
  };
}

describe('PORTAL_ARITHMETIC_BUSINESS_RULE', () => {
  it('reports no issues for a valid ITR-1 arithmetic payload', () => {
    const set = new BusinessRuleSet([PORTAL_ARITHMETIC_BUSINESS_RULE]);
    const result = set.run(validItr1Payload(), {
      formCode: 'ITR-1',
      assessmentYear: 'AY 2026-27',
      schemaReleaseId: 'itr1-v1.1-candidate',
    });
    expect(result.passed).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it('reports an arithmetic violation when net salary does not equal gross less exempt', () => {
    const payload = validItr1Payload();
    (payload.ITR.ITR1 as Record<string, unknown>).ITR1_IncomeDeductions = {
      ...((payload.ITR.ITR1 as Record<string, unknown>).ITR1_IncomeDeductions as Record<
        string,
        unknown
      >),
      NetSalary: 900000,
    };
    const set = new BusinessRuleSet([PORTAL_ARITHMETIC_BUSINESS_RULE]);
    const result = set.run(payload, {
      formCode: 'ITR-1',
      assessmentYear: 'AY 2026-27',
      schemaReleaseId: 'itr1-v1.1-candidate',
    });
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'PORTAL_RULE_60')).toBe(true);
    expect(result.issues[0]?.source).toContain(ITR1_VALIDATION_RULES_RELEASE.releaseId);
  });

  it('uses the ITR-4 release when the context form is ITR-4', () => {
    const payload = {
      ITR: {
        ITR4: {
          IncomeDeductions: {
            GrossSalary: 1000000,
            NetSalary: 1000000,
            IncomeFromSal: 950000,
            DeductionUs16: 50000,
            DeductionUs16ia: 50000,
            TotalIncome: 900000,
            GrossTotIncome: 900000,
            DeductUndChapVIA: { TotalChapVIADeductions: 0 },
          },
          TaxComputation: { TotalTaxPayable: 0 },
          TaxPaid: {
            TaxesPaid: { AdvanceTax: 0, TDS: 0, TCS: 0, SelfAssessmentTax: 0, TotalTaxesPaid: 0 },
          },
          Refund: { RefundDue: 0 },
          FilingStatus: { F10IEACurrAYOldRegime: 'Y' },
        },
      },
    };
    const set = new BusinessRuleSet([PORTAL_ARITHMETIC_BUSINESS_RULE]);
    const result = set.run(payload, {
      formCode: 'ITR-4',
      assessmentYear: 'AY 2026-27',
      schemaReleaseId: 'itr4-v1.1-candidate',
    });
    expect(result.passed).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});

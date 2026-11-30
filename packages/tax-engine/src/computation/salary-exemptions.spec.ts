import type { IncomeItem, TaxCaseInput } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { computeTaxCase } from '../compute';
import { computeSalaryExemption } from './salary-exemptions';
import { IssueCollector } from './blockers';
import { CalculationTraceBuilder } from '../trace';
import { RuleParameterReader } from './parameters';

function item(details: Record<string, unknown>, gross = '1000000.00'): IncomeItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    headCode: 'SALARY',
    sourceName: 'Test Employer',
    grossAmount: gross,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details,
  };
}

function reader(): RuleParameterReader {
  const issues = new IssueCollector();
  return new RuleParameterReader(createAy202627Bundle(), '2026-03-31', issues);
}

describe('salary exemptions', () => {
  it('exports a supported exemption type list', () => {
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'HRA',
        hraReceived: '100000',
        rentPaid: '120000',
        basicSalary: '500000',
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues: new IssueCollector(),
    });
    // HRA received 100k; rent excess = 120k - 10% x 500k = 70k; cap = 40% x 500k = 200k
    expect(result.exemptAmount.toFixed(2)).toBe('70000.00');
  });

  it('computes HRA as the least of the three limits', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'HRA',
        hraReceived: '200000.00',
        rentPaid: '150000.00',
        basicSalary: '600000.00',
        dearnessAllowance: '100000.00',
        metroCity: true,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    // HRA received 200k; rent - 10% salary = 150k - 70k = 80k; 50% salary = 350k
    expect(result.exemptAmount.toFixed(2)).toBe('80000.00');
    expect(issues.hasBlockers()).toBe(false);
  });

  it('disallows HRA in the new regime', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'HRA',
        hraReceived: '100000',
        rentPaid: '200000',
        basicSalary: '500000',
      }),
      regime: 'NEW',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(result.exemptAmount.toFixed(2)).toBe('0.00');
    expect(issues.list().some((issue) => issue.code === 'HRA_NOT_ALLOWED_NEW_REGIME')).toBe(true);
  });

  it('computes gratuity for a covered employee', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'GRATUITY',
        gratuityReceived: '2500000.00',
        coveredByGratuityAct: true,
        completedYearsOfService: 20,
        lastDrawnSalary: '100000.00',
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    // statutory = 100000 * 15/26 * 20 = 1,153,846.15; cap = 2,000,000
    expect(result.exemptAmount.toFixed(2)).toBe('1153846.15');
  });

  it('caps gratuity at the statutory ceiling', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'GRATUITY',
        gratuityReceived: '500000.00',
        coveredByGratuityAct: false,
        completedYearsOfService: 10,
        averageSalary: '80000.00',
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    // half-month * years = 40k * 10 = 400k; received 500k; cap 2M
    expect(result.exemptAmount.toFixed(2)).toBe('400000.00');
  });

  it('computes leave encashment for non-government employees', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'LEAVE_ENCASHMENT',
        leaveEncashmentReceived: '600000.00',
        governmentEmployee: false,
        averageSalary: '100000.00',
        earnedLeaveDays: 120,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    // statutory = 100000 * 120 / 30 = 400k; received 600k; cap 2.5M
    expect(result.exemptAmount.toFixed(2)).toBe('400000.00');
  });

  it('exempts leave encashment fully for government employees', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'LEAVE_ENCASHMENT',
        leaveEncashmentReceived: '600000.00',
        governmentEmployee: true,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(result.exemptAmount.toFixed(2)).toBe('600000.00');
  });

  it('caps VRS compensation', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({ exemptionType: 'VRS', vrsCompensationReceived: '700000.00' }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(result.exemptAmount.toFixed(2)).toBe('500000.00');
  });

  it('caps retrenchment compensation', () => {
    const issues = new IssueCollector();
    const result = computeSalaryExemption({
      item: item({ exemptionType: 'RETRENCHMENT', retrenchmentCompensationReceived: '1200000.00' }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(result.exemptAmount.toFixed(2)).toBe('1000000.00');
  });

  it('blocks unsupported exemption types', () => {
    const issues = new IssueCollector();
    computeSalaryExemption({
      item: item({ exemptionType: 'UNKNOWN' }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues,
    });
    expect(issues.hasBlockers()).toBe(true);
  });
});

describe('salary income with exemptions', () => {
  function caseInput(items: IncomeItem[]): TaxCaseInput {
    return {
      case: {
        id: '00000000-0000-4000-8000-00000000ca5e',
        firmId: '00000000-0000-4000-8000-00000000f12m',
        clientId: '00000000-0000-4000-8000-00000000c11e',
        taxPeriod: {
          id: '00000000-0000-4000-8000-00000000per1',
          framework: 'ACT_1961',
          periodKind: 'FINANCIAL_YEAR',
          periodCode: 'FY2025-26',
          periodStart: '2025-04-01',
          periodEnd: '2026-03-31',
          assessmentYearLabel: 'AY 2026-27',
        },
        purpose: 'ORIGINAL',
        status: 'READY_FOR_REVIEW',
        version: 1,
      },
      facts: [
        {
          id: '00000000-0000-4000-8000-00000000fa01',
          caseId: '00000000-0000-4000-8000-00000000ca5e',
          factCode: 'ITR_DUE_DATE',
          value: '2026-07-31',
          status: 'CONFIRMED',
          provenance: {},
          version: 1,
        },
        {
          id: '00000000-0000-4000-8000-00000000fa02',
          caseId: '00000000-0000-4000-8000-00000000ca5e',
          factCode: 'ITR_FILING_DATE',
          value: '2026-07-28',
          status: 'CONFIRMED',
          provenance: {},
          version: 1,
        },
      ],
      incomeItems: items,
      capitalTransactions: [],
      deductions: [],
      credits: [],
      losses: [],
      elections: [],
      accountingSnapshotRefs: [],
    };
  }

  it('reduces salary income by approved HRA exemption in the old regime', () => {
    const output = computeTaxCase({
      input: caseInput([
        {
          id: '00000000-0000-4000-8000-00000000sa01',
          headCode: 'SALARY',
          sourceName: 'Employer',
          grossAmount: '1200000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {
            exemptionType: 'HRA',
            hraReceived: '240000.00',
            rentPaid: '300000.00',
            basicSalary: '600000.00',
            metroCity: true,
          },
        },
      ]),
      rules: createAy202627Bundle(),
      engineVersion: '0.1.0',
      computedAt: '2026-11-27T00:00:00Z',
      mode: 'FINAL',
      snapshot: {
        id: '00000000-0000-4000-8000-00000000d1ff',
        sha256: 'a'.repeat(64),
        confirmed: true,
      },
    });
    expect(output.selectedRegimeCode).toBe('NEW'); // default
    const newRegime = output.regimeComparison?.find((entry) => entry.regimeCode === 'OLD');
    expect(newRegime).toBeDefined();
    // gross 1.2M; HRA = min(240k, 300k-60k=240k, 50%*600k=300k) = 240k
    // salary income old = 1.2M - 240k - 50k - 0 = 910k
    expect(newRegime!.totalIncome).toBe('910000.00');
  });

  it('keeps HRA taxable in the new regime', () => {
    const output = computeTaxCase({
      input: caseInput([
        {
          id: '00000000-0000-4000-8000-00000000sa01',
          headCode: 'SALARY',
          sourceName: 'Employer',
          grossAmount: '1200000.00',
          exemptAmount: '0.00',
          currencyCode: 'INR',
          details: {
            exemptionType: 'HRA',
            hraReceived: '240000.00',
            rentPaid: '300000.00',
            basicSalary: '600000.00',
            metroCity: true,
          },
        },
      ]),
      rules: createAy202627Bundle(),
      engineVersion: '0.1.0',
      computedAt: '2026-11-27T00:00:00Z',
      mode: 'FINAL',
      snapshot: {
        id: '00000000-0000-4000-8000-00000000d1ff',
        sha256: 'a'.repeat(64),
        confirmed: true,
      },
    });
    const newRegime = output.regimeComparison?.find((entry) => entry.regimeCode === 'NEW');
    expect(newRegime!.totalIncome).toBe('1125000.00'); // 1.2M - 75k standard
  });
  it('limits leave encashment to ten months of average salary (s.10(10AA))', () => {
    const result = computeSalaryExemption({
      item: item({
        exemptionType: 'LEAVE_ENCASHMENT',
        leaveEncashmentReceived: '900000.00',
        averageSalary: '50000.00',
        earnedLeaveDays: 600,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues: new IssueCollector(),
    });
    // 50,000 x 600 / 30 = 10,00,000 would not bind, but 10 x 50,000 = 5,00,000 does.
    expect(result.exemptAmount.toFixed(2)).toBe('500000.00');
  });

  it('exempts government commuted pension in full and others on the full commutable value', () => {
    const govt = computeSalaryExemption({
      item: item({
        exemptionType: 'COMMUTED_PENSION',
        commutedPensionReceived: '3000000.00',
        governmentEmployee: true,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues: new IssueCollector(),
    });
    expect(govt.exemptAmount.toFixed(2)).toBe('3000000.00');

    const other = computeSalaryExemption({
      item: item({
        exemptionType: 'COMMUTED_PENSION',
        commutedPensionReceived: '200000.00',
        fullCommutableValue: '800000.00',
        gratuityReceived: false,
      }),
      regime: 'OLD',
      reader: reader(),
      trace: new CalculationTraceBuilder(),
      issues: new IssueCollector(),
    });
    // Half of the full value (4,00,000) exceeds what was received, so the received amount is exempt.
    expect(other.exemptAmount.toFixed(2)).toBe('200000.00');
  });
});

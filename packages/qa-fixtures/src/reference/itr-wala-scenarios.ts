import type { IncomeItem, TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { AY2026_27_RELEASE_CODE, computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import type { ComparisonSpec, DifferentialScenario } from './itr-wala';

const COMPUTED_AT = '2026-07-28T10:00:00Z';
const SNAPSHOT_ID = '00000000-0000-4000-8000-00000000d1ff';
const SNAPSHOT_SHA256 = 'd'.repeat(64);

function id(suffix: string): string {
  return `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;
}

function fact(idSuffix: string, factCode: string, value: string): TaxCaseInput['facts'][number] {
  return {
    id: id(idSuffix),
    caseId: id('ca5e'),
    factCode,
    value,
    status: 'CONFIRMED',
    provenance: { note: 'Synthetic differential-testing fact' },
    version: 1,
  };
}

function salaryItem(suffix: string, gross: string, professionalTax = '0.00'): IncomeItem {
  return {
    id: id(suffix),
    headCode: 'SALARY',
    sourceName: 'Synthetic Employer',
    grossAmount: gross,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { employerName: 'Synthetic Employer', professionalTax },
  };
}

function bankInterestItem(suffix: string, amount: string): IncomeItem {
  return {
    id: id(suffix),
    headCode: 'OTHER_SOURCES',
    subheadCode: 'BANK_INTEREST',
    sourceName: 'Synthetic Bank',
    grossAmount: amount,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {},
  };
}

function fixedDepositInterestItem(suffix: string, amount: string): IncomeItem {
  return {
    id: id(suffix),
    headCode: 'OTHER_SOURCES',
    subheadCode: 'FIXED_DEPOSIT_INTEREST',
    sourceName: 'Synthetic Bank',
    grossAmount: amount,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {},
  };
}

function housePropertyItem(
  suffix: string,
  propertyType: 'SELF_OCCUPIED' | 'LET_OUT',
  annualValue: string,
  localTaxes: string,
  interest: string,
): IncomeItem {
  return {
    id: id(suffix),
    headCode: 'HOUSE_PROPERTY',
    sourceName: 'Synthetic Property',
    grossAmount: annualValue,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {
      propertyType,
      localTaxes,
      interestOnBorrowedCapital: interest,
    },
  };
}

function deduction(
  suffix: string,
  provisionCode: string,
  amount: string,
): TaxCaseInput['deductions'][number] {
  return {
    id: id(suffix),
    provisionCode,
    claimedAmount: amount,
    evidenceStatus: 'SUPPORTED',
    details: {},
  };
}

function taxCaseInput(
  incomeItems: IncomeItem[],
  deductions: TaxCaseInput['deductions'] = [],
): TaxCaseInput {
  return {
    case: {
      id: id('ca5e'),
      firmId: id('f12m'),
      clientId: id('c11e'),
      taxPeriod: {
        id: id('per1'),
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
      fact('fa01', 'ITR_DUE_DATE', '2026-07-31'),
      fact('fa02', 'ITR_FILING_DATE', '2026-07-28'),
    ],
    incomeItems,
    capitalTransactions: [],
    deductions,
    credits: [],
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
  };
}

function referenceInput(
  income: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    financial_year: '2025-26',
    purpose: 'return',
    regime: 'both',
    age_category: 'regular',
    residential_status: 'resident',
    due_date: '2026-07-31',
    filing_date: '2026-07-28',
    income,
    taxes_paid: { tds: 0 },
    ...extra,
  };
}

function regimeEntry(output: TaxComputationOutput, regimeCode: 'OLD' | 'NEW') {
  const entry = output.regimeComparison?.find((candidate) => candidate.regimeCode === regimeCode);
  if (!entry) throw new Error(`TaxSuite output has no ${regimeCode} regime comparison entry`);
  return entry;
}

function referenceRegime(output: Record<string, unknown>, regimeCode: 'OLD' | 'NEW') {
  const entry = output[regimeCode.toLowerCase()];
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new Error(`Reference output has no ${regimeCode.toLowerCase()} object`);
  }
  return entry as Record<string, unknown>;
}

function referenceTax(output: Record<string, unknown>, regimeCode: 'OLD' | 'NEW') {
  const tax = referenceRegime(output, regimeCode)['tax'];
  if (typeof tax !== 'object' || tax === null || Array.isArray(tax)) {
    throw new Error(`Reference output has no ${regimeCode.toLowerCase()}.tax object`);
  }
  return tax as Record<string, unknown>;
}

function comparisons(): ComparisonSpec[] {
  return (['OLD', 'NEW'] as const).flatMap((regime) => [
    {
      field: `${regime}.totalIncome`,
      ours: (output: TaxComputationOutput) => regimeEntry(output, regime).totalIncome,
      reference: (output: Record<string, unknown>) =>
        referenceRegime(output, regime)['total_income'],
    },
    {
      field: `${regime}.taxBeforeInterest`,
      ours: (output: TaxComputationOutput) => regimeEntry(output, regime).taxBeforeInterest,
      reference: (output: Record<string, unknown>) =>
        referenceTax(output, regime)['total_tax_liability'],
    },
  ]);
}

export function runTaxSuiteScenario(scenario: {
  taxSuiteInput: TaxCaseInput;
}): TaxComputationOutput {
  return computeTaxCase({
    input: scenario.taxSuiteInput,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: COMPUTED_AT,
    mode: 'FINAL',
    snapshot: { id: SNAPSHOT_ID, sha256: SNAPSHOT_SHA256, confirmed: true },
  });
}

export interface ItrWalaDifferentialScenario extends DifferentialScenario {
  taxSuiteInput: TaxCaseInput;
  releaseCode: typeof AY2026_27_RELEASE_CODE;
}

export const ITR_WALA_DIFFERENTIAL_SCENARIOS: ItrWalaDifferentialScenario[] = [
  {
    id: 'AY2026-SALARY-REBATE-NIL',
    description: 'New-regime salary at the section 87A threshold; both regimes compared.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([salaryItem('sa01', '1275000.00')]),
    referenceInput: referenceInput({
      salary: { gross: 1_275_000, professional_tax: 0 },
    }),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-SALARY-REBATE-MARGINAL-RELIEF',
    description: 'New-regime salary just above the section 87A threshold.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([salaryItem('sa02', '1300000.00')]),
    referenceInput: referenceInput({
      salary: { gross: 1_300_000, professional_tax: 0 },
    }),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-OLD-REGIME-DEDUCTIONS',
    description: 'Old-regime salary with 80C, 80D and bank-interest 80TTA.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput(
      [salaryItem('sa03', '1000000.00', '2400.00'), bankInterestItem('os01', '50000.00')],
      [
        deduction('de01', '80C', '150000.00'),
        deduction('de02', '80D', '25000.00'),
        deduction('de03', '80TTA', '10000.00'),
      ],
    ),
    referenceInput: referenceInput(
      {
        salary: { gross: 1_000_000, professional_tax: 2_400 },
        other_sources: { savings_interest: 50_000 },
      },
      { deductions: { '80c': 150_000, '80d': 25_000 } },
    ),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-HOUSE-PROPERTY-LET-OUT',
    description: 'Let-out house property with municipal taxes and borrowed-capital interest.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([
      housePropertyItem('hp01', 'LET_OUT', '600000.00', '60000.00', '240000.00'),
    ]),
    referenceInput: referenceInput({
      house_property: [
        {
          type: 'let_out',
          rent_received: 600_000,
          municipal_taxes: 60_000,
          interest_paid: 240_000,
        },
      ],
    }),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-SELF-OCCUPIED-SET-OFF',
    description: 'Salary with self-occupied interest set-off in the old regime only.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([
      salaryItem('sa04', '1000000.00'),
      housePropertyItem('hp02', 'SELF_OCCUPIED', '0.00', '0.00', '180000.00'),
    ]),
    referenceInput: referenceInput({
      salary: { gross: 1_000_000, professional_tax: 0 },
      house_property: [{ type: 'self_occupied', interest_paid: 180_000 }],
    }),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-SELF-OCCUPIED-INTEREST-CAP',
    description: 'Self-occupied interest above the old-regime section 24(b) cap.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([
      salaryItem('sa05', '1500000.00'),
      housePropertyItem('hp03', 'SELF_OCCUPIED', '0.00', '0.00', '250000.00'),
    ]),
    referenceInput: referenceInput({
      salary: { gross: 1_500_000, professional_tax: 0 },
      house_property: [{ type: 'self_occupied', interest_paid: 250_000 }],
    }),
    comparisons: comparisons(),
  },
  {
    id: 'AY2026-DEDUCTION-CAPS',
    description: 'Old-regime 80C, 80D and 80TTA claims above their released caps.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput(
      [salaryItem('sa06', '1000000.00', '2400.00'), bankInterestItem('os02', '50000.00')],
      [
        deduction('de04', '80C', '200000.00'),
        deduction('de05', '80D', '30000.00'),
        deduction('de06', '80TTA', '30000.00'),
      ],
    ),
    referenceInput: referenceInput(
      {
        salary: { gross: 1_000_000, professional_tax: 2_400 },
        other_sources: { savings_interest: 50_000 },
      },
      { deductions: { '80c': 200_000, '80d': 30_000 } },
    ),
    comparisons: comparisons(),
    expectedMismatches: [
      {
        field: 'OLD.totalIncome',
        ours: '812600',
        reference: '807600',
        reason:
          'The reference allows the full Rs 30,000 80D claim for a regular taxpayer; TaxSuite applies the released Rs 25,000 self/family cap.',
        legalBasis: 'Income-tax Act, 1961 s.80D',
      },
      {
        field: 'OLD.taxBeforeInterest',
        ours: '78020',
        reference: '76980',
        reason: 'The Rs 5,000 80D cap difference flows through old-regime slab tax and cess.',
        legalBasis: 'Income-tax Act, 1961 s.80D',
      },
    ],
  },
  {
    id: 'AY2026-LET-OUT-MUNICIPAL-TAX-FLOOR',
    description:
      'Let-out property where municipal taxes exceed rent and annual value floors at zero.',
    releaseCode: AY2026_27_RELEASE_CODE,
    taxSuiteInput: taxCaseInput([
      housePropertyItem('hp04', 'LET_OUT', '50000.00', '80000.00', '0.00'),
    ]),
    referenceInput: referenceInput({
      house_property: [
        {
          type: 'let_out',
          rent_received: 50_000,
          municipal_taxes: 80_000,
          interest_paid: 0,
        },
      ],
    }),
    comparisons: comparisons(),
  },
];

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function wholeRupees(next: () => number, minimum: number, maximum: number): number {
  return minimum + Math.floor(next() * (maximum - minimum + 1));
}

function chance(next: () => number, percent: number): boolean {
  return next() * 100 < percent;
}

/**
 * Deterministic generated overlap cases. The generator deliberately avoids
 * already-adjudicated non-overlap: professional tax stays within the released
 * cap, 80D stays within the regular self/family cap, and the TaxSuite 80TTA
 * claim equals the amount the reference derives automatically.
 */
export function createItrWalaFuzzScenarios(
  count: number,
  seed = 20261127,
): ItrWalaDifferentialScenario[] {
  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    throw new Error('fuzz count must be an integer between 1 and 1000');
  }
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error('fuzz seed must be a non-negative integer');
  }

  const next = lcg(seed);
  return Array.from({ length: count }, (_, index) => {
    const suffix = `fz${String(index).padStart(4, '0')}`;
    const salary = wholeRupees(next, 0, 5_000_000);
    const professionalTax = wholeRupees(next, 0, 2_500);
    const savingsInterest = wholeRupees(next, 0, 150_000);
    const fixedDepositInterest = chance(next, 50) ? wholeRupees(next, 0, 100_000) : 0;

    const incomeItems: IncomeItem[] = [
      salaryItem(`${suffix}s`, `${salary}.00`, `${professionalTax}.00`),
      bankInterestItem(`${suffix}b`, `${savingsInterest}.00`),
    ];
    const referenceIncome: Record<string, unknown> = {
      salary: { gross: salary, professional_tax: professionalTax },
      other_sources: {
        savings_interest: savingsInterest,
        ...(fixedDepositInterest > 0 ? { fd_interest: fixedDepositInterest } : {}),
      },
    };
    if (fixedDepositInterest > 0) {
      incomeItems.push(fixedDepositInterestItem(`${suffix}f`, `${fixedDepositInterest}.00`));
    }

    const propertyRoll = next();
    if (propertyRoll < 0.3) {
      const rent = wholeRupees(next, 0, 600_000);
      const municipalTaxes = wholeRupees(next, 0, 80_000);
      const interest = wholeRupees(next, 0, 500_000);
      incomeItems.push(
        housePropertyItem(
          `${suffix}h`,
          'LET_OUT',
          `${rent}.00`,
          `${municipalTaxes}.00`,
          `${interest}.00`,
        ),
      );
      referenceIncome['house_property'] = [
        {
          type: 'let_out',
          rent_received: rent,
          municipal_taxes: municipalTaxes,
          interest_paid: interest,
        },
      ];
    } else if (propertyRoll < 0.55) {
      const interest = wholeRupees(next, 0, 300_000);
      incomeItems.push(
        housePropertyItem(`${suffix}h`, 'SELF_OCCUPIED', '0.00', '0.00', `${interest}.00`),
      );
      referenceIncome['house_property'] = [{ type: 'self_occupied', interest_paid: interest }];
    }

    const deductions: TaxCaseInput['deductions'] = [];
    const referenceDeductions: Record<string, number> = {};
    const section80c = wholeRupees(next, 0, 200_000);
    if (section80c > 0) {
      deductions.push(deduction(`${suffix}c`, '80C', `${section80c}.00`));
      referenceDeductions['80c'] = section80c;
    }
    const section80d = wholeRupees(next, 0, 25_000);
    if (section80d > 0) {
      deductions.push(deduction(`${suffix}d`, '80D', `${section80d}.00`));
      referenceDeductions['80d'] = section80d;
    }
    const section80tta = Math.min(10_000, savingsInterest);
    if (section80tta > 0) {
      deductions.push(deduction(`${suffix}t`, '80TTA', `${section80tta}.00`));
    }

    return {
      id: `AY2026-FUZZ-${seed}-${String(index).padStart(4, '0')}`,
      description: `Seeded overlap fuzz case ${index} (seed ${seed}).`,
      releaseCode: AY2026_27_RELEASE_CODE,
      taxSuiteInput: taxCaseInput(incomeItems, deductions),
      referenceInput: referenceInput(referenceIncome, {
        ...(Object.keys(referenceDeductions).length > 0 ? { deductions: referenceDeductions } : {}),
      }),
      comparisons: comparisons(),
    };
  });
}

export function scenarioWithReferenceInput(
  scenario: ItrWalaDifferentialScenario,
): DifferentialScenario {
  return {
    id: scenario.id,
    description: scenario.description,
    referenceInput: scenario.referenceInput,
    comparisons: scenario.comparisons,
    ...(scenario.expectedMismatches ? { expectedMismatches: scenario.expectedMismatches } : {}),
  };
}

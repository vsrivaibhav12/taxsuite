import type { RuleBundle } from './interfaces';

/**
 * ENGINEERING TEST DATA ONLY.
 *
 * This release proves arithmetic and pipeline behaviour. It is not a statutory
 * release, carries no legal citation, must never be presented as a tax result
 * and cannot approve a release or satisfy a CA golden-case requirement. The
 * application refuses to resolve it when NODE_ENV=production.
 */
export const ENGINEERING_TEST_RELEASE_CODE = 'ENGINE-TEST-NON-STATUTORY';

const ENGINEERING_PARAMETERS: Record<string, unknown> = {
  'REGIME.COMPARISON_CODES': ['OLD', 'NEW'],
  // Synthetic default and election mapping only. A statutory release must
  // replace these with CA-approved provisions and eligibility conditions.
  'REGIME.DEFAULT_CODE': 'NEW',
  'REGIME.ELECTIONS': [
    {
      electionCode: 'REGIME_PREFERENCE',
      values: [
        { selectedValue: 'OLD_REGIME', regimeCode: 'OLD', eligibilityFacts: [] },
        { selectedValue: 'NEW_REGIME', regimeCode: 'NEW', eligibilityFacts: [] },
      ],
    },
  ],
  'SALARY.STANDARD_DEDUCTION.OLD': '50000.00',
  'SALARY.STANDARD_DEDUCTION.NEW': '75000.00',
  'SALARY.PROFESSIONAL_TAX_CAP': '2500.00',
  'TAX.SLABS.OLD': [
    { from: '0', to: '250000', rate: '0' },
    { from: '250000', to: '500000', rate: '0.05' },
    { from: '500000', to: '1000000', rate: '0.20' },
    { from: '1000000', to: null, rate: '0.30' },
  ],
  'TAX.SLABS.NEW': [
    { from: '0', to: '300000', rate: '0' },
    { from: '300000', to: '700000', rate: '0.05' },
    { from: '700000', to: '1000000', rate: '0.10' },
    { from: '1000000', to: '1200000', rate: '0.15' },
    { from: '1200000', to: '1500000', rate: '0.20' },
    { from: '1500000', to: null, rate: '0.30' },
  ],
  'REBATE.OLD.THRESHOLD': '500000.00',
  'REBATE.OLD.MAX_AMOUNT': '12500.00',
  'REBATE.OLD.MARGINAL_RELIEF': false,
  'REBATE.NEW.THRESHOLD': '700000.00',
  'REBATE.NEW.MAX_AMOUNT': '25000.00',
  'REBATE.NEW.MARGINAL_RELIEF': true,
  'SURCHARGE.BANDS.OLD': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: null, rate: '0.15' },
  ],
  'SURCHARGE.BANDS.NEW': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: null, rate: '0.15' },
  ],
  'SURCHARGE.MARGINAL_RELIEF': true,
  'CESS.RATE': '0.04',
  'DEDUCTION.ALLOWED.OLD': [
    '80C',
    '80CCC',
    '80CCD1',
    '80CCD1B',
    '80D',
    '80TTA',
    '80TTB',
    '80E',
    '80G',
  ],
  'DEDUCTION.ALLOWED.NEW': ['80CCD1B', '80CCD2'],
  'DEDUCTION.80C.CAP': '150000.00',
  'DEDUCTION.80CCE.CAP': '150000.00',
  'DEDUCTION.80CCC.CAP': '150000.00',
  'DEDUCTION.80CCD1.CAP': '150000.00',
  'DEDUCTION.80CCD1B.CAP': '50000.00',
  'DEDUCTION.80D.SELF_FAMILY.CAP': '25000.00',
  'DEDUCTION.80D.SELF_FAMILY.SENIOR_CAP': '50000.00',
  'DEDUCTION.80D.PARENTS.CAP': '25000.00',
  'DEDUCTION.80D.PARENTS.SENIOR_CAP': '50000.00',
  'DEDUCTION.80D.PREVENTIVE.CAP': '5000.00',
  'DEDUCTION.80TTA.CAP': '10000.00',
  'DEDUCTION.80TTA.BASE': 'BANK_INTEREST',
  'DEDUCTION.80TTB.CAP': '50000.00',
  'DEDUCTION.80CCD2.CAP': '1000000.00',
  'DEDUCTION.80CCD2.GOVT_LIMIT_PERCENT': '0.14',
  'DEDUCTION.80CCD2.OTHER_LIMIT_PERCENT': '0.10',
  'DEDUCTION.80G.CASH_LIMIT': '2000.00',
  'DEDUCTION.80G.CATEGORIES': [
    {
      code: '100_NOP',
      deductionPercent: '1.00',
      qualifyingLimitPercent: '0.00',
      cashLimit: '2000.00',
    },
    {
      code: '50_NOP',
      deductionPercent: '0.50',
      qualifyingLimitPercent: '0.00',
      cashLimit: '2000.00',
    },
    {
      code: '100_QL',
      deductionPercent: '1.00',
      qualifyingLimitPercent: '0.10',
      cashLimit: '2000.00',
    },
    {
      code: '50_QL',
      deductionPercent: '0.50',
      qualifyingLimitPercent: '0.10',
      cashLimit: '2000.00',
    },
  ],
  'DEDUCTION.GROUPS': [
    {
      groupCode: '80CCE',
      capParameter: 'DEDUCTION.80CCE.CAP',
      codes: ['80C', '80CCC', '80CCD1'],
    },
  ],
  'FAMILY_PENSION.DEDUCTION.CAP': '15000.00',
  'FAMILY_PENSION.DEDUCTION.RATE': '0.3333333333',
  'CREDITS.APPLIED_TYPES': ['TDS', 'TCS', 'ADVANCE_TAX', 'SELF_ASSESSMENT_TAX'],
  'CREDITS.REFUND_EXCESS': true,
  'INTEREST.PROVISIONS': [
    {
      code: 'S234A',
      label: 'Synthetic late-filing interest',
      trigger: 'LATE_FILING',
      ratePerMonth: '0',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      legalProvision: 'TEST-ONLY S234A (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
    {
      code: 'S234B',
      label: 'Synthetic shortfall interest',
      trigger: 'TAX_SHORTFALL',
      ratePerMonth: '0',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      legalProvision: 'TEST-ONLY S234B (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
    {
      code: 'S234C',
      label: 'Synthetic instalment interest',
      trigger: 'INSTALMENT_SHORTFALL',
      ratePerMonth: '0',
      baseMethodology: 'GROSS_TAX',
      monthCounting: 'PART_MONTH_AS_FULL',
      instalments: [
        { dueDate: '2025-06-15', cumulativePercent: '15' },
        { dueDate: '2025-09-15', cumulativePercent: '45' },
        { dueDate: '2025-12-15', cumulativePercent: '75' },
        { dueDate: '2026-03-15', cumulativePercent: '100' },
      ],
      legalProvision: 'TEST-ONLY S234C (not statutory)',
      sourceId: 'SYNTHETIC',
      effectiveFrom: '2025-04-01',
      effectiveTo: '2026-03-31',
    },
  ],
};

export function createEngineeringTestBundle(overrides: Record<string, unknown> = {}): RuleBundle {
  const parameters = { ...ENGINEERING_PARAMETERS, ...overrides };
  return {
    release: {
      id: '00000000-0000-4000-8000-000000000001',
      releaseCode: ENGINEERING_TEST_RELEASE_CODE,
      framework: 'ACT_1961',
      engineCompatibility: '^0.1.0',
      sourceManifestHash: '0'.repeat(64),
      status: 'RELEASED',
    },
    parameters,
    parameterSources: Object.fromEntries(
      Object.keys(parameters).map((code) => [
        code,
        {
          legalProvision: `TEST-ONLY ${code} (not statutory)`,
          sourceId: 'SYNTHETIC',
          effectiveFrom: '2025-04-01',
          effectiveTo: '2026-03-31',
          description: 'Synthetic engineering parameter; never a legal source.',
        },
      ]),
    ),
    sourceReferences: [
      {
        title: 'SYNTHETIC ENGINE TEST DATA - NOT LAW',
        effectiveFrom: '2025-04-01',
        effectiveTo: '2026-03-31',
      },
    ],
  };
}

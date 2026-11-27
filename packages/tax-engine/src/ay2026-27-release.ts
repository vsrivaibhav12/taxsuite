import type { RuleBundle, RuleParameterSource } from './interfaces';

/**
 * AY 2026-27 (income FY 2025-26) parameter release under the Income-tax Act,
 * 1961, built on 2026-11-27 under the owner's "build, then owner verifies"
 * direction (docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md).
 *
 * STATUS: OWNER-UNVERIFIED. The values below follow the Income-tax Act, 1961 as
 * amended by the Finance Act 2025 (Part I-A of the First Schedule, ss.115BAC,
 * 87A, 16(ia), 80C, 80D, 80TTA, 80CCD, 234A-234C, Art.276 of the Constitution
 * for professional tax). Source bytes are NOT archived and hashed in the source
 * register, so the yml release pipeline (`packages/tax-rules`) cannot carry
 * this release yet. Every approximation is recorded in
 * docs/ASSUMPTION_REGISTER.md under the IDs named in each description.
 */
export const AY2026_27_RELEASE_CODE = 'ACT1961.AY2026-27.R1';
export const AY2026_27_RELEASE_ID = '1d48adc8-aa7e-4748-b7b6-e81f29249268';

const FROM = '2025-04-01';
const TO = '2026-03-31';

const P: Record<string, unknown> = {
  'REGIME.COMPARISON_CODES': ['OLD', 'NEW'],
  // s.115BAC(1A): the new regime is the default for an individual unless the
  // person opts out (Form 10-IEA for business income, otherwise at filing).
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
  // s.115BAC(2)(ii): the new regime allows no s.16 deduction except the standard deduction.
  'SALARY.PROFESSIONAL_TAX_CAP.NEW': '0.00',
  // Old regime, individual below 60 (A-011: senior/super-senior thresholds not modelled).
  'TAX.SLABS.OLD': [
    { from: '0', to: '250000', rate: '0' },
    { from: '250000', to: '500000', rate: '0.05' },
    { from: '500000', to: '1000000', rate: '0.20' },
    { from: '1000000', to: null, rate: '0.30' },
  ],
  // s.115BAC(1A) as amended by Finance Act 2025, FY 2025-26.
  'TAX.SLABS.NEW': [
    { from: '0', to: '400000', rate: '0' },
    { from: '400000', to: '800000', rate: '0.05' },
    { from: '800000', to: '1200000', rate: '0.10' },
    { from: '1200000', to: '1600000', rate: '0.15' },
    { from: '1600000', to: '2000000', rate: '0.20' },
    { from: '2000000', to: '2400000', rate: '0.25' },
    { from: '2400000', to: null, rate: '0.30' },
  ],
  'REBATE.OLD.THRESHOLD': '500000.00',
  'REBATE.OLD.MAX_AMOUNT': '12500.00',
  'REBATE.OLD.MARGINAL_RELIEF': false,
  // s.87A(1A) as amended by Finance Act 2025.
  'REBATE.NEW.THRESHOLD': '1200000.00',
  'REBATE.NEW.MAX_AMOUNT': '60000.00',
  'REBATE.NEW.MARGINAL_RELIEF': true,
  'SURCHARGE.BANDS.OLD': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: '20000000', rate: '0.15' },
    { from: '20000000', to: '50000000', rate: '0.25' },
    { from: '50000000', to: null, rate: '0.37' },
  ],
  // New regime: the highest surcharge rate is capped at 25% (A-013).
  'SURCHARGE.BANDS.NEW': [
    { from: '0', to: '5000000', rate: '0' },
    { from: '5000000', to: '10000000', rate: '0.10' },
    { from: '10000000', to: '20000000', rate: '0.15' },
    { from: '20000000', to: null, rate: '0.25' },
  ],
  'SURCHARGE.MARGINAL_RELIEF': true,
  'CESS.RATE': '0.04',
  // Income from house property: ss.22-27, s.71(3A), s.71B, s.115BAC(2).
  'HP.STANDARD_DEDUCTION_RATE': '0.30',
  'HP.SELF_OCCUPIED_INTEREST_CAP.OLD': '200000.00',
  'HP.SELF_OCCUPIED_INTEREST_CAP.NEW': '0.00',
  'HP.LOSS_SETOFF_CAP.OLD': '200000.00',
  'HP.LOSS_SETOFF_CAP.NEW': '0.00',
  'DEDUCTION.ALLOWED.OLD': ['80C', '80D', '80TTA'],
  'DEDUCTION.ALLOWED.NEW': ['80CCD2'],
  'DEDUCTION.80C.CAP': '150000.00',
  'DEDUCTION.80D.CAP': '25000.00',
  'DEDUCTION.80TTA.CAP': '10000.00',
  'DEDUCTION.80TTA.BASE': 'BANK_INTEREST',
  'DEDUCTION.80CCD2.CAP': '750000.00',
  'CREDITS.APPLIED_TYPES': ['TDS', 'TCS', 'ADVANCE_TAX', 'SELF_ASSESSMENT_TAX'],
  'CREDITS.REFUND_EXCESS': true,
  'ROUNDING.POLICIES': [
    {
      policyId: 'AY2026-27.TOTAL_INCOME.S288A',
      policyVersion: 1,
      targetStage: 'TOTAL_INCOME',
      framework: 'ACT_1961',
      periodCode: 'FY2025-26',
      unit: '10',
      method: 'HALF_UP',
      paiseTreatment: 'DISCARDED',
      legalProvision: 'Income-tax Act, 1961 s.288A',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
      caApproval: { status: 'OWNER_UNVERIFIED' },
    },
    {
      policyId: 'AY2026-27.TAX_PAYABLE.S288B',
      policyVersion: 1,
      targetStage: 'TAX_PAYABLE',
      framework: 'ACT_1961',
      periodCode: 'FY2025-26',
      unit: '10',
      method: 'HALF_UP',
      paiseTreatment: 'DISCARDED',
      legalProvision: 'Income-tax Act, 1961 s.288B',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
      caApproval: { status: 'OWNER_UNVERIFIED' },
    },
    {
      policyId: 'AY2026-27.REFUND_OR_PAYABLE.S288B',
      policyVersion: 1,
      targetStage: 'REFUND_OR_PAYABLE',
      framework: 'ACT_1961',
      periodCode: 'FY2025-26',
      unit: '10',
      method: 'HALF_UP',
      paiseTreatment: 'DISCARDED',
      legalProvision: 'Income-tax Act, 1961 s.288B',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
      caApproval: { status: 'OWNER_UNVERIFIED' },
    },
  ],
  'INTEREST.PROVISIONS': [
    {
      code: 'S234A',
      label: 'Interest for default in furnishing the return (s.234A)',
      trigger: 'LATE_FILING',
      ratePerMonth: '0.01',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      legalProvision: 'Income-tax Act, 1961 s.234A',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
    },
    {
      code: 'S234B',
      label: 'Interest for default in payment of advance tax (s.234B)',
      trigger: 'TAX_SHORTFALL',
      ratePerMonth: '0.01',
      baseMethodology: 'TAX_LESS_PREPAID_BY_DUE_DATE',
      monthCounting: 'PART_MONTH_AS_FULL',
      // Interest runs from 1 April 2026 to the filing date; none if advance tax
      // paid by 31 March 2026 is at least 90% of assessed tax, or if tax after
      // TDS is below Rs 10,000 (s.208), or for a senior citizen with no business income (s.207).
      startFrom: 'DAY_AFTER_PERIOD_END',
      paidThresholdPercent: '90',
      advanceTaxThreshold: '10000',
      exemptionFactCode: 'ADVANCE_TAX_EXEMPT_SENIOR',
      legalProvision: 'Income-tax Act, 1961 s.234B',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
    },
    {
      code: 'S234C',
      label: 'Interest for deferment of advance tax (s.234C)',
      trigger: 'INSTALMENT_SHORTFALL',
      ratePerMonth: '0.01',
      baseMethodology: 'TAX_LESS_SOURCE_CREDITS',
      monthCounting: 'PART_MONTH_AS_FULL',
      advanceTaxThreshold: '10000',
      exemptionFactCode: 'ADVANCE_TAX_EXEMPT_SENIOR',
      // 3 months for each of the first three instalments, 1 month for the last;
      // provisos: no interest if 12% (by 15 June) / 36% (by 15 September) was paid.
      instalments: [
        { dueDate: '2025-06-15', cumulativePercent: '15', months: 3, tolerancePercent: '12' },
        { dueDate: '2025-09-15', cumulativePercent: '45', months: 3, tolerancePercent: '36' },
        { dueDate: '2025-12-15', cumulativePercent: '75', months: 3 },
        { dueDate: '2026-03-15', cumulativePercent: '100', months: 1 },
      ],
      legalProvision: 'Income-tax Act, 1961 s.234C',
      sourceId: 'ITA1961',
      effectiveFrom: FROM,
      effectiveTo: TO,
    },
  ],
};

function cite(legalProvision: string, sourceId: string, description: string): RuleParameterSource {
  return { legalProvision, sourceId, effectiveFrom: FROM, effectiveTo: TO, description };
}

const FA25 = 'FA2025';
const ITA = 'ITA1961';
const A = (id: string, text: string): string => `${text} [${id}]`;

const SOURCES: Record<string, RuleParameterSource> = {
  'REGIME.COMPARISON_CODES': cite('s.115BAC(1A)', ITA, 'Old and new regimes are both computed.'),
  'REGIME.DEFAULT_CODE': cite(
    's.115BAC(1A)',
    ITA,
    'The new regime applies unless the person opts out.',
  ),
  'REGIME.ELECTIONS': cite('s.115BAC(6)', ITA, 'Election between the old and new regime.'),
  'SALARY.STANDARD_DEDUCTION.OLD': cite('s.16(ia)', ITA, 'Standard deduction, old regime.'),
  'SALARY.STANDARD_DEDUCTION.NEW': cite(
    's.16(ia) with s.115BAC(1A)',
    FA25,
    'Standard deduction, new regime.',
  ),
  'SALARY.PROFESSIONAL_TAX_CAP.NEW': cite(
    's.115BAC(2)(ii)',
    ITA,
    'No professional-tax deduction in the new regime (portal rule 168).',
  ),
  'SALARY.PROFESSIONAL_TAX_CAP': cite(
    'Constitution Art.276(2); s.16(iii)',
    ITA,
    'Tax on employment capped at Rs 2,500.',
  ),
  'TAX.SLABS.OLD': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A('A-011', 'Old-regime slabs for an individual below 60; age-based slabs are not modelled.'),
  ),
  'TAX.SLABS.NEW': cite(
    's.115BAC(1A) as amended by Finance Act 2025',
    FA25,
    'New-regime slabs for FY 2025-26.',
  ),
  'REBATE.OLD.THRESHOLD': cite(
    's.87A',
    ITA,
    'Old regime: resident individual with total income up to Rs 5,00,000.',
  ),
  'REBATE.OLD.MAX_AMOUNT': cite('s.87A', ITA, 'Old regime rebate capped at Rs 12,500.'),
  'REBATE.OLD.MARGINAL_RELIEF': cite('s.87A', ITA, 'No marginal relief in the old regime.'),
  'REBATE.NEW.THRESHOLD': cite(
    's.87A(1A) as amended by Finance Act 2025',
    FA25,
    'New regime: total income up to Rs 12,00,000.',
  ),
  'REBATE.NEW.MAX_AMOUNT': cite(
    's.87A(1A) as amended by Finance Act 2025',
    FA25,
    'New regime rebate capped at Rs 60,000.',
  ),
  'REBATE.NEW.MARGINAL_RELIEF': cite(
    's.87A(1A) proviso',
    FA25,
    'Tax is limited to income above Rs 12,00,000.',
  ),
  'SURCHARGE.BANDS.OLD': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A(
      'A-012',
      'Old-regime surcharge up to 37%; the 15% cap on dividend and capital-gain income is not modelled.',
    ),
  ),
  'SURCHARGE.BANDS.NEW': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A(
      'A-012',
      'New-regime surcharge capped at 25%; the 15% cap on dividend and capital-gain income is not modelled.',
    ),
  ),
  'SURCHARGE.MARGINAL_RELIEF': cite(
    'Finance Act 2025, First Schedule proviso',
    FA25,
    A('A-004', 'Marginal relief at the surcharge thresholds.'),
  ),
  'CESS.RATE': cite('Finance Act 2025, First Schedule', FA25, 'Health and education cess at 4%.'),
  'DEDUCTION.ALLOWED.OLD': cite('Chapter VI-A', ITA, 'Deductions modelled in the old regime.'),
  'DEDUCTION.ALLOWED.NEW': cite(
    's.115BAC(2)',
    ITA,
    'Only s.80CCD(2) among modelled deductions in the new regime.',
  ),
  'DEDUCTION.80C.CAP': cite(
    's.80CCE',
    ITA,
    'Aggregate cap Rs 1,50,000 across ss.80C, 80CCC and 80CCD(1).',
  ),
  'DEDUCTION.80D.CAP': cite(
    's.80D',
    ITA,
    A('A-014', 'Rs 25,000 self/family; senior-citizen and parent limits are not modelled.'),
  ),
  'DEDUCTION.80TTA.CAP': cite('s.80TTA', ITA, 'Savings-account interest up to Rs 10,000.'),
  'DEDUCTION.80TTA.BASE': cite(
    's.80TTA',
    ITA,
    A('A-010', 'Base is savings-bank interest only; fixed-deposit interest is excluded.'),
  ),
  'DEDUCTION.80CCD2.CAP': cite(
    's.80CCD(2); s.17(2)(vii)',
    ITA,
    A(
      'A-015',
      'Rs 7,50,000 aggregate employer-contribution ceiling; the 14%/10% of salary limit is not modelled.',
    ),
  ),
  'CREDITS.APPLIED_TYPES': cite(
    'ss.190-199, 207-210, 140A',
    ITA,
    'TDS, TCS, advance tax and self-assessment tax are credited.',
  ),
  'CREDITS.REFUND_EXCESS': cite('s.237', ITA, 'Excess credit is refundable.'),
  'HP.STANDARD_DEDUCTION_RATE': cite(
    's.24(a)',
    ITA,
    '30% of the annual value of a let-out property.',
  ),
  'HP.SELF_OCCUPIED_INTEREST_CAP.OLD': cite(
    's.24(b) second proviso',
    ITA,
    A(
      'A-025',
      'Rs 2,00,000 interest on a self-occupied property; the pre-1999 Rs 30,000 limit and the pre-construction 1/5 instalments are not modelled.',
    ),
  ),
  'HP.SELF_OCCUPIED_INTEREST_CAP.NEW': cite(
    's.115BAC(2)(i)',
    ITA,
    'No interest deduction on a self-occupied property in the new regime (portal rules 162, 253).',
  ),
  'HP.LOSS_SETOFF_CAP.OLD': cite(
    's.71(3A)',
    ITA,
    'A house property loss is set off against other heads up to Rs 2,00,000; the rest is carried forward.',
  ),
  'HP.LOSS_SETOFF_CAP.NEW': cite(
    's.115BAC(2)',
    ITA,
    A(
      'A-026',
      'No set-off of a house property loss against other heads in the new regime (portal rule 160); the loss is carried forward.',
    ),
  ),
  'ROUNDING.POLICIES': cite(
    'ss.288A, 288B',
    ITA,
    A(
      'A-018',
      'Total income and tax/refund rounded to the nearest Rs 10 with paise ignored; the stages interact with later tax steps as the engine orders them.',
    ),
  ),
  'INTEREST.PROVISIONS': cite(
    'ss.234A, 234B, 234C',
    ITA,
    A(
      'A-005',
      '234A runs from the day after the due date to filing; 234B from 1 April to filing with the 90% and Rs 10,000 tests; 234C uses 3/3/3/1 months with 12%/36% provisos. Not modelled: the exclusion of capital-gain, dividend and lottery shortfalls from 234C, self-assessment tax paid before filing reducing the 234B base, and rounding under s.288B.',
    ),
  ),
};

export function createAy202627Bundle(overrides: Record<string, unknown> = {}): RuleBundle {
  const parameters = { ...P, ...overrides };
  return {
    release: {
      id: AY2026_27_RELEASE_ID,
      releaseCode: AY2026_27_RELEASE_CODE,
      framework: 'ACT_1961',
      engineCompatibility: '^0.1.0',
      // sha256("ACT1961.AY2026-27.R1:sources:v1"); the cited sources are not archived yet (A-016).
      sourceManifestHash: '3a886a1203228621c5c9e8da6c9d61e0aa3dd95c65c90ae6a0ec7cffd486d366',
      status: 'RELEASED',
    },
    parameters,
    parameterSources: SOURCES,
    sourceReferences: [
      {
        title:
          'Income-tax Act, 1961 as amended by the Finance Act 2025 (AY 2026-27); OWNER-UNVERIFIED',
        legalProvision: 'ss.16, 80C-80TTA, 87A, 115BAC, 234A-234C; First Schedule Part III',
        effectiveFrom: FROM,
        effectiveTo: TO,
      },
    ],
  };
}

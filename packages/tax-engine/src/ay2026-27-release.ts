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
  // Section 4 — retirement and salary exemptions (owner-unverified engineering candidates).
  'SALARY.HRA.METRO_PERCENT': '0.50',
  'SALARY.HRA.NON_METRO_PERCENT': '0.40',
  'SALARY.GRATUITY.CAP': '2000000.00',
  'SALARY.COMMUTED_PENSION.CAP': '99999999999.00',
  'SALARY.LEAVE_ENCASHMENT.CAP': '2500000.00',
  'SALARY.RETRENCHMENT.CAP': '1000000.00',
  'SALARY.VRS.CAP': '500000.00',
  // Old regime, individual below 60.
  'TAX.SLABS.OLD': [
    { from: '0', to: '250000', rate: '0' },
    { from: '250000', to: '500000', rate: '0.05' },
    { from: '500000', to: '1000000', rate: '0.20' },
    { from: '1000000', to: null, rate: '0.30' },
  ],
  // Old regime, resident individual aged 60 or above but below 80 during FY 2025-26.
  'TAX.SLABS.OLD.SENIOR': [
    { from: '0', to: '300000', rate: '0' },
    { from: '300000', to: '500000', rate: '0.05' },
    { from: '500000', to: '1000000', rate: '0.20' },
    { from: '1000000', to: null, rate: '0.30' },
  ],
  // Old regime, resident individual aged 80 or above during FY 2025-26.
  'TAX.SLABS.OLD.SUPER_SENIOR': [
    { from: '0', to: '500000', rate: '0' },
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
  // Presumptive taxation: ss.44AD, 44ADA, 44AE.
  'PRESUMPTIVE.44AD.LIMIT': '20000000.00',
  'PRESUMPTIVE.44AD.LIMIT_MOSTLY_DIGITAL': '30000000.00',
  'PRESUMPTIVE.44AD.OTHER_SHARE_FOR_HIGHER_LIMIT': '0.05',
  'PRESUMPTIVE.44AD.RATE_DIGITAL': '0.06',
  'PRESUMPTIVE.44AD.RATE_OTHER': '0.08',
  'PRESUMPTIVE.44ADA.LIMIT': '5000000.00',
  'PRESUMPTIVE.44ADA.LIMIT_MOSTLY_DIGITAL': '7500000.00',
  'PRESUMPTIVE.44ADA.OTHER_SHARE_FOR_HIGHER_LIMIT': '0.05',
  'PRESUMPTIVE.44ADA.RATE': '0.50',
  'PRESUMPTIVE.44AE.MAX_VEHICLES': '10',
  'PRESUMPTIVE.44AE.HEAVY_THRESHOLD_KG': '12000',
  'PRESUMPTIVE.44AE.HEAVY_PER_TONNE_MONTH': '1000.00',
  'PRESUMPTIVE.44AE.OTHER_PER_MONTH': '7500.00',
  // Business income on regular books: depreciation on blocks of assets, s.32 and Rule 5.
  'BP.DEPRECIATION.BLOCKS': [
    {
      code: 'BUILDING_RESIDENTIAL',
      label: 'Buildings used mainly for residence (not hotels or boarding houses)',
      rate: '0.05',
    },
    {
      code: 'BUILDING_GENERAL',
      label: 'Buildings other than residential, and hotels or boarding houses',
      rate: '0.10',
    },
    {
      code: 'BUILDING_TEMPORARY',
      label: 'Purely temporary erections such as wooden structures',
      rate: '0.40',
    },
    { code: 'FURNITURE_FITTINGS', label: 'Furniture and fittings', rate: '0.10' },
    { code: 'PLANT_MACHINERY_GENERAL', label: 'Plant and machinery (general rate)', rate: '0.15' },
    {
      code: 'MOTOR_VEHICLE_PRIVATE',
      label: 'Motor cars and other motor vehicles not run on hire',
      rate: '0.15',
    },
    {
      code: 'MOTOR_VEHICLE_HIRE',
      label: 'Motor buses, lorries and taxis used in a business of running them on hire',
      rate: '0.30',
    },
    { code: 'COMPUTERS_SOFTWARE', label: 'Computers including software', rate: '0.40' },
    {
      code: 'INTANGIBLE_ASSETS',
      label: 'Know-how, patents, copyrights, trademarks, licences, franchises',
      rate: '0.25',
    },
    { code: 'SHIPS_VESSELS', label: 'Ships, vessels and similar', rate: '0.20' },
  ],
  'BP.DEPRECIATION.HALF_RATE_DAYS': '180',
  'BP.LOSS_CARRY_FORWARD_YEARS': '8',
  'BP.SPECULATIVE_LOSS_CARRY_FORWARD_YEARS': '4',
  // Capital gains (transfers on or after 23 July 2024), ss.45, 48, 50AA, 111A, 112, 112A.
  'CG.PERIOD.FROM': '2025-04-01',
  'CG.PERIOD.TO': '2026-03-31',
  'CG.RATE_CHANGE_DATE': '2024-07-23',
  'CG.RATE.STCG_111A': '0.20',
  'CG.RATE.LTCG_112A': '0.125',
  'CG.RATE.LTCG_112': '0.125',
  'CG.RATE.LTCG_112_INDEXED': '0.20',
  'CG.LTCG_112A.EXEMPTION': '125000.00',
  'CG.HOLDING_MONTHS.LISTED': '12',
  'CG.HOLDING_MONTHS.OTHER': '24',
  'CG.SURCHARGE_CAP': '0.15',
  'CG.LOSS_CARRY_FORWARD_YEARS': '8',
  'CG.RATE.VDA_115BBH': '0.30',
  'CG.EXEMPTION_54.COST_CAP': '100000000.00',
  'CG.EXEMPTION_54EC.CAP': '5000000.00',
  'CG.EXEMPTION_54.MONTHS_BEFORE': '12',
  'CG.EXEMPTION_54.MONTHS_AFTER_PURCHASE': '24',
  'CG.EXEMPTION_54.MONTHS_AFTER_CONSTRUCTION': '36',
  'CG.EXEMPTION_54EC.MONTHS_AFTER': '6',
  'CG.EXEMPTION_54B.MONTHS_AFTER': '24',
  'CG.EXEMPTION_54D.MONTHS_AFTER': '36',
  'CG.EXEMPTION_54G.MONTHS_BEFORE': '12',
  'CG.EXEMPTION_54G.MONTHS_AFTER': '36',
  'CG.CII': [
    { year: '2001-02', index: '100' },
    { year: '2002-03', index: '105' },
    { year: '2003-04', index: '109' },
    { year: '2004-05', index: '113' },
    { year: '2005-06', index: '117' },
    { year: '2006-07', index: '122' },
    { year: '2007-08', index: '129' },
    { year: '2008-09', index: '137' },
    { year: '2009-10', index: '148' },
    { year: '2010-11', index: '167' },
    { year: '2011-12', index: '184' },
    { year: '2012-13', index: '200' },
    { year: '2013-14', index: '220' },
    { year: '2014-15', index: '240' },
    { year: '2015-16', index: '254' },
    { year: '2016-17', index: '264' },
    { year: '2017-18', index: '272' },
    { year: '2018-19', index: '280' },
    { year: '2019-20', index: '289' },
    { year: '2020-21', index: '301' },
    { year: '2021-22', index: '317' },
    { year: '2022-23', index: '331' },
    { year: '2023-24', index: '348' },
    { year: '2024-25', index: '363' },
    { year: '2025-26', index: '376' },
  ],
  // Income from house property: ss.22-27, s.71(3A), s.71B, s.115BAC(2).
  'HP.STANDARD_DEDUCTION_RATE': '0.30',
  'HP.SELF_OCCUPIED_INTEREST_CAP.OLD': '200000.00',
  'HP.SELF_OCCUPIED_INTEREST_CAP.NEW': '0.00',
  'HP.LOSS_SETOFF_CAP.OLD': '200000.00',
  'HP.LOSS_SETOFF_CAP.NEW': '0.00',
  'HP.LOSS_CARRY_FORWARD_YEARS': '8',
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
  'DEDUCTION.80CCD2.CAP': '750000.00',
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
    {
      // Rule 119A(c): the amount on which interest is calculated is rounded to a multiple of
      // Rs 100 and any fraction of Rs 100 is ignored, so the base is rounded down (A-259 series,
      // read from the department's published rule text on 2026-11-30).
      policyId: 'AY2026-27.INTEREST_BASE.R119A',
      policyVersion: 1,
      targetStage: 'INTEREST_BASE',
      framework: 'ACT_1961',
      periodCode: 'FY2025-26',
      unit: '100',
      method: 'DOWN',
      paiseTreatment: 'DISCARDED',
      legalProvision: 'Income-tax Rules, 1962 rule 119A(c)',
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
    {
      // s.234F, read from the department's published text on 2026-11-30: Rs 5,000 when the return
      // is furnished on or before 31 December of the assessment year, Rs 10,000 otherwise, and no
      // more than Rs 1,000 when total income does not exceed Rs 5 lakh (A-020).
      code: 'S234F',
      label: 'Fee for default in furnishing the return (s.234F)',
      trigger: 'LATE_FEE',
      ratePerMonth: '0',
      baseMethodology: 'GROSS_TAX',
      monthCounting: 'WHOLE_MONTHS',
      fee: {
        earlyAmount: '5000',
        earlyUntil: '2026-12-31',
        otherAmount: '10000',
        lowIncomeThreshold: '500000',
        lowIncomeCap: '1000',
      },
      legalProvision: 'Income-tax Act, 1961 s.234F',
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
  'SALARY.HRA.METRO_PERCENT': cite(
    's.10(13A) read with Rule 2A',
    ITA,
    A('A-049', 'HRA exemption: 50% of salary for metro cities (owner-unverified).'),
  ),
  'SALARY.HRA.NON_METRO_PERCENT': cite(
    's.10(13A) read with Rule 2A',
    ITA,
    A('A-049', 'HRA exemption: 40% of salary for non-metro cities (owner-unverified).'),
  ),
  'SALARY.GRATUITY.CAP': cite(
    's.10(10)',
    ITA,
    A('A-050', 'Gratuity exemption ceiling of Rs 20,00,000 (owner-unverified).'),
  ),
  'SALARY.COMMUTED_PENSION.CAP': cite(
    's.10(10A)',
    ITA,
    A(
      'A-051',
      'Commuted pension exemption is fraction-based; a nominal high cap prevents overflow (owner-unverified).',
    ),
  ),
  'SALARY.LEAVE_ENCASHMENT.CAP': cite(
    's.10(10AA)',
    ITA,
    A(
      'A-052',
      'Leave encashment exemption ceiling of Rs 25,00,000 for non-government employees (owner-unverified).',
    ),
  ),
  'SALARY.RETRENCHMENT.CAP': cite(
    's.10(10B)',
    ITA,
    A('A-053', 'Retrenchment compensation exemption ceiling of Rs 10,00,000 (owner-unverified).'),
  ),
  'SALARY.VRS.CAP': cite(
    's.10(10C)',
    ITA,
    A('A-054', 'VRS compensation exemption ceiling of Rs 5,00,000 (owner-unverified).'),
  ),
  'TAX.SLABS.OLD': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    'Old-regime slabs for an individual below 60.',
  ),
  'TAX.SLABS.OLD.SENIOR': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A('A-011', 'Old-regime slabs for a resident individual aged 60 or above but below 80.'),
  ),
  'TAX.SLABS.OLD.SUPER_SENIOR': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A('A-011', 'Old-regime slabs for a resident individual aged 80 or above.'),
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
      'Old-regime surcharge up to 37%. The 15% cap on tax on gains under ss.111A, 112 and 112A, and their exclusion from the 25%/37% band test, apply when the case has such gains (A-074); the same 15% cap applies to the tax on dividend income (A-257).',
    ),
  ),
  'CG.PERIOD.FROM': cite(
    's.2(42A), s.45',
    ITA,
    A('A-060', 'Capital gains are computed for transfers in FY 2025-26 only (owner-unverified).'),
  ),
  'CG.PERIOD.TO': cite(
    's.2(42A), s.45',
    ITA,
    A('A-060', 'Capital gains are computed for transfers in FY 2025-26 only (owner-unverified).'),
  ),
  'CG.RATE_CHANGE_DATE': cite(
    'Finance (No.2) Act 2024 (rates from 23 July 2024)',
    FA25,
    A(
      'A-061',
      'Transfers before 23 July 2024 use earlier rates and are blocked (owner-unverified).',
    ),
  ),
  'CG.RATE.STCG_111A': cite(
    's.111A',
    ITA,
    A(
      'A-061',
      'Short-term gain on listed equity or equity-oriented fund with STT at 20% (owner-unverified).',
    ),
  ),
  'CG.RATE.LTCG_112A': cite(
    's.112A',
    ITA,
    A(
      'A-061',
      'Long-term gain on listed equity or equity-oriented fund with STT at 12.5% above the annual exemption (owner-unverified).',
    ),
  ),
  'CG.RATE.LTCG_112': cite(
    's.112',
    ITA,
    A('A-062', 'Other long-term gains at 12.5% without indexation (owner-unverified).'),
  ),
  'CG.RATE.LTCG_112_INDEXED': cite(
    's.112 proviso',
    ITA,
    A(
      'A-065',
      'Land or building acquired before 23 July 2024: resident individual or HUF may use indexed cost at 20%; the lower tax is applied (owner-unverified).',
    ),
  ),
  'CG.LTCG_112A.EXEMPTION': cite(
    's.112A',
    ITA,
    A('A-061', 'Annual exemption of Rs 1,25,000 on s.112A gains (owner-unverified).'),
  ),
  'CG.HOLDING_MONTHS.LISTED': cite(
    's.2(42A)',
    ITA,
    A('A-063', 'Listed securities are long-term when held more than 12 months (owner-unverified).'),
  ),
  'CG.HOLDING_MONTHS.OTHER': cite(
    's.2(42A)',
    ITA,
    A('A-063', 'Other assets are long-term when held more than 24 months (owner-unverified).'),
  ),
  'CG.SURCHARGE_CAP': cite(
    'provisos to ss.111A, 112, 112A',
    ITA,
    A(
      'A-066',
      'Surcharge on tax on these capital gains is capped at 15%; marginal relief on the combined amount is not applied (owner-unverified).',
    ),
  ),
  'CG.RATE.VDA_115BBH': cite(
    's.115BBH',
    ITA,
    A(
      'A-073',
      'Income from transfer of a virtual digital asset is taxed at 30% on consideration less cost of acquisition, with no other deduction, no set-off of loss, no carry-forward and no basic-exemption adjustment; no s.87A rebate and no 15% surcharge cap are assumed, so the income counts toward the 25% and 37% band test (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54.COST_CAP': cite(
    'ss.54(1) and 54F(1) provisos (Finance Act 2023)',
    ITA,
    A(
      'A-070',
      'Cost of the new residential house is recognised up to Rs 10 crore for ss.54 and 54F (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54EC.CAP': cite(
    's.54EC(1) proviso',
    ITA,
    A(
      'A-071',
      'Investment in specified bonds is exempt up to Rs 50 lakh in a financial year; only land or building gains qualify (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54.MONTHS_BEFORE': cite(
    's.54(1), s.54F(1)',
    ITA,
    A('A-072', 'New house bought one year before the transfer qualifies (owner-unverified).'),
  ),
  'CG.EXEMPTION_54.MONTHS_AFTER_PURCHASE': cite(
    's.54(1), s.54F(1)',
    ITA,
    A(
      'A-072',
      'New house bought within two years after the transfer qualifies (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54.MONTHS_AFTER_CONSTRUCTION': cite(
    's.54(1), s.54F(1)',
    ITA,
    A(
      'A-072',
      'New house constructed within three years after the transfer qualifies (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54EC.MONTHS_AFTER': cite(
    's.54EC(1)',
    ITA,
    A('A-071', 'Bonds must be bought within six months after the transfer (owner-unverified).'),
  ),
  'CG.EXEMPTION_54B.MONTHS_AFTER': cite(
    's.54B(1)',
    ITA,
    A(
      'A-077',
      'New agricultural land is bought within two years after the transfer (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54D.MONTHS_AFTER': cite(
    's.54D(1)',
    ITA,
    A(
      'A-078',
      'Land or a building for the industrial undertaking is bought or built within three years after the compensation is received; the transfer date stands in for the receipt date (owner-unverified).',
    ),
  ),
  'CG.EXEMPTION_54G.MONTHS_BEFORE': cite(
    's.54G(1)',
    ITA,
    A('A-079', 'New assets bought one year before the transfer qualify (owner-unverified).'),
  ),
  'CG.EXEMPTION_54G.MONTHS_AFTER': cite(
    's.54G(1)',
    ITA,
    A(
      'A-079',
      'New assets bought or built within three years after the transfer qualify (owner-unverified).',
    ),
  ),
  'CG.LOSS_CARRY_FORWARD_YEARS': cite(
    's.74',
    ITA,
    A('A-064', 'Capital losses are carried forward for eight assessment years (owner-unverified).'),
  ),
  'BP.DEPRECIATION.BLOCKS': cite(
    's.32(1)(ii), Rule 5 and Appendix I',
    ITA,
    A(
      'A-090',
      'Depreciation rates per block of assets (owner-unverified): buildings 5%/10%/40%, furniture 10%, plant and machinery 15%, motor vehicles 15%/30%, computers and software 40%, intangibles 25%, ships 20%. Additional depreciation (s.32(1)(iia)), the 40% and 60% plant blocks and the pollution-control blocks are not in this release.',
    ),
  ),
  'BP.DEPRECIATION.HALF_RATE_DAYS': cite(
    's.32(1) second proviso',
    ITA,
    A('A-090', 'An asset used for fewer than 180 days in the year earns half the rate.'),
  ),
  'BP.LOSS_CARRY_FORWARD_YEARS': cite(
    's.72(3)',
    ITA,
    A('A-092', 'A business loss is carried forward for eight assessment years (owner-unverified).'),
  ),
  'BP.SPECULATIVE_LOSS_CARRY_FORWARD_YEARS': cite(
    's.73(4)',
    ITA,
    A(
      'A-092',
      'A speculative loss is carried forward for four assessment years (owner-unverified).',
    ),
  ),
  'CG.CII': cite(
    's.48 Explanation, notified Cost Inflation Index',
    ITA,
    A(
      'A-062',
      'Cost Inflation Index 2001-02 to 2025-26 (owner-unverified; verify FY 2025-26 notification).',
    ),
  ),
  'SURCHARGE.BANDS.NEW': cite(
    'Finance Act 2025, First Schedule Part III',
    FA25,
    A(
      'A-012',
      'New-regime surcharge capped at 25%. The 15% cap on tax on gains under ss.111A, 112 and 112A, and their exclusion from the 25%/37% band test, apply when the case has such gains (A-074); the same 15% cap applies to the tax on dividend income (A-257).',
    ),
  ),
  'SURCHARGE.MARGINAL_RELIEF': cite(
    'Finance Act 2025, First Schedule proviso',
    FA25,
    A('A-004', 'Marginal relief at the surcharge thresholds.'),
  ),
  'CESS.RATE': cite('Finance Act 2025, First Schedule', FA25, 'Health and education cess at 4%.'),
  'DEDUCTION.ALLOWED.OLD': cite(
    'Chapter VI-A',
    ITA,
    A('A-014', 'Deductions modelled in the old regime including expanded 80D and 80G categories.'),
  ),
  'DEDUCTION.ALLOWED.NEW': cite(
    's.115BAC(2)',
    ITA,
    A('A-015', 'New regime allows ss.80CCD(1B) and 80CCD(2) among modelled deductions.'),
  ),
  'DEDUCTION.80C.CAP': cite(
    's.80CCE',
    ITA,
    'Aggregate cap Rs 1,50,000 across ss.80C, 80CCC and 80CCD(1).',
  ),
  'DEDUCTION.80CCE.CAP': cite(
    's.80CCE',
    ITA,
    'Rs 1,50,000 aggregate cap for ss.80C, 80CCC and 80CCD(1).',
  ),
  'DEDUCTION.80CCC.CAP': cite(
    's.80CCC',
    ITA,
    A('A-014', 'Pension-fund contribution; subject to the s.80CCE aggregate cap.'),
  ),
  'DEDUCTION.80CCD1.CAP': cite(
    's.80CCD(1)',
    ITA,
    A('A-014', 'Employee NPS contribution; subject to the s.80CCE aggregate cap.'),
  ),
  'DEDUCTION.80CCD1B.CAP': cite(
    's.80CCD(1B)',
    ITA,
    'Additional employee NPS deduction up to Rs 50,000 over and above s.80CCE.',
  ),
  'DEDUCTION.80D.SELF_FAMILY.CAP': cite(
    's.80D',
    ITA,
    A('A-014', 'Medical-insurance premium for self/family up to Rs 25,000.'),
  ),
  'DEDUCTION.80D.SELF_FAMILY.SENIOR_CAP': cite(
    's.80D',
    ITA,
    A(
      'A-014',
      'Medical-insurance premium for self/family where any member is a senior citizen, up to Rs 50,000.',
    ),
  ),
  'DEDUCTION.80D.PARENTS.CAP': cite(
    's.80D',
    ITA,
    A('A-014', 'Medical-insurance premium for parents up to Rs 25,000.'),
  ),
  'DEDUCTION.80D.PARENTS.SENIOR_CAP': cite(
    's.80D',
    ITA,
    A('A-014', 'Medical-insurance premium for senior-citizen parents up to Rs 50,000.'),
  ),
  'DEDUCTION.80D.PREVENTIVE.CAP': cite(
    's.80D',
    ITA,
    A('A-014', 'Preventive health check-up up to Rs 5,000 within the overall 80D limits.'),
  ),
  'DEDUCTION.80TTA.CAP': cite('s.80TTA', ITA, 'Savings-account interest up to Rs 10,000.'),
  'DEDUCTION.80TTA.BASE': cite(
    's.80TTA',
    ITA,
    A('A-010', 'Base is savings-bank interest only; fixed-deposit interest is excluded.'),
  ),
  'DEDUCTION.80TTB.CAP': cite(
    's.80TTB',
    ITA,
    A('A-014', 'Senior-citizen deposit interest up to Rs 50,000.'),
  ),
  'DEDUCTION.80CCD2.CAP': cite(
    's.80CCD(2); s.17(2)(vii)',
    ITA,
    A(
      'A-015',
      'Rs 7,50,000 aggregate employer-contribution ceiling; employer-type percentage of Basic+DA applies.',
    ),
  ),
  'DEDUCTION.80CCD2.GOVT_LIMIT_PERCENT': cite(
    's.80CCD(2)',
    ITA,
    A('A-015', 'Central/State government employer: 14% of salary (Basic + DA).'),
  ),
  'DEDUCTION.80CCD2.OTHER_LIMIT_PERCENT': cite(
    's.80CCD(2)',
    ITA,
    A('A-015', 'Any other employer: 10% of salary (Basic + DA).'),
  ),
  'DEDUCTION.80G.CASH_LIMIT': cite(
    's.80G',
    ITA,
    A('A-014', 'Cash donation above Rs 2,000 is not deductible.'),
  ),
  'DEDUCTION.80G.CATEGORIES': cite(
    's.80G',
    ITA,
    A(
      'A-014',
      'Donation categories with 100%/50% deduction and 10% of adjusted gross total income qualifying limit.',
    ),
  ),
  'DEDUCTION.GROUPS': cite('s.80CCE', ITA, 'Aggregate cap across related Chapter VI-A sections.'),
  'FAMILY_PENSION.DEDUCTION.CAP': cite(
    's.57(iia)',
    ITA,
    A('A-014', 'Family-pension deduction lower of Rs 15,000 or one-third of the pension.'),
  ),
  'FAMILY_PENSION.DEDUCTION.RATE': cite(
    's.57(iia)',
    ITA,
    A('A-014', 'One-third of family pension for the purpose of the deduction cap.'),
  ),
  'CREDITS.APPLIED_TYPES': cite(
    'ss.190-199, 207-210, 140A',
    ITA,
    'TDS, TCS, advance tax and self-assessment tax are credited.',
  ),
  'CREDITS.REFUND_EXCESS': cite('s.237', ITA, 'Excess credit is refundable.'),
  'PRESUMPTIVE.44AD.LIMIT': cite(
    's.44AD(1)',
    ITA,
    A(
      'A-028',
      'Turnover up to Rs 2 crore; eligibility is not tested beyond the released limits (resident individual, HUF or firm other than an LLP, no agency business).',
    ),
  ),
  'PRESUMPTIVE.44AD.LIMIT_MOSTLY_DIGITAL': cite(
    's.44AD(1) first proviso',
    ITA,
    'Limit rises to Rs 3 crore when cash receipts are at most 5% of total receipts.',
  ),
  'PRESUMPTIVE.44AD.OTHER_SHARE_FOR_HIGHER_LIMIT': cite(
    's.44AD(1) first proviso',
    ITA,
    'Cash receipts of at most 5% of total receipts.',
  ),
  'PRESUMPTIVE.44AD.RATE_DIGITAL': cite(
    's.44AD(1)',
    ITA,
    '6% of turnover received by account payee cheque or draft, ECS or other prescribed electronic mode before the due date of filing.',
  ),
  'PRESUMPTIVE.44AD.RATE_OTHER': cite('s.44AD(1)', ITA, '8% of any other turnover.'),
  'PRESUMPTIVE.44ADA.LIMIT': cite(
    's.44ADA(1)',
    ITA,
    A(
      'A-028',
      'Gross receipts up to Rs 50 lakh; the eligible professions are not checked (the preparer supplies the nature code).',
    ),
  ),
  'PRESUMPTIVE.44ADA.LIMIT_MOSTLY_DIGITAL': cite(
    's.44ADA(1) proviso',
    ITA,
    'Limit rises to Rs 75 lakh when cash receipts are at most 5% of total receipts.',
  ),
  'PRESUMPTIVE.44ADA.OTHER_SHARE_FOR_HIGHER_LIMIT': cite(
    's.44ADA(1) proviso',
    ITA,
    'Cash receipts of at most 5% of total receipts.',
  ),
  'PRESUMPTIVE.44ADA.RATE': cite('s.44ADA(1)', ITA, '50% of gross receipts.'),
  'PRESUMPTIVE.44AE.MAX_VEHICLES': cite(
    's.44AE(1)',
    ITA,
    'At most ten goods carriages owned or hired at any time in the year.',
  ),
  'PRESUMPTIVE.44AE.HEAVY_THRESHOLD_KG': cite(
    's.44AE(2) Explanation',
    ITA,
    'Heavy goods vehicle: gross vehicle weight above 12,000 kg.',
  ),
  'PRESUMPTIVE.44AE.HEAVY_PER_TONNE_MONTH': cite(
    's.44AE(2)',
    ITA,
    A(
      'A-029',
      'Rs 1,000 per tonne of gross vehicle weight per month, part tonnes rounded up; ownership months are supplied per vehicle.',
    ),
  ),
  'PRESUMPTIVE.44AE.OTHER_PER_MONTH': cite(
    's.44AE(2)',
    ITA,
    'Rs 7,500 per month for a goods carriage other than a heavy one; a part month counts as a full month.',
  ),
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
  'HP.LOSS_CARRY_FORWARD_YEARS': cite(
    's.71B',
    ITA,
    A(
      'A-026',
      'A house property loss is carried forward for eight assessment years immediately following the year it was first computed; an older balance lapses (warning HP_LOSS_LAPSED).',
    ),
  ),
  'ROUNDING.POLICIES': cite(
    'ss.288A, 288B; rule 119A(c)',
    ITA,
    A(
      'A-018',
      'Total income and tax/refund rounded to the nearest Rs 10 with paise ignored; the base of every interest charge (234A, 234B, 234C shortfalls) is rounded down to a multiple of Rs 100 under rule 119A(c); the stages interact with later tax steps as the engine orders them.',
    ),
  ),
  'INTEREST.PROVISIONS': cite(
    'ss.234A, 234B, 234C',
    ITA,
    A(
      'A-005',
      '234A runs from the day after the due date to filing; 234B from 1 April to filing with the 90% and Rs 10,000 tests; 234C uses 3/3/3/1 months with 12%/36% provisos. The 234C provisos exclude the tax on capital gains and dated dividends that arose after an instalment date when it is paid later (A-258); bases are rounded down to Rs 100 (rule 119A(c)). Not modelled: lottery winnings, undated dividends with later payments (blocked), and self-assessment tax paid before filing reducing the 234B base.',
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

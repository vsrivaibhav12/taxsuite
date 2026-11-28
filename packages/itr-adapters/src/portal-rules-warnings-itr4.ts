import type {
  BusinessRule,
  BusinessValidationContext,
  ValidationIssue,
} from '@taxsuite/validation';
import { ITR4_VALIDATION_RULES_RELEASE } from './portal-rules-business';
import type { CategoryFinding } from './portal-rules-warnings';

/**
 * Category B and D rules of "ITR 4 - Validation Rules for AY 2026-27" that can be read from the
 * payload. Neither category stops the upload, so findings are WARNINGs the reviewer must see.
 * B3 (PAN-Aadhaar linkage) and B10 to B13 (Form 10-IEA against the department database) depend
 * on data held by the portal and are not evaluated.
 */
type Json = Record<string, unknown>;

function node(value: unknown): Json | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function list(value: unknown): Json[] {
  return Array.isArray(value)
    ? value.map(node).filter((item): item is Json => item !== undefined)
    : [];
}

function num(parent: Json | undefined, key: string): number {
  const value = parent?.[key];
  return typeof value === 'number' ? value : 0;
}

const SPECIAL_RATE_TDS = ['194B', '194BB', '194BA', '194IA', '194IC', '194LA', '194S'];
const NON_RESIDENT_TDS = new Set([
  '194E',
  '194LB',
  '194LC',
  '194LBA(a)',
  '194LBA(b)',
  '194LBA(c)',
  '195',
  '196A',
  '196B',
  '196C',
  '196D',
  '196D(1A)',
]);

export function checkCategoryBDItr4(payload: unknown): CategoryFinding[] {
  const itr = node(node(node(payload)?.['ITR'])?.['ITR4']);
  if (!itr) return [];
  const base = '/ITR/ITR4';
  const out: CategoryFinding[] = [];
  const inc = node(itr['IncomeDeductions']);

  // B1: income chargeable under business equals the presumptive income offered.
  const bp = node(itr['ScheduleBP']);
  const ad = node(bp?.['PersumptiveInc44AD']);
  const ada = node(bp?.['PersumptiveInc44ADA']);
  const ae = node(bp?.['PersumptiveInc44AE']);
  if (ad || ada || ae) {
    const offered =
      num(ad, 'TotPersumptiveInc44AD') +
      num(ada, 'TotPersumptiveInc44ADA') +
      num(ae, 'IncChargeableUnderBus');
    const business = num(inc, 'IncomeFromBusinessProf');
    if (business !== offered) {
      out.push({
        category: 'B',
        serial: 1,
        pointer: `${base}/IncomeDeductions/IncomeFromBusinessProf`,
        message: `Business income ${business} differs from the presumptive income offered ${offered}`,
      });
    }
  }

  const salaryTds = num(node(itr['TDSonSalaries']), 'TotalTDSonSalaries');
  const grossSalary = num(inc, 'GrossSalary');
  if (salaryTds > grossSalary) {
    out.push({
      category: 'B',
      serial: 2,
      pointer: `${base}/TDSonSalaries/TotalTDSonSalaries`,
      message: `TDS on salary ${salaryTds} exceeds the gross salary ${grossSalary}`,
    });
  }

  if (!node(itr['PersonalInfo'])?.['AadhaarCardNo']) {
    out.push({
      category: 'B',
      serial: 4,
      pointer: `${base}/PersonalInfo/AadhaarCardNo`,
      message:
        'No Aadhaar number is quoted; s.139AA requires it where applicable, and PAN-Aadhaar linkage is checked by the portal',
    });
  }

  if (inc && inc['TotalIncome'] === 0) {
    out.push({
      category: 'B',
      serial: 5,
      pointer: `${base}/IncomeDeductions/TotalIncome`,
      message: 'A nil return: check AIS and Form 26AS for income and tax credits before filing',
    });
  }

  const schedules = [
    {
      rows: list(node(itr['TDSonOthThanSals'])?.['TDSonOthThanSalDtls']),
      schedule: 'TDSonOthThanSals/TDSonOthThanSalDtls',
      special: 6,
      abroad: 8,
      specialCodes: new Set(SPECIAL_RATE_TDS),
    },
    {
      rows: list(node(itr['ScheduleTDS3Dtls'])?.['TDS3Details']),
      schedule: 'ScheduleTDS3Dtls/TDS3Details',
      special: 7,
      abroad: 9,
      specialCodes: new Set([...SPECIAL_RATE_TDS, '194R']),
    },
  ];
  for (const { rows, schedule, special, abroad, specialCodes } of schedules) {
    rows.forEach((row, index) => {
      const code = String(row['TDSSection'] ?? '').trim();
      const pointer = `${base}/${schedule}/${index}/TDSSection`;
      if (specialCodes.has(code)) {
        out.push({
          category: 'B',
          serial: special,
          pointer,
          message: `TDS section ${code} indicates income at special rates, for which ITR-4 is not available`,
        });
      }
      if (NON_RESIDENT_TDS.has(code)) {
        out.push({
          category: 'B',
          serial: abroad,
          pointer,
          message: `TDS section ${code} indicates a non-resident or foreign-source payment, for which ITR-4 is not available`,
        });
      }
    });
  }

  const relief = num(node(itr['TaxComputation']), 'Section89');
  if (relief > 0) {
    out.push({
      category: 'D',
      serial: 1,
      pointer: `${base}/TaxComputation/Section89`,
      message: `Relief under s.89(1) of ${relief} is claimed; Form 10E must be furnished or the claim may not be allowed`,
    });
  }
  const gg = num(node(inc?.['DeductUndChapVIA']), 'Section80GG');
  if (gg > 60000) {
    out.push({
      category: 'D',
      serial: 2,
      pointer: `${base}/IncomeDeductions/DeductUndChapVIA/Section80GG`,
      message: `Deduction under s.80GG of ${gg} is above Rs 5,000 a month for twelve months (60,000); it is also limited to the rent actually paid`,
    });
  }
  return out;
}

export const ITR4_CATEGORY_BD_BUSINESS_RULES: readonly BusinessRule[] = Object.freeze(
  (
    [
      ['B', 1],
      ['B', 2],
      ['B', 4],
      ['B', 5],
      ['B', 6],
      ['B', 7],
      ['B', 8],
      ['B', 9],
      ['D', 1],
      ['D', 2],
    ] as const
  ).map(([category, serial]): BusinessRule => {
    return Object.freeze({
      code: `ITR4_AY2026_27_${category}${String(serial).padStart(3, '0')}`,
      description: `ITR-4 validation rule ${category}${serial}`,
      evaluate(payload: unknown, context: BusinessValidationContext): ValidationIssue[] {
        if (context.formCode !== 'ITR-4') return [];
        return checkCategoryBDItr4(payload)
          .filter((finding) => finding.category === category && finding.serial === serial)
          .map((finding) => ({
            code: `PORTAL_RULE_${category}${finding.serial}`,
            path: finding.pointer,
            message: finding.message,
            severity: 'WARNING' as const,
            source: `${ITR4_VALIDATION_RULES_RELEASE.releaseId}:${ITR4_VALIDATION_RULES_RELEASE.sourceVersion}:${category}${finding.serial}`,
          }));
      },
    });
  }),
);

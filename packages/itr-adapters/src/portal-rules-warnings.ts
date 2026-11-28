import type {
  BusinessRule,
  BusinessValidationContext,
  ValidationIssue,
} from '@taxsuite/validation';
import { ITR1_VALIDATION_RULES_RELEASE } from './portal-rules-business';

/**
 * Category B and D rules of "ITR 1 - Validation Rules for AY 2026-27" that can be read from the
 * payload. Neither category stops the upload, so findings are WARNINGs the reviewer must see:
 *  - Category B: the return may be treated as defective (s.139(9)) or the taxpayer is outside ITR-1.
 *  - Category D: a claim may be disallowed unless the claim form accompanies the return.
 *
 * Serial numbers are those printed in the document (see the catalogue). Rules B1, B2 (Aadhaar
 * linkage is checked by the portal against the PAN database) are reported only as a reminder when
 * no Aadhaar number is in the payload.
 */
export interface CategoryFinding {
  category: 'B' | 'D';
  serial: number;
  pointer: string;
  message: string;
}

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

/** TDS section codes that point to income taxed at special rates (rules B3 and B4). */
const SPECIAL_RATE_TDS = new Set(['194B', '194BB', '194BA', '194IA', '194IC', '194LA', '194S']);
/** TDS section codes for non-resident or foreign-source payments (rules B5 and B6). */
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
/** TDS section codes for which ITR-1 is not applicable (rules B7 and B8). */
const NOT_ITR1_TDS = new Set(['194Q', '194C', '194R']);

export function checkCategoryBD(payload: unknown): CategoryFinding[] {
  const root = node(node(payload)?.['ITR']);
  const itr = node(root?.['ITR1']);
  if (!itr) return [];
  const base = '/ITR/ITR1';
  const out: CategoryFinding[] = [];

  const personal = node(node(itr['PersonalInfo']));
  if (!personal?.['AadhaarCardNo']) {
    out.push({
      category: 'B',
      serial: 2,
      pointer: `${base}/PersonalInfo/AadhaarCardNo`,
      message:
        'No Aadhaar number is quoted; s.139AA requires it where applicable, and PAN-Aadhaar linkage is checked by the portal',
    });
  }

  const sections: Array<{
    rows: Json[];
    schedule: string;
    special: number;
    abroad: number;
    notItr1: number;
  }> = [
    {
      rows: list(node(itr['TDSonOthThanSals'])?.['TDSonOthThanSal']),
      schedule: 'TDSonOthThanSals/TDSonOthThanSal',
      special: 3,
      abroad: 5,
      notItr1: 7,
    },
    {
      rows: list(node(itr['ScheduleTDS3Dtls'])?.['TDS3Details']),
      schedule: 'ScheduleTDS3Dtls/TDS3Details',
      special: 4,
      abroad: 6,
      notItr1: 8,
    },
  ];
  for (const { rows, schedule, special, abroad, notItr1 } of sections) {
    rows.forEach((row, index) => {
      const code = String(row['TDSSection'] ?? '').trim();
      const pointer = `${base}/${schedule}/${index}/TDSSection`;
      if (SPECIAL_RATE_TDS.has(code)) {
        out.push({
          category: 'B',
          serial: special,
          pointer,
          message: `TDS section ${code} indicates income at special rates, for which ITR-1 is not available`,
        });
      }
      if (NON_RESIDENT_TDS.has(code)) {
        out.push({
          category: 'B',
          serial: abroad,
          pointer,
          message: `TDS section ${code} indicates a non-resident or foreign-source payment, for which ITR-1 is not available`,
        });
      }
      if (NOT_ITR1_TDS.has(code)) {
        out.push({
          category: 'B',
          serial: notItr1,
          pointer,
          message: `TDS section ${code} is not applicable to ITR-1`,
        });
      }
    });
  }

  const salaryTds = num(node(itr['TDSonSalaries']), 'TotalTDSonSalaries');
  const grossSalary = num(node(itr['ITR1_IncomeDeductions']), 'GrossSalary');
  if (salaryTds > grossSalary) {
    out.push({
      category: 'B',
      serial: 9,
      pointer: `${base}/TDSonSalaries/TotalTDSonSalaries`,
      message: `TDS on salary ${salaryTds} exceeds the gross salary ${grossSalary}`,
    });
  }

  const relief = num(node(itr['ITR1_TaxComputation']), 'Section89');
  if (relief > 0) {
    out.push({
      category: 'D',
      serial: 1,
      pointer: `${base}/ITR1_TaxComputation/Section89`,
      message: `Relief under s.89(1) of ${relief} is claimed; Form 10E must be furnished or the claim may not be allowed`,
    });
  }
  return out;
}

/**
 * One warning-level rule per Category B/D serial, so the reviewer sees which numbered rule of the
 * department document each finding comes from.
 */
export const ITR1_CATEGORY_BD_BUSINESS_RULES: readonly BusinessRule[] = Object.freeze(
  (
    [
      ['B', 2],
      ['B', 3],
      ['B', 4],
      ['B', 5],
      ['B', 6],
      ['B', 7],
      ['B', 8],
      ['B', 9],
      ['D', 1],
    ] as const
  ).map(([category, serial]): BusinessRule => {
    return Object.freeze({
      code: `ITR1_AY2026_27_${category}${String(serial).padStart(3, '0')}`,
      description: `ITR-1 validation rule ${category}${serial}`,
      evaluate(payload: unknown, context: BusinessValidationContext): ValidationIssue[] {
        if (context.formCode !== 'ITR-1') return [];
        return checkCategoryBD(payload)
          .filter((finding) => finding.category === category && finding.serial === serial)
          .map((finding) => ({
            code: `PORTAL_RULE_${category}${finding.serial}`,
            path: finding.pointer,
            message: finding.message,
            severity: 'WARNING' as const,
            source: `${ITR1_VALIDATION_RULES_RELEASE.releaseId}:${ITR1_VALIDATION_RULES_RELEASE.sourceVersion}:${category}${finding.serial}`,
          }));
      },
    });
  }),
);

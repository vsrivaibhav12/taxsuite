import type { TaxComputationOutput } from '@taxsuite/domain';
import { parseMoney } from '@taxsuite/tax-engine';
import type { DraftBuilder } from './itr1-ay2026-27';

/**
 * Schedule VIA of ITR-3 (assumption A-113, owner-unverified): the Chapter VI-A deductions the
 * engine claimed and allowed, section by section, with the part totals the form states and
 * Part B-TI repeats. The engine models 80C, 80CCC, 80CCD(1), 80CCD(1B), 80CCD(2), 80D, 80E, 80G,
 * 80TTA and 80TTB; every other section is zero.
 * The sub-schedules behind a claim (Schedules 80C, 80D, 80G and the others) are not built.
 */
const SECTIONS: Array<[string, string]> = [
  ['80C', 'Section80C'],
  ['80CCC', 'Section80CCC'],
  ['80CCD1', 'Section80CCDEmployeeOrSE'],
  ['80CCD1B', 'Section80CCD1B'],
  ['80CCD2', 'Section80CCDEmployer'],
  ['80D', 'Section80D'],
  ['80E', 'Section80E'],
  ['80G', 'Section80G'],
  ['80TTA', 'Section80TTA'],
  ['80TTB', 'Section80TTB'],
];

const PART_B = [
  'Section80C',
  'Section80CCC',
  'Section80CCDEmployeeOrSE',
  'Section80CCD1B',
  'Section80CCDEmployer',
  'Section80D',
  'Section80DD',
  'Section80DDB',
  'Section80E',
  'Section80EE',
  'Section80EEA',
  'Section80EEB',
  'Section80G',
  'Section80GG',
  'Section80GGA',
  'Section80GGC',
];
const PART_CA_AND_D = ['Section80TTA', 'Section80TTB', 'Section80U', 'AnyOthSec80CCH'];
const PART_C = [
  'Section80IA',
  'Section80IAB',
  'Section80IB',
  'Section80IBA',
  'Section80IC',
  'Section80JJA',
  'Section80JJAA',
  'Section80QQB',
  'Section80RRB',
];

const whole = (value: string | undefined): number =>
  parseMoney(value ?? '0')
    .toDecimalPlaces(0, 4)
    .toNumber();

export interface ViaResult {
  /** Part B plus Parts CA and D, whole rupees, as Part B-TI item 12(a). */
  partBAndCaD: number;
  /** Part C, whole rupees, as Part B-TI item 12(b). */
  partC: number;
}

export function mapScheduleVia(
  b: DraftBuilder,
  via: string,
  detail: NonNullable<TaxComputationOutput['selectedRegimeDetail']>,
  deductionsAllowed: string,
): ViaResult {
  const allowedByField = new Map(
    SECTIONS.map(([code, field]) => [field, whole(detail.deductionsAllowedByCode[code])]),
  );
  const claimedByField = new Map(
    SECTIONS.map(([code, field]) => [field, whole(detail.deductionsClaimedByCode[code])]),
  );
  const write = (group: 'DeductUndChapVIA' | 'UsrDeductUndChapVIA', fields: string[]): number => {
    const values = group === 'DeductUndChapVIA' ? allowedByField : claimedByField;
    let total = 0;
    for (const field of fields) {
      const amount = values.get(field) ?? 0;
      total += amount;
      b.set(
        `${via}/${group}/${field}`,
        amount,
        'MAPPED_DERIVED',
        group === 'DeductUndChapVIA' ? 'deductionsAllowedByCode' : 'deductionsClaimedByCode',
      );
    }
    return total;
  };
  const totals = {} as Record<'DeductUndChapVIA' | 'UsrDeductUndChapVIA', ViaResult>;
  for (const group of ['DeductUndChapVIA', 'UsrDeductUndChapVIA'] as const) {
    const partB = write(group, PART_B);
    const partCaD = write(group, PART_CA_AND_D);
    const partC = write(group, PART_C);
    b.set(`${via}/${group}/TotPartBchapterVIA`, partB, 'MAPPED_DERIVED', 'sum of Part B');
    b.set(
      `${via}/${group}/TotPartCAandDchapterVIA`,
      partCaD,
      'MAPPED_DERIVED',
      'sum of Parts CA and D',
    );
    b.set(`${via}/${group}/TotPartCchapterVIA`, partC, 'MAPPED_DERIVED', 'sum of Part C');
    b.set(
      `${via}/${group}/TotalChapVIADeductions`,
      partB + partCaD + partC,
      'MAPPED_DERIVED',
      'sum of the parts',
    );
    totals[group] = { partBAndCaD: partB + partCaD, partC };
  }
  const allowed = totals.DeductUndChapVIA;
  if (allowed.partBAndCaD + allowed.partC !== whole(deductionsAllowed)) {
    b.gap(
      `${via}/DeductUndChapVIA/TotalChapVIADeductions`,
      'ROUNDING_POLICY_REQUIRED',
      'deductionsAllowed',
      `The section figures add to ${allowed.partBAndCaD + allowed.partC} but the engine allowed ${whole(deductionsAllowed)}; a section the engine allowed has no row in Schedule VIA, or a rounding policy is needed`,
    );
  }
  return allowed;
}

import type { TaxCaseInput, TaxCredit } from '@taxsuite/domain';
import { parseMoney } from '@taxsuite/tax-engine';
import { text, type DraftBuilder } from './itr1-ay2026-27';

/**
 * The schedules behind Part B-TTI's taxes paid, as ITR-3 states them (assumption A-112,
 * owner-unverified): Schedule TDS1 (tax deducted on salary), TDS2 (tax deducted on other income),
 * TCS and IT (advance and self-assessment challans). Each row comes from a recorded credit; a
 * credit that lacks what the row needs is a reported gap, never a guess.
 *
 * Credit conventions (credit.details, all optional except where the schedule needs them):
 * - TDS on salary: the credit's deductor name equals the salary entry's name and that entry holds
 *   details.employerTan.
 * - TDS on other income: details.deductorTan, details.section (the portal code, for example 94A,
 *   94C, 94J-B, 193 or 194; 194A is accepted for 94A), details.grossAmount, details.headOfIncome
 *   (HP, BP, CG, OS, EI or NA) and, when more tax was deducted than is claimed, details.taxDeducted.
 * - TCS: details.collectorTan and, when more was collected than is claimed, details.collected.
 * - Advance and self-assessment tax: reference written as BSRCODE/SERIAL, and a payment date.
 */
const TDS_SECTIONS = new Set([
  '92A',
  '92B',
  '92C',
  '192A',
  '193',
  '194',
  '94A',
  '94B',
  '94BA',
  '4BB',
  '94C',
  '94D',
  '4DA',
  '94E',
  '4EE',
  '4F',
  '4G',
  '4H',
  '4-IA',
  '4-IB',
  '4IA',
  '4IB',
  '4IC',
  '94J-A',
  '94J-B',
  '94K',
  '4LA',
  '4LB',
  '4LC1',
  '4LC2',
  '4LC3',
  '4BA1',
  '4BA2',
  'LBA1',
  'LBA2',
  'LBA3',
  'LBB',
  '94R',
  '94S',
  '94B-P',
  '94R-P',
  '94S-P',
  'LBC',
  '4LD',
  '94M',
  '94N',
  '94N-F',
  '94N-C',
  '94N-FT',
  '94O',
  '94P',
  '94Q',
  '195',
  '96A',
  '96B',
  '96C',
  '96D',
  '96DA',
  '94BA-P',
  '94T',
]);
const HEADS = new Set(['HP', 'BP', 'CG', 'OS', 'EI', 'NA']);

const whole = (value: string | undefined): number =>
  parseMoney(value ?? '0')
    .toDecimalPlaces(0, 4)
    .toNumber();

/** The portal's section code for what the preparer wrote: 194A becomes 94A. */
export function portalTdsSection(section: unknown): string | undefined {
  if (typeof section !== 'string') return undefined;
  const code = section.trim().toUpperCase();
  if (TDS_SECTIONS.has(code)) return code;
  if (/^1\d{2}[A-Z0-9-]*$/.test(code) && TDS_SECTIONS.has(code.slice(1))) return code.slice(1);
  return undefined;
}

function detail(credit: TaxCredit, key: string): unknown {
  return (credit.details ?? {})[key];
}

export function mapTaxesPaidSchedules(b: DraftBuilder, base: string, input: TaxCaseInput): void {
  const salaryByName = new Map(
    input.incomeItems
      .filter((item) => item.headCode === 'SALARY')
      .map((item) => [(item.sourceName ?? '').trim().toLowerCase(), item]),
  );

  // ---- Schedule TDS1 and TDS2.
  const salaryRows: Array<Record<string, unknown>> = [];
  const otherRows: Array<Record<string, unknown>> = [];
  let otherGap = false;
  for (const credit of input.credits.filter((item) => item.creditType === 'TDS')) {
    const item = salaryByName.get((credit.deductorOrBank ?? '').trim().toLowerCase());
    const employerTan = text(
      (item?.details as Record<string, unknown> | undefined)?.['employerTan'],
    );
    if (item && employerTan) {
      salaryRows.push({
        EmployerOrDeductorOrCollectDetl: {
          TAN: employerTan,
          EmployerOrDeductorOrCollecterName: item.sourceName ?? '',
        },
        IncChrgSal: whole(item.grossAmount),
        TotalTDSSal: whole(credit.amountClaimed),
      });
      continue;
    }
    const tan = text(detail(credit, 'deductorTan'));
    const section = portalTdsSection(detail(credit, 'section'));
    const head = detail(credit, 'headOfIncome');
    const gross = detail(credit, 'grossAmount');
    if (
      !tan ||
      !section ||
      typeof head !== 'string' ||
      !HEADS.has(head) ||
      typeof gross !== 'string'
    ) {
      otherGap = true;
      continue;
    }
    const claimed = whole(credit.amountClaimed);
    const deducted = Math.max(
      whole(
        typeof detail(credit, 'taxDeducted') === 'string'
          ? (detail(credit, 'taxDeducted') as string)
          : credit.amountClaimed,
      ),
      claimed,
    );
    otherRows.push({
      TDSCreditName: 'S',
      TANOfDeductor: tan,
      TDSSection: section,
      TaxDeductCreditDtls: {
        TaxDeductedOwnHands: deducted,
        TaxClaimedOwnHands: claimed,
      },
      GrossAmount: whole(gross),
      HeadOfIncome: head,
      AmtCarriedFwd: deducted - claimed,
    });
  }
  if (salaryRows.length > 0) {
    b.set(
      `${base}/ScheduleTDS1`,
      {
        TDSonSalary: salaryRows,
        TotalTDSonSalaries: salaryRows.reduce(
          (total, row) => total + (row['TotalTDSSal'] as number),
          0,
        ),
      },
      'MAPPED_DERIVED',
      'TDS credits named after a salary employer with a TAN',
    );
  }
  if (otherRows.length > 0) {
    b.set(
      `${base}/ScheduleTDS2`,
      {
        TDSOthThanSalaryDtls: otherRows,
        TotalTDSonOthThanSals: otherRows.reduce(
          (total, row) =>
            total +
            ((row['TaxDeductCreditDtls'] as Record<string, number>)['TaxClaimedOwnHands'] ?? 0),
          0,
        ),
      },
      'MAPPED_DERIVED',
      'TDS credits with a deductor TAN, section, gross amount and head of income',
    );
  }
  if (otherGap) {
    b.gap(
      `${base}/ScheduleTDS2`,
      'NO_SOURCE',
      'tax credits',
      'A TDS credit that is not salary needs details.deductorTan, details.section, details.grossAmount and details.headOfIncome (HP, BP, CG, OS, EI or NA) on the credit; a salary credit needs the employer name on the credit and the TAN on the salary entry',
    );
  }

  // ---- Schedule TCS.
  const tcsRows: Array<Record<string, unknown>> = [];
  let tcsGap = false;
  for (const credit of input.credits.filter((item) => item.creditType === 'TCS')) {
    const tan = text(detail(credit, 'collectorTan'));
    if (!tan) {
      tcsGap = true;
      continue;
    }
    const claimed = whole(credit.amountClaimed);
    const collected = Math.max(
      whole(
        typeof detail(credit, 'collected') === 'string'
          ? (detail(credit, 'collected') as string)
          : credit.amountClaimed,
      ),
      claimed,
    );
    tcsRows.push({
      TCSCreditOwner: '1',
      EmployerOrDeductorOrCollectTAN: tan,
      TCSCurrFYDtls: { TCSAmtCollOwnHand: collected, TCSAmtCollSpouseOrOthrHand: 0 },
      TCSClaimedThisYearDtls: { TCSAmtCollOwnHand: claimed },
      AmtCarriedFwd: collected - claimed,
    });
  }
  if (tcsRows.length > 0) {
    b.set(
      `${base}/ScheduleTCS`,
      {
        TCS: tcsRows,
        TotalSchTCS: tcsRows.reduce(
          (total, row) =>
            total +
            ((row['TCSClaimedThisYearDtls'] as Record<string, number>)['TCSAmtCollOwnHand'] ?? 0),
          0,
        ),
      },
      'MAPPED_DERIVED',
      'TCS credits with a collector TAN',
    );
  }
  if (tcsGap) {
    b.gap(
      `${base}/ScheduleTCS`,
      'NO_SOURCE',
      'tax credits',
      'A TCS credit needs details.collectorTan (the collector TAN) on the credit',
    );
  }

  // ---- Schedule IT: advance and self-assessment tax.
  const challans: Array<Record<string, unknown>> = [];
  let challanGap = false;
  for (const credit of input.credits.filter(
    (item) => item.creditType === 'ADVANCE_TAX' || item.creditType === 'SELF_ASSESSMENT_TAX',
  )) {
    const match = /^([0-9A-Z]{7})\/(\d{1,5})$/.exec(credit.reference ?? '');
    if (!match || !credit.paymentDate) {
      challanGap = true;
      continue;
    }
    challans.push({
      BSRCode: match[1],
      DateDep: credit.paymentDate,
      SrlNoOfChaln: Number(match[2]),
      Amt: whole(credit.amountClaimed),
    });
  }
  if (challans.length > 0) {
    b.set(
      `${base}/ScheduleIT`,
      {
        TaxPayment: challans,
        TotalTaxPayments: challans.reduce((total, row) => total + (row['Amt'] as number), 0),
      },
      'MAPPED_DERIVED',
      'advance and self-assessment credits with a BSR/serial reference',
    );
  }
  if (challanGap) {
    b.gap(
      `${base}/ScheduleIT`,
      'NO_SOURCE',
      'tax credits',
      'Advance and self-assessment tax need a payment date and a reference written as BSRCODE/SERIAL, for example 0510308/00123',
    );
  }
}

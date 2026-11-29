import { checkItr3 } from './portal-rules-itr3';
import {
  add,
  differs,
  percentOf,
  roundRupee,
  settle,
  shareExceeds,
  subFloorZero,
  sumKeys,
  type Amt,
} from './rupee';

/**
 * Portal business rules for ITR-1 AY 2026-27 that can be checked from the payload alone.
 *
 * Source: "ITR 1 - Validation Rules for AY 2026-27", version 1.0, 15 May 2026, archived at
 * knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1. Rule numbers below are that
 * document's Category A serial numbers; a Category A defect stops the upload.
 *
 * ITR-4 rules come from "ITR 4 - Validation Rules for AY 2026-27", version 1.0, 15 May 2026
 * (archived in ITR_4). The arithmetic shared with ITR-1 is checked once and renumbered to the
 * ITR-4 serials; the ITR-4 presumptive-income rules are checked in checkItr4Presumptive.
 *
 * Pure and deterministic: no clock, network or filesystem. It reports; it never edits.
 * Rules that need schedules the product does not build yet (80G, 80D details, TDS
 * schedules, house property) are not covered here.
 */
export interface PortalRuleViolation {
  /** Serial number in the validation-rules document. */
  rule: number;
  message: string;
  /** Pointer to the field the rule is about. */
  pointer: string;
}

type Json = Record<string, unknown>;

const DEDUCTION_SECTIONS = [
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
  'Section80U',
  'Section80TTA',
  'Section80TTB',
  'AnyOthSec80CCH',
] as const;

function node(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function num(parent: Json | undefined, key: string): number | undefined {
  const value = parent?.[key];
  return typeof value === 'number' ? value : undefined;
}

/**
 * @param tolerance whole rupees by which an identity may differ. The portal document states
 * a +/-1 allowance for one rule only, so the default is exact; a caller that applies
 * ss.288A/288B rounding may pass a wider value and treat the difference as a warning.
 */
export function checkPortalRules(
  payload: unknown,
  options: { tolerance?: number } = {},
): PortalRuleViolation[] {
  const root = node(node(payload)?.['ITR']);
  const itr2 = node(root?.['ITR2']);
  if (itr2) return checkItr2(itr2, options.tolerance ?? 0);
  const itr3 = node(root?.['ITR3']);
  if (itr3) return checkItr3(itr3, options.tolerance ?? 0);
  if (node(root?.['ITR4'])) return checkArithmetic(payload, 'ITR-4', options);
  return checkArithmetic(payload, 'ITR-1', options);
}

/** The ITR-1 serial of a shared rule, and the serial the same rule has in the ITR-4 document. */
const ITR1_TO_ITR4_RULE: Record<number, number> = {
  60: 64,
  62: 66,
  61: 65,
  112: 143,
  215: 262,
  168: 195,
  17: 18,
  18: 19,
  146: 183,
  24: 46,
  174: 196,
  22: 49,
  46: 55,
  43: 57,
  47: 60,
  162: 0,
  48: 154,
  49: 61,
  117: 267,
  25: 52,
  26: 53,
  27: 56,
  140: 54,
  104: 127,
  106: 129,
  105: 128,
  191: 227,
  23: 51,
};

function checkArithmetic(
  payload: unknown,
  form: 'ITR-1' | 'ITR-4',
  options: { tolerance?: number },
): PortalRuleViolation[] {
  const isItr4 = form === 'ITR-4';
  const tolerance = options.tolerance ?? 0;
  const itr = node(node(node(payload)?.['ITR'])?.[isItr4 ? 'ITR4' : 'ITR1']);
  if (!itr) return [];
  const violations: PortalRuleViolation[] = [];
  const base = isItr4 ? '/ITR/ITR4' : '/ITR/ITR1';
  const inc = node(itr[isItr4 ? 'IncomeDeductions' : 'ITR1_IncomeDeductions']);
  const tax = node(itr[isItr4 ? 'TaxComputation' : 'ITR1_TaxComputation']);
  const paid = node(itr['TaxPaid']);
  const taxesPaid = node(paid?.['TaxesPaid']);
  const refund = node(itr['Refund']);
  const filing = node(itr['FilingStatus']);
  // ITR-1 states the regime directly; ITR-4 states it through Form 10-IEA (old regime only
  // with a filed form for this year).
  const newRegime = isItr4
    ? filing?.['F10IEACurrAYOldRegime'] !== 'Y'
    : filing?.['OptOutNewTaxRegime'] === 'N';

  const equal = (
    rule: number,
    pointer: string,
    actual: number | undefined,
    expected: Amt | undefined,
    message: string,
  ): void => {
    if (actual === undefined || expected === undefined) return;
    if (differs(actual, expected, tolerance)) {
      violations.push({
        rule,
        pointer,
        message: `${message} (expected ${expected}, found ${actual})`,
      });
    }
  };

  const incomePath = `${base}/${isItr4 ? 'IncomeDeductions' : 'ITR1_IncomeDeductions'}`;
  const taxPath = `${base}/${isItr4 ? 'TaxComputation' : 'ITR1_TaxComputation'}`;
  const gti = num(inc, 'GrossTotIncome');
  const vi = node(inc?.['DeductUndChapVIA']);
  const viTotal = num(vi, 'TotalChapVIADeductions');

  // 59-62: salary schedule arithmetic.
  const gross = num(inc, 'GrossSalary');
  const netSalary = num(inc, 'NetSalary');
  const section16 = num(inc, 'DeductionUs16');
  const exempt = num(inc, 'AllwncExemptUs10') ?? 0;
  if (gross !== undefined && netSalary !== undefined) {
    equal(
      60,
      `${incomePath}/NetSalary`,
      netSalary,
      gross - exempt,
      'Net salary is gross salary less exempt allowances',
    );
  }
  const salaryIncome = num(inc, 'IncomeFromSal');
  if (netSalary !== undefined && section16 !== undefined && salaryIncome !== undefined) {
    equal(
      62,
      `${incomePath}/IncomeFromSal`,
      salaryIncome,
      netSalary - section16,
      'Income from salary is net salary less section 16 deductions',
    );
  }
  const sd = num(inc, 'DeductionUs16ia');
  const pt = num(inc, 'ProfessionalTaxUs16iii');
  if (section16 !== undefined && sd !== undefined) {
    equal(
      61,
      `${incomePath}/DeductionUs16`,
      section16,
      sd + (num(inc, 'EntertainmentAlw16ii') ?? 0) + (pt ?? 0),
      'Section 16 deductions are the sum of their parts',
    );
  }

  // 112 / 215 / 168: standard deduction limits and professional tax by regime.
  if (sd !== undefined) {
    const limit = newRegime ? 75000 : 50000;
    if (sd > limit) {
      violations.push({
        rule: newRegime ? 215 : 112,
        pointer: `${incomePath}/DeductionUs16ia`,
        message: `Standard deduction cannot exceed ${limit} in this regime (found ${sd})`,
      });
    }
  }
  if (newRegime && (pt ?? 0) > 0) {
    violations.push({
      rule: 168,
      pointer: `${incomePath}/ProfessionalTaxUs16iii`,
      message: 'Professional tax under section 16(iii) must be 0 in the new regime',
    });
  }

  // 17 / 18: Chapter VI-A totals.
  if (vi) {
    const sum = sumKeys(vi, DEDUCTION_SECTIONS);
    if (viTotal !== undefined) {
      equal(
        17,
        `${incomePath}/DeductUndChapVIA/TotalChapVIADeductions`,
        viTotal,
        gti === undefined || sum.lessThanOrEqualTo(gti) ? sum : gti,
        'Total Chapter VI-A deductions equal the sum of sections, restricted to gross total income',
      );
      if (gti !== undefined && viTotal > gti) {
        violations.push({
          rule: 18,
          pointer: `${incomePath}/DeductUndChapVIA/TotalChapVIADeductions`,
          message: 'Chapter VI-A deductions cannot exceed gross total income',
        });
      }
    }
    // 153-159, 169-173: sections barred in the new regime.
    if (newRegime) {
      const barred = [
        'Section80C',
        'Section80CCC',
        'Section80CCDEmployeeOrSE',
        'Section80CCD1B',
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
        'Section80TTA',
        'Section80TTB',
        'Section80U',
      ];
      for (const key of barred) {
        if ((num(vi, key) ?? 0) > 0) {
          violations.push({
            rule: 146,
            pointer: `${incomePath}/DeductUndChapVIA/${key}`,
            message: `${key} cannot be claimed in the new regime`,
          });
        }
      }
    }
  }

  // 24: total income.
  const totalIncome = num(inc, 'TotalIncome');
  if (gti !== undefined && viTotal !== undefined && totalIncome !== undefined) {
    const expected = subFloorZero(gti, viTotal);
    // s.288A rounds total income to a multiple of ten; the portal text states rule 24 as an
    // exact difference. A result that is a multiple of ten and within 5 of the exact figure is
    // the statutory rounding and is accepted here (assumption A-021, to be confirmed on the portal).
    const statutoryRounding = totalIncome % 10 === 0 && !differs(totalIncome, expected, 5);
    if (!statutoryRounding) {
      equal(
        24,
        `${incomePath}/TotalIncome`,
        totalIncome,
        expected,
        'Total income is gross total income less deductions, or zero',
      );
    }
  }
  // 22 / 174 / 160: gross total income against the heads.
  const hp = num(inc, 'TotalIncomeChargeableUnHP');
  const incomeOtherSources = num(inc, 'IncomeOthSrc');
  if (gti !== undefined && salaryIncome !== undefined && incomeOtherSources !== undefined) {
    const houseProperty = hp === undefined ? 0 : newRegime && hp < 0 ? 0 : hp;
    const business = num(inc, 'IncomeFromBusinessProf') ?? 0;
    equal(
      newRegime ? 174 : 22,
      `${incomePath}/GrossTotIncome`,
      gti,
      salaryIncome + houseProperty + incomeOtherSources + business,
      'Gross total income is business, salary, house property and other sources',
    );
  }

  // 43 / 46 / 47: house property schedule arithmetic.
  const properties = inc?.['PropertyDetails'];
  if (Array.isArray(properties)) {
    let sum = 0;
    properties.forEach((property, index) => {
      const rent = node(node(property)?.['Rentdetails']);
      if (!rent) return;
      const at = `${incomePath}/PropertyDetails/${index}/Rentdetails`;
      const alv = num(rent, 'AnnualLetableValue');
      const reduction = num(rent, 'TotalUnrealizedAndTax');
      if (alv !== undefined && reduction !== undefined) {
        equal(
          46,
          `${at}/BalanceALV`,
          num(rent, 'BalanceALV'),
          subFloorZero(alv, reduction),
          'Annual value is gross rent less unrealised rent and local taxes',
        );
      }
      const owned = num(rent, 'AnnualOfPropOwned');
      if (owned !== undefined) {
        equal(
          43,
          `${at}/ThirtyPercentOfBalance`,
          num(rent, 'ThirtyPercentOfBalance'),
          percentOf(owned, '30'),
          'Standard deduction is 30% of annual value',
        );
      }
      const thirty = num(rent, 'ThirtyPercentOfBalance');
      const interestPaid = num(rent, 'IntOnBorwCap');
      if (owned !== undefined && thirty !== undefined && interestPaid !== undefined) {
        const expected =
          owned - thirty - interestPaid + (num(rent, 'ArrearsUnrealizedRentRcvd') ?? 0);
        equal(
          47,
          `${at}/IncomeOfHP`,
          num(rent, 'IncomeOfHP'),
          expected,
          'Income from house property is annual value less 30% and interest, plus arrears',
        );
        equal(
          47,
          `${at}/TotalDeduct`,
          num(rent, 'TotalDeduct'),
          add(thirty, interestPaid),
          'Total deduction is 30% of annual value plus interest',
        );
      }
      sum += num(rent, 'IncomeOfHP') ?? 0;
      const self = node(property)?.['ifLetOut'] === 'S';
      if (self && newRegime && (interestPaid ?? 0) > 0) {
        violations.push({
          rule: 162,
          pointer: `${at}/IntOnBorwCap`,
          message: 'Interest on a self-occupied property must be 0 in the new regime',
        });
      }
      if (self && !newRegime && (interestPaid ?? 0) > 200000) {
        violations.push({
          rule: 48,
          pointer: `${at}/IntOnBorwCap`,
          message: 'Interest on a self-occupied property cannot exceed Rs 2,00,000',
        });
      }
      if (self && (num(rent, 'LocalTaxes') ?? 0) > 0) {
        violations.push({
          rule: 49,
          pointer: `${at}/LocalTaxes`,
          message: 'Local taxes are not allowed on a self-occupied property',
        });
      }
    });
    if (hp !== undefined && properties.length > 0 && !(newRegime && sum < 0)) {
      equal(
        47,
        `${incomePath}/TotalIncomeChargeableUnHP`,
        hp,
        Math.max(sum, -200000),
        'Income chargeable under house property is the sum of the properties, with a loss limited to Rs 2,00,000',
      );
    }
  }

  // 117: total income excluding LTCG within Rs 50 lakh.
  if (totalIncome !== undefined && totalIncome > 5000000) {
    violations.push({
      rule: 117,
      pointer: `${incomePath}/TotalIncome`,
      message: 'ITR-1 cannot be used when total income exceeds Rs 50 lakh',
    });
  }

  // 25-28, 140: tax computation chain.
  const totalTaxPayable = num(tax, 'TotalTaxPayable');
  const rebate = num(tax, 'Rebate87A');
  const afterRebate = num(tax, 'TaxPayableOnRebate');
  const cess = num(tax, 'EducationCess');
  const grossTax = num(tax, 'GrossTaxLiability');
  const section89 = num(tax, 'Section89') ?? 0;
  const netTax = num(tax, 'NetTaxLiability');
  const interestBlock = node(tax?.['IntrstPay']);
  const totalInterest =
    num(tax, 'TotalIntrstPay') ??
    (isItr4 && interestBlock
      ? sumKeys(interestBlock, [
          'IntrstPayUs234A',
          'IntrstPayUs234B',
          'IntrstPayUs234C',
          'LateFilingFee234F',
        ]).toNumber()
      : undefined);
  const totalWithInterest = num(tax, 'TotTaxPlusIntrstPay');
  if (totalTaxPayable !== undefined && rebate !== undefined) {
    equal(
      25,
      `${taxPath}/TaxPayableOnRebate`,
      afterRebate,
      subFloorZero(totalTaxPayable, rebate),
      'Tax after rebate is tax payable less the section 87A rebate',
    );
  }
  if (afterRebate !== undefined && cess !== undefined) {
    equal(
      26,
      `${taxPath}/GrossTaxLiability`,
      grossTax,
      add(afterRebate, cess),
      'Total tax and cess is tax after rebate plus cess',
    );
  }
  if (grossTax !== undefined) {
    equal(
      27,
      `${taxPath}/NetTaxLiability`,
      netTax,
      subFloorZero(grossTax, section89),
      'Balance tax after relief is total tax and cess less section 89 relief',
    );
  }
  const interest = node(tax?.['IntrstPay']);
  if (interest && totalInterest !== undefined) {
    const parts = sumKeys(interest, [
      'IntrstPayUs234A',
      'IntrstPayUs234B',
      'IntrstPayUs234C',
      'LateFilingFee234F',
    ]);
    equal(
      28,
      `${taxPath}/TotalIntrstPay`,
      totalInterest,
      parts,
      'Total interest and fee is the sum of 234A, 234B, 234C and 234F',
    );
  }
  if (netTax !== undefined && totalInterest !== undefined) {
    equal(
      140,
      `${taxPath}/TotTaxPlusIntrstPay`,
      totalWithInterest,
      add(netTax, totalInterest),
      'Total tax, fee and interest is balance tax after relief plus interest and fee',
    );
  }

  // 104-106: taxes paid and balance.
  const totalPaid = num(taxesPaid, 'TotalTaxesPaid');
  if (taxesPaid && totalPaid !== undefined) {
    const parts = sumKeys(taxesPaid, ['AdvanceTax', 'TDS', 'TCS', 'SelfAssessmentTax']);
    equal(
      104,
      `${base}/TaxPaid/TaxesPaid/TotalTaxesPaid`,
      totalPaid,
      parts,
      'Total taxes paid is the sum of TDS, TCS, advance tax and self-assessment tax',
    );
  }
  if (totalWithInterest !== undefined && totalPaid !== undefined) {
    const settled = settle(totalWithInterest, totalPaid);
    equal(
      106,
      `${base}/TaxPaid/BalTaxPayable`,
      num(paid, 'BalTaxPayable'),
      settled.balance,
      'Tax payable is total tax and interest less total taxes paid',
    );
    equal(
      105,
      `${base}/Refund/RefundDue`,
      num(refund, 'RefundDue'),
      settled.refund,
      'Refund is total taxes paid less total tax and interest',
    );
  }

  // 191 / 192 / 23: rebate eligibility.
  if (rebate !== undefined && rebate > 0 && totalIncome !== undefined) {
    if (newRegime && totalIncome > 1270590) {
      violations.push({
        rule: 191,
        pointer: `${taxPath}/Rebate87A`,
        message:
          'Section 87A rebate cannot be claimed in the new regime above total income Rs 12,70,590',
      });
    }
    if (!newRegime && totalIncome > 500000) {
      violations.push({
        rule: 23,
        pointer: `${taxPath}/Rebate87A`,
        message:
          'Section 87A rebate cannot be claimed in the old regime above total income Rs 5,00,000',
      });
    }
  }

  if (isItr4) {
    violations.push(...checkItr4Presumptive(itr, incomePath, base, tolerance));
    return violations
      .filter((violation) => !(violation.rule === 28))
      .map((violation) => {
        const mapped = ITR1_TO_ITR4_RULE[violation.rule];
        return mapped === undefined || violation.rule >= 1000
          ? violation
          : { ...violation, rule: mapped };
      });
  }
  return violations;
}

/**
 * Presumptive-income rules of the ITR-4 document that can be checked from the payload alone. The
 * rule numbers are already ITR-4 serials, so they are marked (+1000) to survive the renumbering of
 * the shared arithmetic, then restored.
 */
function checkItr4Presumptive(
  itr: Json,
  incomePath: string,
  base: string,
  tolerance: number,
): PortalRuleViolation[] {
  const out: PortalRuleViolation[] = [];
  const mark = 1000;
  const flag = (rule: number, pointer: string, message: string): void => {
    out.push({ rule: rule + mark, pointer, message });
  };
  const inc = node(itr['IncomeDeductions']);
  const bp = node(itr['ScheduleBP']);
  const bpPath = `${base}/ScheduleBP`;
  const ad = node(bp?.['PersumptiveInc44AD']);
  const ada = node(bp?.['PersumptiveInc44ADA']);
  const ae = node(bp?.['PersumptiveInc44AE']);
  const business = num(inc, 'IncomeFromBusinessProf');

  // 1, 2, 140: business income and Schedule BP agree, and presumptive income is not left out.
  const scheduleTotal =
    (num(ad, 'TotPersumptiveInc44AD') ?? 0) +
    (num(ada, 'TotPersumptiveInc44ADA') ?? 0) +
    (num(ae, 'IncChargeableUnderBus') ?? 0);
  if (business !== undefined && business > 0 && !ad && !ada && !ae) {
    flag(1, `${bpPath}`, 'Business income is reported but Schedule BP is not filled');
  }
  if (business !== undefined && (ad || ada || ae) && differs(business, scheduleTotal, tolerance)) {
    flag(
      2,
      `${incomePath}/IncomeFromBusinessProf`,
      `Business income ${business} differs from Schedule BP ${scheduleTotal}`,
    );
  }

  // 3, 4: totals of the financial particulars.
  const fin = node(bp?.['FinanclPartclrOfBusiness']);
  if (fin) {
    const sumOf = (keys: string[]): number =>
      keys.reduce((total, key) => total + (num(fin, key) ?? 0), 0);
    const liabilities = sumOf([
      'PartnerMemberOwnCapital',
      'SecuredLoans',
      'UnSecuredLoans',
      'Advances',
      'SundryCreditors',
      'OthrCurrLiab',
    ]);
    const assets = sumOf([
      'FixedAssets',
      'Investments',
      'Inventories',
      'SundryDebtors',
      'BalWithBanks',
      'CashInHand',
      'LoansAndAdvances',
      'OtherAssets',
    ]);
    const totalLiabilities = num(fin, 'TotCapLiabilities');
    const totalAssets = num(fin, 'TotalAssets');
    if (totalLiabilities !== undefined && differs(totalLiabilities, liabilities, tolerance)) {
      flag(
        3,
        `${bpPath}/FinanclPartclrOfBusiness/TotCapLiabilities`,
        'Total capital and liabilities is the sum of its lines',
      );
    }
    if (totalAssets !== undefined && differs(totalAssets, assets, tolerance)) {
      flag(
        4,
        `${bpPath}/FinanclPartclrOfBusiness/TotalAssets`,
        'Total assets is the sum of its lines',
      );
    }
  }
  if (
    !fin &&
    (ad || ada) &&
    ((num(ad, 'GrsTotalTrnOver') ?? 0) > 0 || (num(ada, 'GrsReceipt') ?? 0) > 0)
  ) {
    flag(
      139,
      `${bpPath}/FinanclPartclrOfBusiness`,
      'Turnover is reported but the financial particulars (creditors, inventories, debtors, cash) are not filled',
    );
  }

  if (ad) {
    const bank = num(ad, 'GrsTrnOverBank') ?? 0;
    const cash = num(ad, 'GrsTotalTrnOverInCash') ?? 0;
    const other = num(ad, 'GrsTrnOverAnyOthMode') ?? 0;
    const total = num(ad, 'GrsTotalTrnOver');
    const income = num(ad, 'TotPersumptiveInc44AD');
    // 240: the three receipt buckets make up the turnover.
    if (total !== undefined && differs(total, add(bank, cash, other), tolerance)) {
      flag(
        240,
        `${bpPath}/PersumptiveInc44AD/GrsTotalTrnOver`,
        'Turnover is the sum of bank, cash and other receipts',
      );
    }
    if (income !== undefined) {
      // 5-7: not less than 6% of digital and 8% of other receipts (a higher figure is allowed).
      const floor = roundRupee(add(percentOf(bank, '6'), percentOf(add(cash, other), '8')));
      if (income < floor - 1) {
        flag(
          7,
          `${bpPath}/PersumptiveInc44AD/TotPersumptiveInc44AD`,
          `Presumptive income ${income} is below 6% of bank receipts plus 8% of other receipts (${floor})`,
        );
      }
      if (total !== undefined && income > total) {
        flag(
          8,
          `${bpPath}/PersumptiveInc44AD/TotPersumptiveInc44AD`,
          'Presumptive income cannot exceed turnover',
        );
      }
    }
    if (total !== undefined && total > 30000000) {
      flag(
        9,
        `${bpPath}/PersumptiveInc44AD/GrsTotalTrnOver`,
        'ITR-4 cannot be used when s.44AD turnover exceeds Rs 3 crore',
      );
    }
    // 237: above Rs 2 crore with cash over 5% needs an audit, so ITR-3.
    if (total !== undefined && total > 20000000 && shareExceeds(add(cash, other), total, '5')) {
      flag(
        237,
        `${bpPath}/PersumptiveInc44AD`,
        'Turnover above Rs 2 crore with more than 5% cash needs a tax audit; ITR-3 applies',
      );
    }
  }

  if (ada) {
    const receipts = num(ada, 'GrsReceipt');
    const bank = num(ada, 'GrsTrnOverBank44ADA') ?? 0;
    const cash = num(ada, 'GrsTotalTrnOverInCash44ADA') ?? 0;
    const other = num(ada, 'GrsTrnOverAnyOthMode44ADA') ?? 0;
    const income = num(ada, 'TotPersumptiveInc44ADA');
    if (receipts !== undefined && differs(receipts, add(bank, cash, other), tolerance)) {
      flag(
        239,
        `${bpPath}/PersumptiveInc44ADA/GrsReceipt`,
        'Gross receipts are the sum of bank, cash and other receipts',
      );
    }
    if (receipts !== undefined && income !== undefined) {
      if (income < roundRupee(percentOf(receipts, '50')) - 1) {
        flag(
          14,
          `${bpPath}/PersumptiveInc44ADA/TotPersumptiveInc44ADA`,
          'Presumptive income is less than 50% of gross receipts',
        );
      }
      if (income > receipts) {
        flag(
          13,
          `${bpPath}/PersumptiveInc44ADA/TotPersumptiveInc44ADA`,
          'Presumptive income cannot exceed gross receipts',
        );
      }
      if (receipts > 5000000 && shareExceeds(add(cash, other), receipts, '5')) {
        flag(
          238,
          `${bpPath}/PersumptiveInc44ADA`,
          'Receipts above Rs 50 lakh with more than 5% cash need a tax audit; ITR-3 applies',
        );
      }
    }
  }

  if (ae) {
    const goods = bp?.['GoodsDtlsUs44AE'];
    let sum = 0;
    let months = 0;
    if (Array.isArray(goods)) {
      goods.forEach((row, index) => {
        const vehicle = node(row);
        const tonnes = num(vehicle, 'TonnageCapacity');
        const held = num(vehicle, 'HoldingPeriod');
        const income = num(vehicle, 'PresumptiveIncome');
        sum += income ?? 0;
        months += held ?? 0;
        if (tonnes !== undefined && held !== undefined && income !== undefined) {
          const floor = tonnes > 12 ? tonnes * 1000 * held : 7500 * held;
          if (income < floor) {
            flag(
              144,
              `${bpPath}/GoodsDtlsUs44AE/${index}/PresumptiveIncome`,
              `Income ${income} is below the minimum ${floor} for this goods carriage`,
            );
          }
        }
      });
      if (months > 120 || goods.some((row) => (num(node(row), 'HoldingPeriod') ?? 0) > 12)) {
        flag(
          141,
          `${bpPath}/GoodsDtlsUs44AE`,
          'A goods carriage is held for at most 12 months and the total is at most 120 months',
        );
      }
      const declared = num(ae, 'TotPersumInc44AE');
      if (declared !== undefined && differs(declared, sum, tolerance)) {
        flag(
          136,
          `${bpPath}/PersumptiveInc44AE/TotPersumInc44AE`,
          `Presumptive income ${declared} differs from the goods carriage total ${sum}`,
        );
      }
    }
  }
  // Restore the marked serials.
  return out.map((violation) => ({ ...violation, rule: violation.rule - mark }));
}

/**
 * Category A rules of "ITR 2 - Validation Rules for AY 2026-27" (V1.0) that the ITR-2 adapter's
 * payload can be checked against: salary, house property, loss set-off, Part B-TI and B-TTI
 * arithmetic, the rebate limits and the schedules behind the taxes paid. Rule numbers are that
 * document's serials. Schedules the adapter does not write (capital gains, 80G, 80D details, AMT,
 * foreign tax relief) are not covered (assumption A-040).
 */
function checkItr2(itr: Json, tolerance: number): PortalRuleViolation[] {
  const out: PortalRuleViolation[] = [];
  const base = '/ITR/ITR2';
  const flag = (rule: number, pointer: string, message: string): void => {
    out.push({ rule, pointer, message });
  };
  const equal = (
    rule: number,
    pointer: string,
    actual: number | undefined,
    expected: Amt | undefined,
    message: string,
  ): void => {
    if (actual === undefined || expected === undefined) return;
    if (differs(actual, expected, tolerance)) {
      flag(rule, pointer, `${message} (expected ${expected}, found ${actual})`);
    }
  };
  const filing = node(node(itr['PartA_GEN1'])?.['FilingStatus']);
  const newRegime = filing?.['OptOutNewTaxRegime'] !== 'Y';
  const s = node(itr['ScheduleS']);
  const hp = node(itr['ScheduleHP']);
  const cyla = node(itr['ScheduleCYLA']);
  const bfla = node(itr['ScheduleBFLA']);
  const cfl = node(itr['ScheduleCFL']);
  const ti = node(itr['PartB-TI']);
  const tti = node(itr['PartB_TTI']);
  const comp = node(tti?.['ComputationOfTaxLiability']);
  const paid = node(node(tti?.['TaxPaid'])?.['TaxesPaid']);

  // 20: residents and not ordinarily residents cannot be FII or FPI.
  if (
    (filing?.['ResidentialStatus'] === 'RES' || filing?.['ResidentialStatus'] === 'NOR') &&
    filing?.['FiiFpiFlag'] === 'Y'
  ) {
    flag(20, `${base}/PartA_GEN1/FilingStatus/FiiFpiFlag`, 'Residents cannot be FII or FPI');
  }

  // 23, 25-27, 37, 40, 57, 58: Schedule S.
  let salaryTotal: number | undefined;
  if (s) {
    const rows = Array.isArray(s['Salaries']) ? (s['Salaries'] as unknown[]) : [];
    const grossRows = rows.reduce<number>(
      (total, row) => total + (num(node(node(row)?.['Salarys']), 'GrossSalary') ?? 0),
      0,
    );
    const gross = num(s, 'TotalGrossSalary');
    equal(
      23,
      `${base}/ScheduleS/TotalGrossSalary`,
      gross,
      grossRows,
      'Total gross salary is the sum of the employers',
    );
    const net = num(s, 'NetSalary');
    equal(
      25,
      `${base}/ScheduleS/NetSalary`,
      net,
      gross === undefined ? undefined : gross - (num(s, 'AllwncExtentExemptUs10') ?? 0),
      'Net salary is gross salary less exempt allowances',
    );
    const sd = num(s, 'DeductionUnderSection16ia');
    const ent = num(s, 'EntertainmntalwncUs16ii') ?? 0;
    const pt = num(s, 'ProfessionalTaxUs16iii') ?? 0;
    const d16 = num(s, 'DeductionUS16');
    equal(
      26,
      `${base}/ScheduleS/DeductionUS16`,
      d16,
      sd === undefined ? undefined : sd + ent + pt,
      'Section 16 deductions are the sum of their parts',
    );
    salaryTotal = num(s, 'TotIncUnderHeadSalaries');
    equal(
      27,
      `${base}/ScheduleS/TotIncUnderHeadSalaries`,
      salaryTotal,
      net === undefined || d16 === undefined ? undefined : net - d16,
      'Income under salaries is net salary less section 16 deductions',
    );
    if (pt > 5000) {
      flag(
        37,
        `${base}/ScheduleS/ProfessionalTaxUs16iii`,
        'Professional tax is allowed up to Rs 5,000',
      );
    }
    if (!newRegime && sd !== undefined && net !== undefined && sd > Math.min(50000, net)) {
      flag(
        40,
        `${base}/ScheduleS/DeductionUnderSection16ia`,
        'Old regime standard deduction is at most Rs 50,000 or the net salary',
      );
    }
    if (newRegime && ent > 0) {
      flag(
        57,
        `${base}/ScheduleS/EntertainmntalwncUs16ii`,
        'No entertainment allowance in the new regime',
      );
    }
    if (newRegime && pt > 0) {
      flag(
        58,
        `${base}/ScheduleS/ProfessionalTaxUs16iii`,
        'No professional tax deduction in the new regime',
      );
    }
  }

  // 67-81: Schedule HP.
  let hpTotal = 0;
  const properties = Array.isArray(hp?.['PropertyDetails'])
    ? (hp?.['PropertyDetails'] as unknown[])
    : [];
  properties.forEach((property, index) => {
    const rent = node(node(property)?.['Rentdetails']);
    if (!rent) return;
    const at = `${base}/ScheduleHP/PropertyDetails/${index}/Rentdetails`;
    const alv = num(rent, 'AnnualLetableValue');
    const reduction = num(rent, 'TotalUnrealizedAndTax');
    equal(
      76,
      `${at}/TotalUnrealizedAndTax`,
      reduction,
      (num(rent, 'RentNotRealized') ?? 0) + (num(rent, 'LocalTaxes') ?? 0),
      'Total is unrealised rent plus local taxes',
    );
    if (alv !== undefined && reduction !== undefined) {
      equal(
        75,
        `${at}/BalanceALV`,
        num(rent, 'BalanceALV'),
        subFloorZero(alv, reduction),
        'Annual value is gross rent less unrealised rent and local taxes',
      );
    }
    const owned = num(rent, 'AnnualOfPropOwned');
    const thirty = num(rent, 'ThirtyPercentOfBalance');
    if (owned !== undefined) {
      equal(
        67,
        `${at}/ThirtyPercentOfBalance`,
        thirty,
        percentOf(owned, '30'),
        'Standard deduction is 30% of annual value',
      );
    }
    const interest = num(rent, 'IntOnBorwCap');
    equal(
      77,
      `${at}/TotalDeduct`,
      num(rent, 'TotalDeduct'),
      thirty === undefined ? undefined : thirty + (interest ?? 0),
      'Total deduction is 30% plus interest',
    );
    if (owned !== undefined && thirty !== undefined) {
      equal(
        78,
        `${at}/IncomeOfHP`,
        num(rent, 'IncomeOfHP'),
        owned - thirty - (interest ?? 0) + (num(rent, 'ArrearsUnrealizedRentRcvd') ?? 0),
        'Income is annual value less 30% and interest, plus arrears',
      );
    }
    hpTotal += num(rent, 'IncomeOfHP') ?? 0;
    const self = node(property)?.['ifLetOut'] === 'S';
    if (self && !newRegime && (interest ?? 0) > 200000) {
      flag(72, `${at}/IntOnBorwCap`, 'Interest on a self-occupied property is at most Rs 2,00,000');
    }
    if (self && newRegime && (interest ?? 0) > 0) {
      flag(81, `${at}/IntOnBorwCap`, 'No interest on a self-occupied property in the new regime');
    }
    if (self && (num(rent, 'LocalTaxes') ?? 0) > 0) {
      flag(71, `${at}/LocalTaxes`, 'No municipal tax on a self-occupied property');
    }
    if (!self && (alv ?? 0) <= 0) {
      flag(74, `${at}/AnnualLetableValue`, 'A let-out property needs a rent above zero');
    }
  });
  const hpIncome = num(hp, 'TotalIncomeChargeableUnHP');
  if (properties.length > 0) {
    equal(
      73,
      `${base}/ScheduleHP/TotalIncomeChargeableUnHP`,
      hpIncome,
      hpTotal + (num(hp, 'PassThroghIncome') ?? 0),
      'House property income is the sum of the properties',
    );
  }

  // 249, 250, 252, 254, 256, 262, 264, 266, 268: Schedule CYLA.
  const cylaSalary = node(node(cyla?.['Salary'])?.['IncCYLA']);
  const cylaOs = node(node(cyla?.['OthSrcExclRaceHorse'])?.['IncCYLA']);
  const cylaHp = node(node(cyla?.['HP'])?.['IncCYLA']);
  let setOffTotal = 0;
  for (const [name, row] of [
    ['Salary', cylaSalary],
    ['OthSrcExclRaceHorse', cylaOs],
  ] as const) {
    if (!row) continue;
    const at = `${base}/ScheduleCYLA/${name}/IncCYLA`;
    const head = num(row, 'IncOfCurYrUnderThatHead');
    const lossSet = num(row, 'HPlossCurYrSetoff') ?? 0;
    setOffTotal += lossSet;
    equal(
      256,
      `${at}/IncOfCurYrAfterSetOff`,
      num(row, 'IncOfCurYrAfterSetOff'),
      head === undefined ? undefined : head - lossSet,
      "Income after set-off is the head's income less the loss set off",
    );
    if (head !== undefined && lossSet > head) {
      flag(
        268,
        `${at}/HPlossCurYrSetoff`,
        'A loss set off cannot exceed the head it is set off against',
      );
    }
  }
  const totalSetOff = num(node(cyla?.['TotalLossSetOff']), 'TotHPlossCurYrSetoff');
  const loss = num(node(cyla?.['TotalCurYr']), 'TotHPlossCurYr');
  const lossAfter = num(node(cyla?.['LossRemAftSetOff']), 'BalHPlossCurYrAftSetoff');
  if (cyla) {
    equal(
      252,
      `${base}/ScheduleCYLA/TotalLossSetOff/TotHPlossCurYrSetoff`,
      totalSetOff,
      setOffTotal,
      'Total loss set off is the sum of the heads',
    );
    if (loss !== undefined && totalSetOff !== undefined) {
      equal(
        254,
        `${base}/ScheduleCYLA/LossRemAftSetOff/BalHPlossCurYrAftSetoff`,
        lossAfter,
        loss - totalSetOff,
        'Loss remaining is the loss less what was set off',
      );
      if (totalSetOff > loss) {
        flag(
          266,
          `${base}/ScheduleCYLA/TotalLossSetOff`,
          'Loss set off cannot exceed the loss to be set off',
        );
      }
    }
    if (!newRegime && (totalSetOff ?? 0) > 200000) {
      flag(
        249,
        `${base}/ScheduleCYLA/TotalLossSetOff/TotHPlossCurYrSetoff`,
        'House property loss set off is at most Rs 2,00,000',
      );
    }
    if (newRegime && (totalSetOff ?? 0) > 0) {
      flag(
        264,
        `${base}/ScheduleCYLA/TotalLossSetOff/TotHPlossCurYrSetoff`,
        'In the new regime a house property loss is not set off against other income',
      );
    }
    if (hpIncome !== undefined) {
      equal(
        250,
        `${base}/ScheduleCYLA/TotalCurYr/TotHPlossCurYr`,
        loss,
        subFloorZero(0, hpIncome),
        'The house property loss in CYLA equals Schedule HP',
      );
    }
    equal(
      262,
      `${base}/ScheduleCYLA/Salary/IncCYLA/IncOfCurYrUnderThatHead`,
      num(cylaSalary, 'IncOfCurYrUnderThatHead'),
      salaryTotal,
      'CYLA salary equals Schedule S',
    );
  }

  // 236, 238-240, 245, 269: Schedule BFLA.
  let bfTotal = 0;
  for (const [name, source] of [
    ['Salary', cylaSalary],
    ['HP', cylaHp],
    ['OthSrcExclRaceHorse', cylaOs],
  ] as const) {
    const row = node(node(bfla?.[name])?.['IncBFLA']);
    if (!row) continue;
    const at = `${base}/ScheduleBFLA/${name}/IncBFLA`;
    const from = num(row, 'IncOfCurYrUndHeadFromCYLA');
    const used = num(row, 'BFlossPrevYrUndSameHeadSetoff') ?? 0;
    bfTotal += used;
    equal(
      name === 'Salary' ? 239 : name === 'HP' ? 240 : 245,
      `${at}/IncOfCurYrUndHeadFromCYLA`,
      from,
      num(source, 'IncOfCurYrAfterSetOff'),
      'BFLA starts from the income left after CYLA',
    );
    equal(
      238,
      `${at}/IncOfCurYrAfterSetOffBFLosses`,
      num(row, 'IncOfCurYrAfterSetOffBFLosses'),
      from === undefined ? undefined : from - used,
      'Income after the brought-forward loss is income less loss set off',
    );
    if (from !== undefined && used > from) {
      flag(
        269,
        `${at}/BFlossPrevYrUndSameHeadSetoff`,
        'A brought-forward loss set off cannot exceed the income',
      );
    }
  }
  if (bfla) {
    equal(
      236,
      `${base}/ScheduleBFLA/TotalBFLossSetOff/TotBFLossSetoff`,
      num(node(bfla['TotalBFLossSetOff']), 'TotBFLossSetoff'),
      bfTotal,
      'Total brought-forward loss set off is the sum of the heads',
    );
  }

  // 274-276: Schedule CFL.
  const cflLoss = (name: string): number | undefined =>
    num(node(node(cfl?.[name])?.['LossSummaryDetail']), 'TotalHPPTILossCF');
  if (cfl) {
    const yearly = Object.entries(cfl)
      .filter(([key]) => key.startsWith('LossCFFromPrev'))
      .reduce(
        (total, [, value]) =>
          total + (num(node(node(value)?.['CarryFwdLossDetail']), 'TotalHPPTILossCF') ?? 0),
        0,
      );
    const earlier = cflLoss('TotalOfBFLossesEarlierYrs');
    equal(
      275,
      `${base}/ScheduleCFL/TotalOfBFLossesEarlierYrs`,
      earlier,
      yearly,
      'Total brought-forward losses is the sum of the years',
    );
    equal(
      276,
      `${base}/ScheduleCFL/AdjTotBFLossInBFLA`,
      cflLoss('AdjTotBFLossInBFLA'),
      bfTotal,
      'The adjustment in CFL equals BFLA',
    );
    equal(
      274,
      `${base}/ScheduleCFL/CurrentAYloss`,
      cflLoss('CurrentAYloss'),
      lossAfter,
      'The loss in CFL equals the loss remaining after CYLA',
    );
    const current = cflLoss('CurrentAYloss') ?? 0;
    equal(
      275,
      `${base}/ScheduleCFL/TotalLossCFSummary`,
      cflLoss('TotalLossCFSummary'),
      earlier === undefined ? undefined : earlier - bfTotal + current,
      'Losses to carry forward are the earlier losses less those set off, plus this year loss',
    );
  }

  // 330, 486, 494, 495, 503-506, 510, 512, 456: Part B-TI.
  const totalIncome = num(ti, 'TotalIncome');
  if (ti) {
    const at = `${base}/PartB-TI`;
    equal(
      494,
      `${at}/Salaries`,
      num(ti, 'Salaries'),
      salaryTotal,
      'Salaries in B-TI equal Schedule S',
    );
    if (hpIncome !== undefined && hpIncome >= 0) {
      equal(
        495,
        `${at}/IncomeFromHP`,
        num(ti, 'IncomeFromHP'),
        hpIncome,
        'House property in B-TI equals Schedule HP',
      );
    }
    const total = num(ti, 'TotalTI');
    const cy = num(ti, 'CurrentYearLoss');
    const bf = num(ti, 'BroughtFwdLossesSetoff');
    equal(503, `${at}/CurrentYearLoss`, cy, totalSetOff, 'Current-year losses set off equal CYLA');
    equal(
      504,
      `${at}/BroughtFwdLossesSetoff`,
      bf,
      bfTotal,
      'Brought-forward losses set off equal BFLA',
    );
    equal(
      510,
      `${at}/BalanceAfterSetoffLosses`,
      num(ti, 'BalanceAfterSetoffLosses'),
      total === undefined || cy === undefined ? undefined : total - cy,
      'Balance is the total less current-year losses',
    );
    equal(
      505,
      `${at}/GrossTotalIncome`,
      num(ti, 'GrossTotalIncome'),
      total === undefined || cy === undefined || bf === undefined ? undefined : total - cy - bf,
      'Gross total income is the total less losses set off',
    );
    const gti = num(ti, 'GrossTotalIncome');
    const via = num(ti, 'DeductionsUnderScheduleVIA');
    if (gti !== undefined && via !== undefined && via > gti) {
      flag(
        330,
        `${at}/DeductionsUnderScheduleVIA`,
        'Chapter VI-A deductions cannot exceed gross total income',
      );
    }
    if (gti !== undefined && via !== undefined && totalIncome !== undefined) {
      const expected = subFloorZero(gti, via);
      // s.288A rounds to a multiple of ten; see assumption A-021.
      if (!(totalIncome % 10 === 0 && !differs(totalIncome, expected, 5))) {
        equal(
          506,
          `${at}/TotalIncome`,
          totalIncome,
          expected,
          'Total income is gross total income less deductions',
        );
      }
    }
    equal(
      512,
      `${at}/AggregateIncome`,
      num(ti, 'AggregateIncome'),
      totalIncome === undefined
        ? undefined
        : totalIncome + (num(ti, 'NetAgricultureIncomeOrOtherIncomeForRate') ?? 0),
      'Aggregate income is total income plus agricultural income for rate',
    );
    equal(
      486,
      `${at}/LossesOfCurrentYearCarriedFwd`,
      num(ti, 'LossesOfCurrentYearCarriedFwd'),
      cflLoss('CurrentAYloss'),
      'Losses carried forward equal this year loss in CFL',
    );
    if (totalIncome !== undefined && totalIncome > 10_000_000 && !itr['ScheduleAL']) {
      flag(
        456,
        `${base}/ScheduleAL`,
        'Schedule AL (assets and liabilities) is needed when total income exceeds Rs 1 crore',
      );
    }
  }

  // 484, 485, 487, 523-531, 535-537, 539, 541: Part B-TTI.
  if (comp) {
    const at = `${base}/PartB_TTI/ComputationOfTaxLiability`;
    const onTi = node(comp['TaxPayableOnTI']);
    const payable = num(onTi, 'TaxPayableOnTotInc');
    equal(
      523,
      `${at}/TaxPayableOnTI/TaxPayableOnTotInc`,
      payable,
      (num(onTi, 'TaxAtNormalRatesOnAggrInc') ?? 0) +
        (num(onTi, 'TaxAtSpecialRates') ?? 0) -
        (num(onTi, 'RebateOnAgriInc') ?? 0),
      'Tax on total income is normal plus special tax less agricultural rebate',
    );
    const rebate = num(comp, 'Rebate87A');
    const afterRebate = num(comp, 'TaxPayableOnRebate');
    if (payable !== undefined && rebate !== undefined) {
      equal(
        524,
        `${at}/TaxPayableOnRebate`,
        afterRebate,
        subFloorZero(payable, rebate),
        'Tax after rebate is tax less the section 87A rebate',
      );
    }
    const gross = num(comp, 'GrossTaxLiability');
    equal(
      525,
      `${at}/GrossTaxLiability`,
      gross,
      afterRebate === undefined
        ? undefined
        : add(afterRebate, num(comp, 'TotalSurcharge'), num(comp, 'EducationCess')),
      'Gross tax is tax after rebate plus surcharge and cess',
    );
    const net = num(comp, 'NetTaxLiability');
    const afterCredit = num(comp, 'TaxPayAfterCreditUs115JD');
    const relief = num(node(comp['TaxRelief']), 'TotTaxRelief');
    equal(
      541,
      `${at}/NetTaxLiability`,
      net,
      afterCredit === undefined || relief === undefined
        ? undefined
        : subFloorZero(afterCredit, relief),
      'Net tax is tax after credit less relief',
    );
    const payableGross = num(comp, 'GrossTaxPayable');
    if (payableGross !== undefined && gross !== undefined && payableGross < gross) {
      flag(539, `${at}/GrossTaxPayable`, 'Gross tax payable is not below the gross tax liability');
    }
    const interest = node(comp['IntrstPay']);
    const parts = sumKeys(interest, [
      'IntrstPayUs234A',
      'IntrstPayUs234B',
      'IntrstPayUs234C',
      'LateFilingFee234F',
      'FeeFurnish234I',
    ]);
    equal(
      529,
      `${at}/IntrstPay/TotalIntrstPay`,
      num(interest, 'TotalIntrstPay'),
      parts,
      'Total interest and fee is the sum of its parts',
    );
    const aggregate = num(comp, 'AggregateTaxInterestLiability');
    equal(
      530,
      `${at}/AggregateTaxInterestLiability`,
      aggregate,
      net === undefined ? undefined : add(net, num(interest, 'TotalIntrstPay')),
      'Aggregate liability is net tax plus interest and fee',
    );
    const totalPaid = num(paid, 'TotalTaxesPaid');
    if (paid && totalPaid !== undefined) {
      equal(
        531,
        `${base}/PartB_TTI/TaxPaid/TaxesPaid/TotalTaxesPaid`,
        totalPaid,
        sumKeys(paid, ['AdvanceTax', 'TDS', 'TCS', 'SelfAssessmentTax']),
        'Total taxes paid is the sum of its parts',
      );
    }
    if (aggregate !== undefined && totalPaid !== undefined) {
      const settled = settle(aggregate, totalPaid);
      equal(
        537,
        `${base}/PartB_TTI/TaxPaid/BalTaxPayable`,
        num(node(tti?.['TaxPaid']), 'BalTaxPayable'),
        settled.balance,
        'Tax payable is aggregate liability less taxes paid',
      );
      equal(
        536,
        `${base}/PartB_TTI/Refund/RefundDue`,
        num(node(tti?.['Refund']), 'RefundDue'),
        settled.refund,
        'Refund is taxes paid less aggregate liability',
      );
    }
    if (rebate !== undefined && rebate > 0 && totalIncome !== undefined) {
      if (newRegime && totalIncome > 1270590) {
        flag(484, `${at}/Rebate87A`, 'No section 87A rebate in the new regime above Rs 12,70,590');
      }
      if (!newRegime && rebate > 12500) {
        flag(485, `${at}/Rebate87A`, 'Old regime rebate is at most Rs 12,500');
      }
      if (!newRegime && totalIncome > 500000) {
        flag(535, `${at}/Rebate87A`, 'No section 87A rebate in the old regime above Rs 5,00,000');
      }
    }
    if (num(ti, 'GrossTotalIncome') === 0 && (payable ?? 0) > 0) {
      flag(487, at, 'No tax can be computed when gross total income is nil');
    }
  }

  // 472, 493: the schedules behind the taxes paid.
  if (paid) {
    const claimed = num(paid, 'TDS') ?? 0;
    const scheduled = num(node(itr['ScheduleTDS1']), 'TotalTDSonSalaries') ?? 0;
    if (claimed !== scheduled && !itr['ScheduleTDS2'] && !itr['ScheduleTDS3']) {
      flag(
        493,
        `${base}/PartB_TTI/TaxPaid/TaxesPaid/TDS`,
        `TDS claimed ${claimed} differs from the TDS schedules ${scheduled}`,
      );
    }
    const challans = num(node(itr['ScheduleIT']), 'TotalTaxPayments') ?? 0;
    const selfAndAdvance = (num(paid, 'AdvanceTax') ?? 0) + (num(paid, 'SelfAssessmentTax') ?? 0);
    if (challans !== selfAndAdvance) {
      flag(
        493,
        `${base}/PartB_TTI/TaxPaid/TaxesPaid`,
        `Advance and self-assessment tax ${selfAndAdvance} differ from Schedule IT ${challans}`,
      );
    }
    if (scheduled > 0 && !s) {
      flag(472, `${base}/ScheduleTDS1`, 'TDS on salary needs salary income in Schedule S');
    }
  }
  return out;
}

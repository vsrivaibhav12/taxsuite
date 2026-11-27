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
    expected: number | undefined,
    message: string,
  ): void => {
    if (actual === undefined || expected === undefined) return;
    if (Math.abs(actual - expected) > tolerance) {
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
    const sum = DEDUCTION_SECTIONS.reduce((total, key) => total + (num(vi, key) ?? 0), 0);
    if (viTotal !== undefined) {
      equal(
        17,
        `${incomePath}/DeductUndChapVIA/TotalChapVIADeductions`,
        viTotal,
        gti === undefined ? sum : Math.min(sum, gti),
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
    const expected = Math.max(0, gti - viTotal);
    // s.288A rounds total income to a multiple of ten; the portal text states rule 24 as an
    // exact difference. A result that is a multiple of ten and within 5 of the exact figure is
    // the statutory rounding and is accepted here (assumption A-021, to be confirmed on the portal).
    const statutoryRounding = totalIncome % 10 === 0 && Math.abs(totalIncome - expected) <= 5;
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
          Math.max(0, alv - reduction),
          'Annual value is gross rent less unrealised rent and local taxes',
        );
      }
      const owned = num(rent, 'AnnualOfPropOwned');
      if (owned !== undefined) {
        equal(
          43,
          `${at}/ThirtyPercentOfBalance`,
          num(rent, 'ThirtyPercentOfBalance'),
          owned * 0.3,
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
          thirty + interestPaid,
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
      ? ['IntrstPayUs234A', 'IntrstPayUs234B', 'IntrstPayUs234C', 'LateFilingFee234F'].reduce(
          (total, key) => total + (num(interestBlock, key) ?? 0),
          0,
        )
      : undefined);
  const totalWithInterest = num(tax, 'TotTaxPlusIntrstPay');
  if (totalTaxPayable !== undefined && rebate !== undefined) {
    equal(
      25,
      `${taxPath}/TaxPayableOnRebate`,
      afterRebate,
      Math.max(0, totalTaxPayable - rebate),
      'Tax after rebate is tax payable less the section 87A rebate',
    );
  }
  if (afterRebate !== undefined && cess !== undefined) {
    equal(
      26,
      `${taxPath}/GrossTaxLiability`,
      grossTax,
      afterRebate + cess,
      'Total tax and cess is tax after rebate plus cess',
    );
  }
  if (grossTax !== undefined) {
    equal(
      27,
      `${taxPath}/NetTaxLiability`,
      netTax,
      Math.max(0, grossTax - section89),
      'Balance tax after relief is total tax and cess less section 89 relief',
    );
  }
  const interest = node(tax?.['IntrstPay']);
  if (interest && totalInterest !== undefined) {
    const parts = [
      'IntrstPayUs234A',
      'IntrstPayUs234B',
      'IntrstPayUs234C',
      'LateFilingFee234F',
    ].reduce((total, key) => total + (num(interest, key) ?? 0), 0);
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
      netTax + totalInterest,
      'Total tax, fee and interest is balance tax after relief plus interest and fee',
    );
  }

  // 104-106: taxes paid and balance.
  const totalPaid = num(taxesPaid, 'TotalTaxesPaid');
  if (taxesPaid && totalPaid !== undefined) {
    const parts = ['AdvanceTax', 'TDS', 'TCS', 'SelfAssessmentTax'].reduce(
      (total, key) => total + (num(taxesPaid, key) ?? 0),
      0,
    );
    equal(
      104,
      `${base}/TaxPaid/TaxesPaid/TotalTaxesPaid`,
      totalPaid,
      parts,
      'Total taxes paid is the sum of TDS, TCS, advance tax and self-assessment tax',
    );
  }
  if (totalWithInterest !== undefined && totalPaid !== undefined) {
    equal(
      106,
      `${base}/TaxPaid/BalTaxPayable`,
      num(paid, 'BalTaxPayable'),
      Math.max(0, totalWithInterest - totalPaid),
      'Tax payable is total tax and interest less total taxes paid',
    );
    equal(
      105,
      `${base}/Refund/RefundDue`,
      num(refund, 'RefundDue'),
      Math.max(0, totalPaid - totalWithInterest),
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
  if (
    business !== undefined &&
    (ad || ada || ae) &&
    Math.abs(business - scheduleTotal) > tolerance
  ) {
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
    if (totalLiabilities !== undefined && Math.abs(totalLiabilities - liabilities) > tolerance) {
      flag(
        3,
        `${bpPath}/FinanclPartclrOfBusiness/TotCapLiabilities`,
        'Total capital and liabilities is the sum of its lines',
      );
    }
    if (totalAssets !== undefined && Math.abs(totalAssets - assets) > tolerance) {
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
    if (total !== undefined && Math.abs(total - (bank + cash + other)) > tolerance) {
      flag(
        240,
        `${bpPath}/PersumptiveInc44AD/GrsTotalTrnOver`,
        'Turnover is the sum of bank, cash and other receipts',
      );
    }
    if (income !== undefined) {
      // 5-7: not less than 6% of digital and 8% of other receipts (a higher figure is allowed).
      const floor = bank * 0.06 + (cash + other) * 0.08;
      if (income < Math.round(floor) - 1) {
        flag(
          7,
          `${bpPath}/PersumptiveInc44AD/TotPersumptiveInc44AD`,
          `Presumptive income ${income} is below 6% of bank receipts plus 8% of other receipts (${Math.round(floor)})`,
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
    if (total !== undefined && total > 20000000 && total > 0 && (cash + other) / total > 0.05) {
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
    if (receipts !== undefined && Math.abs(receipts - (bank + cash + other)) > tolerance) {
      flag(
        239,
        `${bpPath}/PersumptiveInc44ADA/GrsReceipt`,
        'Gross receipts are the sum of bank, cash and other receipts',
      );
    }
    if (receipts !== undefined && income !== undefined) {
      if (income < Math.round(receipts * 0.5) - 1) {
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
      if (receipts > 5000000 && receipts > 0 && (cash + other) / receipts > 0.05) {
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
      if (declared !== undefined && Math.abs(declared - sum) > tolerance) {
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

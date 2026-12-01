import { parseMoney, type Decimal } from '../money';

/**
 * Partnership firm / LLP computation for AY 2026-27 (Income-tax Act, 1961): book profit, the
 * s.40(b) limits on partner remuneration and interest, business income, total income and tax, and
 * the split of the results to each partner (s.28(v) income, s.10(2A) exempt share).
 *
 * Pure and deterministic (R6). Every rule below is an ASSUMPTION_OWNER_UNVERIFIED engineering
 * reading of the statute, registered as A-120 to A-125 in docs/ASSUMPTION_REGISTER.md:
 *  - s.40(b)(iv): interest to a partner is allowed only if the deed authorises it, only on capital
 *    and at no more than 12% simple; above that, the interest is disallowed in proportion.
 *  - s.40(b)(v) as amended by the Finance (No. 2) Act, 2024 for AY 2025-26 onwards: remuneration to
 *    a working partner, authorised by the deed, is allowed up to the greater of Rs 3,00,000 or 90%
 *    on the first Rs 6,00,000 of book profit (Rs 3,00,000 on a loss), and 60% of the balance.
 *  - Explanation 3 to s.40(b): book profit is the net profit per the profit and loss account,
 *    computed under Chapter IV-D, increased by all partner remuneration debited.
 *  - First Schedule, Part III: a firm or LLP pays 30%; surcharge 12% above Rs 1 crore with marginal
 *    relief; health and education cess 4%. No rebate and no Chapter VI-A deduction is modelled.
 *  - s.288A and s.288B: total income and tax are rounded to the nearest ten rupees.
 *  - s.10(2A): a partner's share in the firm's total income is exempt. It is taken on the firm's
 *    rounded total income.
 */
export type FirmIssueSeverity = 'BLOCKER' | 'WARNING';

export interface FirmIssue {
  severity: FirmIssueSeverity;
  code: string;
  message: string;
  partnerKey?: string;
}

export interface FirmPartnerInput {
  /** Caller's stable key for the partner (a partner row id). */
  partnerKey: string;
  name: string;
  /** Profit-sharing ratio in percent, e.g. "33.33". */
  profitSharePercent: string;
  /** Working partner in the sense of Explanation 1 to s.40(b); null until confirmed. */
  isWorkingPartner: boolean | null;
  /** Remuneration debited in the firm's profit and loss account for this partner. */
  remunerationPaid: string;
  /** Interest on capital debited for this partner. */
  interestPaid: string;
  /** Rate of interest per annum the books charged, in percent. */
  interestRatePercent: string;
  /** The partnership deed authorises the remuneration (s.40(b)(v)); null until confirmed. */
  deedAuthorisesRemuneration: boolean | null;
  /** The partnership deed authorises the interest (s.40(b)(iv)); null until confirmed. */
  deedAuthorisesInterest: boolean | null;
}

export interface FirmComputationInput {
  /** Net profit per the profit and loss account after partner remuneration and interest; negative for a loss. */
  netProfitPerBooks: string;
  bookDepreciation: string;
  /** Depreciation allowed under s.32 (Chapter IV-D). */
  taxDepreciation: string;
  /** Other disallowances added back to the book profit (other than s.40(b)). */
  otherAdditions: string;
  /** Other allowances deducted (other than s.40(b)). */
  otherDeductions: string;
  partners: FirmPartnerInput[];
}

export interface FirmPartnerAllocation {
  partnerKey: string;
  name: string;
  profitSharePercent: string;
  remunerationPaid: string;
  remunerationAllowed: string;
  remunerationDisallowed: string;
  interestPaid: string;
  interestAllowed: string;
  interestDisallowed: string;
  /** s.10(2A): the partner's share of the firm's total income. */
  exemptShare: string;
}

export interface FirmTraceLine {
  code: string;
  label: string;
  amount: string;
  provision: string;
  explanation: string;
}

export interface FirmTax {
  taxOnTotalIncome: string;
  surcharge: string;
  marginalRelief: string;
  cess: string;
  totalTax: string;
}

export interface FirmComputation {
  bookProfit: string;
  remunerationLimit: string;
  totalRemunerationPaid: string;
  totalRemunerationAllowed: string;
  totalInterestPaid: string;
  totalInterestAllowed: string;
  /** Amount added back under s.40(b): disallowed remuneration plus disallowed interest. */
  s40bDisallowed: string;
  businessIncome: string;
  totalIncome: string;
  tax: FirmTax;
  partners: FirmPartnerAllocation[];
  issues: FirmIssue[];
  trace: FirmTraceLine[];
}

const ZERO = parseMoney('0');
const HUNDRED = parseMoney('100');
const CRORE = parseMoney('10000000');
const FIRST_SLAB = parseMoney('600000');
const FLOOR = parseMoney('300000');
const INTEREST_CAP_PERCENT = parseMoney('12');
const FIRM_TAX_RATE = parseMoney('0.30');
const SURCHARGE_RATE = parseMoney('0.12');
const CESS_RATE = parseMoney('0.04');
const NINETY = parseMoney('0.9');
const SIXTY = parseMoney('0.6');

const s = (value: Decimal): string => value.toFixed(2);
const max0 = (value: Decimal): Decimal => (value.isNegative() ? ZERO : value);
const roundToTen = (value: Decimal): Decimal => value.div(10).toDecimalPlaces(0, 4).mul(10);
const paise = (value: Decimal): Decimal => value.toDecimalPlaces(2, 4);

/** The aggregate remuneration limit of s.40(b)(v) for a given book profit. */
export function remunerationLimit(bookProfit: Decimal): Decimal {
  if (bookProfit.lte(ZERO)) return FLOOR;
  const onFirst = bookProfit.lte(FIRST_SLAB) ? bookProfit : FIRST_SLAB;
  const ninety = onFirst.mul(NINETY);
  const firstLimit = ninety.gt(FLOOR) ? ninety : FLOOR;
  if (bookProfit.lte(FIRST_SLAB)) return firstLimit;
  return firstLimit.plus(bookProfit.minus(FIRST_SLAB).mul(SIXTY));
}

interface TaxParts {
  base: Decimal;
  surcharge: Decimal;
  relief: Decimal;
  cess: Decimal;
  total: Decimal;
}

export function firmTax(totalIncome: Decimal): TaxParts {
  const base = totalIncome.mul(FIRM_TAX_RATE);
  let surcharge = ZERO;
  let relief = ZERO;
  if (totalIncome.gt(CRORE)) {
    surcharge = base.mul(SURCHARGE_RATE);
    // Marginal relief: tax plus surcharge may not exceed the tax at Rs 1 crore plus the excess income.
    const ceiling = CRORE.mul(FIRM_TAX_RATE).plus(totalIncome.minus(CRORE));
    if (base.plus(surcharge).gt(ceiling)) {
      relief = base.plus(surcharge).minus(ceiling);
      surcharge = max0(surcharge.minus(relief));
    }
  }
  const beforeCess = base.plus(surcharge);
  const cess = beforeCess.mul(CESS_RATE);
  return { base, surcharge, relief, cess, total: roundToTen(beforeCess.plus(cess)) };
}

interface Row {
  p: FirmPartnerInput;
  remPaid: Decimal;
  intPaid: Decimal;
  remEligible: Decimal;
  intAllowed: Decimal;
}

function assess(p: FirmPartnerInput, issues: FirmIssue[]): Row {
  const remPaid = parseMoney(p.remunerationPaid, 'remunerationPaid');
  const intPaid = parseMoney(p.interestPaid, 'interestPaid');
  const rate = parseMoney(p.interestRatePercent, 'interestRatePercent');
  let remEligible = ZERO;
  if (remPaid.gt(ZERO)) {
    if (p.isWorkingPartner === null || p.deedAuthorisesRemuneration === null) {
      issues.push({
        severity: 'BLOCKER',
        code: 'S40B_REMUNERATION_FACTS_UNCONFIRMED',
        message: `Confirm whether ${p.name} is a working partner and whether the deed authorises remuneration`,
        partnerKey: p.partnerKey,
      });
    } else if (p.isWorkingPartner && p.deedAuthorisesRemuneration) {
      remEligible = remPaid;
    }
  }
  let intAllowed = ZERO;
  if (intPaid.gt(ZERO)) {
    if (p.deedAuthorisesInterest === null) {
      issues.push({
        severity: 'BLOCKER',
        code: 'S40B_INTEREST_FACTS_UNCONFIRMED',
        message: `Confirm whether the deed authorises interest to ${p.name}`,
        partnerKey: p.partnerKey,
      });
    } else if (p.deedAuthorisesInterest) {
      intAllowed = paise(
        rate.gt(INTEREST_CAP_PERCENT) ? intPaid.mul(INTEREST_CAP_PERCENT).div(rate) : intPaid,
      );
    }
  }
  return { p, remPaid, intPaid, remEligible, intAllowed };
}

export function computeFirm(input: FirmComputationInput): FirmComputation {
  const issues: FirmIssue[] = [];
  const trace: FirmTraceLine[] = [];
  const add = (
    code: string,
    label: string,
    amount: Decimal,
    provision: string,
    explanation: string,
  ): void => {
    trace.push({ code, label, amount: s(amount), provision, explanation });
  };

  const netProfit = parseMoney(input.netProfitPerBooks, 'netProfitPerBooks');
  const bookDep = parseMoney(input.bookDepreciation, 'bookDepreciation');
  const taxDep = parseMoney(input.taxDepreciation, 'taxDepreciation');
  const otherAdd = parseMoney(input.otherAdditions, 'otherAdditions');
  const otherDed = parseMoney(input.otherDeductions, 'otherDeductions');

  const shareTotal = input.partners.reduce(
    (sum, p) => sum.plus(parseMoney(p.profitSharePercent, 'profitSharePercent')),
    ZERO,
  );
  if (input.partners.length === 0) {
    issues.push({
      severity: 'BLOCKER',
      code: 'FIRM_NO_PARTNERS',
      message: 'The firm has no partners recorded; s.40(b) and the partner split need them',
    });
  } else if (!shareTotal.eq(HUNDRED)) {
    issues.push({
      severity: 'BLOCKER',
      code: 'FIRM_SHARES_NOT_100',
      message: `Profit-sharing ratios add to ${s(shareTotal)}%, not 100%`,
    });
  }

  const rows = input.partners.map((p) => assess(p, issues));
  const totalRemPaid = rows.reduce((sum, r) => sum.plus(r.remPaid), ZERO);
  const totalIntPaid = rows.reduce((sum, r) => sum.plus(r.intPaid), ZERO);
  const intAllowedTotal = rows.reduce((sum, r) => sum.plus(r.intAllowed), ZERO);
  const intExcess = totalIntPaid.minus(intAllowedTotal);

  // Explanation 3: book profit before partner remuneration, on Chapter IV-D principles.
  const bookProfit = netProfit
    .plus(totalRemPaid)
    .plus(bookDep)
    .minus(taxDep)
    .plus(otherAdd)
    .minus(otherDed)
    .plus(intExcess);
  add(
    'FIRM.BOOK_PROFIT',
    'Book profit',
    bookProfit,
    's.40(b) Explanation 3',
    'Net profit per books + all partner remuneration debited + book depreciation - s.32 depreciation + other disallowances - other allowances + interest above the s.40(b)(iv) limit.',
  );
  const limit = remunerationLimit(bookProfit);
  add(
    'FIRM.REMUNERATION_LIMIT',
    'Aggregate remuneration limit',
    limit,
    's.40(b)(v) (Finance (No. 2) Act, 2024)',
    'Greater of Rs 3,00,000 or 90% on the first Rs 6,00,000 of book profit (Rs 3,00,000 on a loss), plus 60% of the balance.',
  );

  // The limit is on the aggregate; it is split pro rata to eligible remuneration (assumption).
  const eligibleTotal = rows.reduce((sum, r) => sum.plus(r.remEligible), ZERO);
  const allowedTotal = paise(eligibleTotal.lt(limit) ? eligibleTotal : limit);
  const allowances = rows.map((r) =>
    eligibleTotal.isZero() ? ZERO : paise(allowedTotal.mul(r.remEligible).div(eligibleTotal)),
  );
  const drift = allowedTotal.minus(allowances.reduce((a, b) => a.plus(b), ZERO));
  if (!drift.isZero() && allowances.length > 0) {
    // A paisa of rounding goes to the row with the largest eligible remuneration, so the total ties.
    let largest = 0;
    rows.forEach((r, i) => {
      if (r.remEligible.gt(rows[largest]?.remEligible ?? ZERO)) largest = i;
    });
    allowances[largest] = (allowances[largest] ?? ZERO).plus(drift);
  }
  const remAllowedSum = allowances.reduce((a, b) => a.plus(b), ZERO);

  const s40bDisallowed = totalRemPaid.minus(remAllowedSum).plus(intExcess);
  add(
    'FIRM.S40B_DISALLOWED',
    'Partner remuneration and interest disallowed',
    s40bDisallowed,
    's.40(b)',
    'Remuneration to non-working or unauthorised partners and above the limit, plus interest above 12% or unauthorised.',
  );

  // Interest above the limit is already inside the book profit, so only remuneration comes off.
  const businessIncome = bookProfit.minus(remAllowedSum);
  add(
    'FIRM.BUSINESS_INCOME',
    'Income from business or profession',
    businessIncome,
    'ss.28 to 44DB, s.40(b)',
    'Book profit less the remuneration allowed under s.40(b)(v).',
  );
  const totalIncome = roundToTen(max0(businessIncome));
  add(
    'FIRM.TOTAL_INCOME',
    'Total income (rounded to ten rupees)',
    totalIncome,
    's.288A',
    'Business income, nil if a loss (the loss carry-forward is not modelled here).',
  );
  const t = firmTax(totalIncome);
  add(
    'FIRM.TAX',
    'Tax with surcharge and cess',
    t.total,
    'First Schedule Part III; s.288B',
    '30% flat; surcharge 12% above Rs 1 crore with marginal relief; cess 4%; rounded to ten rupees.',
  );
  if (totalIncome.gt(parseMoney('2000000'))) {
    issues.push({
      severity: 'WARNING',
      code: 'AMT_NOT_EVALUATED',
      message:
        'Alternate minimum tax (s.115JC) is not evaluated; with no Chapter VI-A deduction modelled it cannot exceed the 30% tax',
    });
  }

  const partners: FirmPartnerAllocation[] = rows.map((r, i) => {
    const remAllowed = allowances[i] ?? ZERO;
    const pct = parseMoney(r.p.profitSharePercent);
    return {
      partnerKey: r.p.partnerKey,
      name: r.p.name,
      profitSharePercent: pct.toFixed(2),
      remunerationPaid: s(r.remPaid),
      remunerationAllowed: s(remAllowed),
      remunerationDisallowed: s(r.remPaid.minus(remAllowed)),
      interestPaid: s(r.intPaid),
      interestAllowed: s(r.intAllowed),
      interestDisallowed: s(r.intPaid.minus(r.intAllowed)),
      exemptShare: s(paise(totalIncome.mul(pct).div(HUNDRED))),
    };
  });
  add(
    'FIRM.EXEMPT_SHARE',
    "Partners' exempt share of firm income",
    partners.reduce((sum, a) => sum.plus(parseMoney(a.exemptShare)), ZERO),
    's.10(2A)',
    "Each partner's profit share % of the firm's total income.",
  );

  return {
    bookProfit: s(bookProfit),
    remunerationLimit: s(limit),
    totalRemunerationPaid: s(totalRemPaid),
    totalRemunerationAllowed: s(remAllowedSum),
    totalInterestPaid: s(totalIntPaid),
    totalInterestAllowed: s(intAllowedTotal),
    s40bDisallowed: s(s40bDisallowed),
    businessIncome: s(businessIncome),
    totalIncome: s(totalIncome),
    tax: {
      taxOnTotalIncome: s(t.base),
      surcharge: s(t.surcharge),
      marginalRelief: s(t.relief),
      cess: s(t.cess),
      totalTax: s(t.total),
    },
    partners,
    issues,
    trace,
  };
}

import type { DecimalString, ISODate } from '@taxsuite/domain';
import type { RuleBundle } from '../interfaces';
import { formatDecimal, parseMoney, type Decimal } from '../money';

const ZERO = parseMoney('0');
const HUNDRED = parseMoney('100');

/**
 * Advance-tax projection (planning), separate from the liability calculation. It turns a
 * projected tax liability into the instalment schedule of ss.207 to 211 and estimates the s.234C
 * exposure for what has not been paid. The instalment dates, percentages, months and rate come
 * from the release's S234C provision, so nothing here is a second source of tax law.
 *
 * STATUS: planning aid only, owner-unverified (assumption A-067). It does not file, pay or
 * compute the interest that goes into a return; `computeInterest` does that.
 */
export interface AdvanceTaxProjectionInput {
  bundle: RuleBundle;
  /** Projected tax, surcharge and cess for the year, after reliefs. */
  projectedTaxLiability: DecimalString;
  /** TDS and TCS expected for the year; advance tax is due on the tax net of these (s.208). */
  expectedTdsTcs: DecimalString;
  /** Advance tax already paid. */
  paid: ReadonlyArray<{ paidOn: ISODate; amount: DecimalString }>;
  /** Resident senior citizen without business income: no advance tax (s.207(2)). */
  seniorCitizenWithoutBusinessIncome?: boolean;
  /** Presumptive income under s.44AD / 44ADA: a single instalment by 15 March (s.211(1)(b)). */
  presumptiveBusiness?: boolean;
}

export interface AdvanceTaxInstalment {
  dueDate: ISODate;
  cumulativePercent: DecimalString;
  /** Cumulative advance tax that should have been paid by the due date. */
  cumulativeRequired: DecimalString;
  /** Cumulative advance tax actually paid on or before the due date. */
  cumulativePaid: DecimalString;
  /** Cumulative shortfall at the due date (never negative). */
  shortfall: DecimalString;
  /** Amount still to pay in this instalment alone, given payments before the previous due date. */
  amountDueThisInstalment: DecimalString;
  months: number;
  /** Estimated s.234C interest for this instalment; zero within the s.234C tolerance. */
  estimatedInterest: DecimalString;
  withinTolerance: boolean;
}

export interface AdvanceTaxProjection {
  status: 'NOT_REQUIRED' | 'SCHEDULE';
  reason?: string;
  netTaxPayable: DecimalString;
  threshold: DecimalString;
  instalments: AdvanceTaxInstalment[];
  totalPaid: DecimalString;
  totalShortfallAtYearEnd: DecimalString;
  estimatedInterest234C: DecimalString;
  caveats: string[];
}

interface Instalment {
  dueDate: ISODate;
  cumulativePercent: Decimal;
  months: number;
  tolerancePercent?: Decimal;
}

function readProvision(bundle: RuleBundle): {
  threshold: Decimal;
  rate: Decimal;
  instalments: Instalment[];
} {
  const provisions = bundle.parameters['INTEREST.PROVISIONS'];
  const provision = (Array.isArray(provisions) ? provisions : []).find(
    (entry): entry is Record<string, unknown> =>
      typeof entry === 'object' && entry !== null && (entry as { code?: unknown }).code === 'S234C',
  );
  if (!provision) {
    throw new Error(
      'the release has no S234C provision, so no advance-tax schedule can be projected',
    );
  }
  const rows = provision['instalments'];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('the S234C provision lists no instalments');
  }
  return {
    threshold: parseMoney(String(provision['advanceTaxThreshold'] ?? '10000')),
    rate: parseMoney(String(provision['ratePerMonth'] ?? '0.01')),
    instalments: rows.map((row) => {
      const record = row as Record<string, unknown>;
      return {
        dueDate: String(record['dueDate']),
        cumulativePercent: parseMoney(String(record['cumulativePercent'])),
        months: Number(record['months']),
        ...(record['tolerancePercent'] !== undefined
          ? { tolerancePercent: parseMoney(String(record['tolerancePercent'])) }
          : {}),
      };
    }),
  };
}

export function projectAdvanceTax(input: AdvanceTaxProjectionInput): AdvanceTaxProjection {
  const { threshold, rate, instalments } = readProvision(input.bundle);
  const liability = parseMoney(input.projectedTaxLiability);
  const credits = parseMoney(input.expectedTdsTcs);
  const netRaw = liability.minus(credits);
  const net = netRaw.isNegative() ? ZERO : netRaw;
  const paid = input.paid.map((payment) => ({
    paidOn: payment.paidOn,
    amount: parseMoney(payment.amount),
  }));
  const totalPaid = paid.reduce((sum, payment) => sum.plus(payment.amount), ZERO);
  const caveats = [
    'Planning estimate only, from the S234C provision of the release (owner-unverified, A-067); the return uses computeInterest.',
    'Capital-gain, dividend and lottery shortfalls are treated as ordinary shortfalls; the provisos that spread them over later instalments are not modelled.',
  ];

  const base = {
    netTaxPayable: formatDecimal(net),
    threshold: formatDecimal(threshold),
    totalPaid: formatDecimal(totalPaid),
    caveats,
  };
  if (input.seniorCitizenWithoutBusinessIncome) {
    return {
      ...base,
      status: 'NOT_REQUIRED',
      reason: 'A resident senior citizen with no business income pays no advance tax (s.207(2)).',
      instalments: [],
      totalShortfallAtYearEnd: formatDecimal(ZERO),
      estimatedInterest234C: formatDecimal(ZERO),
    };
  }
  if (net.lessThan(threshold)) {
    return {
      ...base,
      status: 'NOT_REQUIRED',
      reason: `Tax after TDS/TCS is below ${formatDecimal(threshold)}, so advance tax is not payable (s.208).`,
      instalments: [],
      totalShortfallAtYearEnd: formatDecimal(ZERO),
      estimatedInterest234C: formatDecimal(ZERO),
    };
  }

  const schedule: Instalment[] = input.presumptiveBusiness
    ? [instalments[instalments.length - 1] as Instalment].map((last) => ({
        ...last,
        cumulativePercent: HUNDRED,
        months: last.months,
      }))
    : instalments;
  if (input.presumptiveBusiness) {
    caveats.push(
      'Presumptive business income: the whole advance tax is due in one instalment on the last date (s.211(1)(b)).',
    );
  }

  let interestTotal = ZERO;
  let previousRequired = ZERO;
  const rows: AdvanceTaxInstalment[] = schedule.map((instalment) => {
    const required = net.times(instalment.cumulativePercent).dividedBy(HUNDRED).toDecimalPlaces(2);
    const paidByDue = paid
      .filter((payment) => payment.paidOn <= instalment.dueDate)
      .reduce((sum, payment) => sum.plus(payment.amount), ZERO);
    const shortfallRaw = required.minus(paidByDue);
    // Rule 119A: interest runs on the shortfall rounded down to a multiple of Rs 100.
    const shortfall = shortfallRaw.isNegative()
      ? ZERO
      : shortfallRaw.dividedBy(HUNDRED).floor().times(HUNDRED);
    const tolerance = instalment.tolerancePercent
      ? net.times(instalment.tolerancePercent).dividedBy(HUNDRED)
      : undefined;
    const withinTolerance = tolerance !== undefined && paidByDue.greaterThanOrEqualTo(tolerance);
    // 1% per month on the shortfall, with no interest when the s.234C tolerance is met.
    const interest = withinTolerance
      ? ZERO
      : shortfall.times(rate).times(instalment.months).toDecimalPlaces(2);
    interestTotal = interestTotal.plus(interest);
    const dueThis = required.minus(previousRequired);
    previousRequired = required;
    return {
      dueDate: instalment.dueDate,
      cumulativePercent: formatDecimal(instalment.cumulativePercent),
      cumulativeRequired: formatDecimal(required),
      cumulativePaid: formatDecimal(paidByDue),
      shortfall: formatDecimal(shortfall),
      amountDueThisInstalment: formatDecimal(dueThis),
      months: instalment.months,
      estimatedInterest: formatDecimal(interest),
      withinTolerance,
    };
  });

  const yearEndShortfall = net.minus(totalPaid);
  return {
    ...base,
    status: 'SCHEDULE',
    instalments: rows,
    totalShortfallAtYearEnd: formatDecimal(yearEndShortfall.isNegative() ? ZERO : yearEndShortfall),
    estimatedInterest234C: formatDecimal(interestTotal),
  };
}

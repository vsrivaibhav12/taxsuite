import type {
  ISODate,
  InterestComponentResult,
  InterestComponentStatus,
  InterestStatus,
  TaxCaseInput,
  TaxCredit,
} from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import { isEffectiveOn, parseIsoDate } from '../routing';
import type { CalculationTraceBuilder } from '../trace';
import { resolveAgeCategory } from './age-category';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { isNonResident } from './residency';

const ZERO = parseMoney('0');
const HUNDRED = parseMoney('100');
const INTEREST_PARAMETER = 'INTEREST.PROVISIONS';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type { InterestComponentResult, InterestStatus } from '@taxsuite/domain';

export interface InterestResult {
  status: InterestStatus;
  /** Present only when status is COMPUTED; never a silent zero substitute. */
  total?: Decimal;
  components: InterestComponentResult[];
}

type Trigger = 'LATE_FILING' | 'TAX_SHORTFALL' | 'INSTALMENT_SHORTFALL' | 'LATE_FEE';
type BaseMethodology = 'TAX_LESS_PREPAID_BY_DUE_DATE' | 'GROSS_TAX' | 'TAX_LESS_SOURCE_CREDITS';
type StartFrom = 'DUE_DATE' | 'DAY_AFTER_PERIOD_END';
type MonthCounting = 'PART_MONTH_AS_FULL' | 'WHOLE_MONTHS';
type Reporter = (code: string, message: string, path?: string) => void;

interface InstalmentInstruction {
  dueDate: ISODate;
  cumulativePercent: Decimal;
  /** Fixed number of months charged for this instalment (s.234C: 3,3,3,1). */
  months?: number;
  /** No interest when advance tax paid by the due date reaches this percent (s.234C provisos: 12, 36). */
  tolerancePercent?: Decimal;
}

interface InterestInstruction {
  code: string;
  label: string;
  trigger: Trigger;
  ratePerMonth: Decimal;
  baseMethodology: BaseMethodology;
  monthCounting: MonthCounting;
  minimumBase: Decimal;
  minimumInterest: Decimal;
  /** Advance tax applies only when tax less TDS/TCS reaches this amount (s.208: 10,000). */
  advanceTaxThreshold: Decimal;
  /** TAX_SHORTFALL only: no interest when advance tax paid by period end reaches this percent of assessed tax (s.234B: 90). */
  paidThresholdPercent?: Decimal;
  startFrom: StartFrom;
  /** Fact code that, when CONFIRMED as "true", exempts the person from advance tax (s.207 senior citizen). */
  exemptionFactCode?: string;
  instalments: InstalmentInstruction[];
  /** LATE_FEE only (s.234F): a flat fee for a late return, capped for low incomes. */
  fee?: FeeInstruction;
  legalProvision: string;
  sourceId: string;
  effectiveFrom: ISODate;
  effectiveTo?: ISODate;
}

interface FeeInstruction {
  /** Fee when the return is filed on or before `earlyUntil`. */
  earlyAmount: Decimal;
  earlyUntil: ISODate;
  /** Fee in every other late case. */
  otherAmount: Decimal;
  /** The fee cannot exceed `lowIncomeCap` when total income does not exceed this. */
  lowIncomeThreshold: Decimal;
  lowIncomeCap: Decimal;
}

const TRIGGERS: ReadonlySet<Trigger> = new Set([
  'LATE_FILING',
  'TAX_SHORTFALL',
  'INSTALMENT_SHORTFALL',
  'LATE_FEE',
]);
const BASES: ReadonlySet<BaseMethodology> = new Set([
  'TAX_LESS_PREPAID_BY_DUE_DATE',
  'GROSS_TAX',
  'TAX_LESS_SOURCE_CREDITS',
]);
const START_FROM: ReadonlySet<StartFrom> = new Set(['DUE_DATE', 'DAY_AFTER_PERIOD_END']);
const MONTH_COUNTING: ReadonlySet<MonthCounting> = new Set(['PART_MONTH_AS_FULL', 'WHOLE_MONTHS']);
const ADVANCE_TYPES = new Set(['ADVANCE_TAX', 'SELF_ASSESSMENT_TAX']);
/** Section 234C counts advance tax only; self-assessment tax is not an instalment. */
const INSTALMENT_TYPES = new Set(['ADVANCE_TAX']);
const SELF_ASSESSMENT_TYPE = 'SELF_ASSESSMENT_TAX';
const PRESUMPTIVE_SCHEMES = new Set(['S44AD', 'S44ADA']);
const SOURCE_CREDIT_TYPES = new Set(['TDS', 'TCS']);

/**
 * Interest is derived from the case snapshot and a declarative instruction
 * release. The release never stores a taxpayer base or month count: it states
 * the trigger, rate, base methodology and month convention, and the engine
 * reads due dates, filing dates and payment dates from the immutable inputs.
 *
 * A missing instruction is a blocking state, never a silent zero. The caller
 * decides whether the state blocks (FINAL) or is recorded on a labelled
 * preview. This module encodes no statutory rate: every instruction names its
 * own legal provision and source, and statutory values require CA approval.
 */
export function computeInterest(args: {
  input: TaxCaseInput;
  taxBeforeInterest: Decimal;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
  preview: boolean;
  /** Optional released rounding for each interest base (Rules 2026 / Rule 119A mechanism). */
  roundBase?: (amount: Decimal, context: string) => Decimal;
  /**
   * Tax, with its share of surcharge and cess, on capital gains and dividends that arose after a
   * date (provisos to s.234C). Absent means the provisos are not applied.
   */
  lateTaxAfter?: (date: ISODate) => Decimal;
  /** Total income of the applied regime, for the s.234F low-income cap. */
  totalIncome?: Decimal;
}): InterestResult {
  const { input, taxBeforeInterest, reader, trace, issues, preview, roundBase, lateTaxAfter } =
    args;
  const asOf = input.case.taxPeriod.periodEnd;
  const report: Reporter = (code, message, path) => {
    if (preview) {
      issues.warning(`PREVIEW_${code}`, `${message}; preview only and NOT A TAX RESULT`, path);
    } else {
      issues.blocker(code, message, path);
    }
  };

  if (!reader.has(INTEREST_PARAMETER)) {
    report(
      'INTEREST_RULE_MISSING',
      `release ${input.case.taxPeriod.periodCode} has no ${INTEREST_PARAMETER}; interest is not computed`,
      `/parameters/${INTEREST_PARAMETER}`,
    );
    trace.add({
      lineCode: 'INTEREST.NOT_COMPUTED',
      label: 'Interest on tax',
      method: 'no interest instruction in the release',
      explanation:
        'Interest was not computed because the release defines no interest instruction. Zero is not asserted.',
    });
    return { status: 'MISSING_RULE', components: [] };
  }

  const citation = reader.citation(INTEREST_PARAMETER);
  let envelopeOk = false;
  if (citation) {
    try {
      envelopeOk = isEffectiveOn(asOf, citation.effectiveFrom, citation.effectiveTo);
    } catch {
      envelopeOk = false;
    }
  }
  const raw = reader.objects(INTEREST_PARAMETER);
  if (!envelopeOk) {
    report(
      'INTEREST_RULE_MISSING',
      `${INTEREST_PARAMETER} has no effective, cited instruction for ${asOf}; interest is not computed`,
      `/parameters/${INTEREST_PARAMETER}`,
    );
    trace.add({
      lineCode: 'INTEREST.NOT_COMPUTED',
      label: 'Interest on tax',
      method: 'no effective interest instruction',
      explanation:
        'Interest was not computed because no effective interest instruction is available. Zero is not asserted.',
    });
    return { status: 'MISSING_RULE', components: [] };
  }
  if (raw.length === 0) {
    report(
      'INTEREST_NOT_COMPUTED',
      `${INTEREST_PARAMETER} is empty; interest is not computed`,
      `/parameters/${INTEREST_PARAMETER}`,
    );
    trace.add({
      lineCode: 'INTEREST.NOT_COMPUTED',
      label: 'Interest on tax',
      method: 'empty interest instruction list',
      explanation: 'Interest was not computed because the release lists no provision.',
    });
    return { status: 'NOT_COMPUTED', components: [] };
  }

  let ruleBroken = false;
  const instructions: InterestInstruction[] = [];
  for (const [index, item] of raw.entries()) {
    const parsed = parseInstruction(item, index, asOf, report);
    if (parsed) instructions.push(parsed);
    else ruleBroken = true;
  }

  const due = readDateFact(input, 'ITR_DUE_DATE');
  const filing = readDateFact(input, 'ITR_FILING_DATE');
  let factsMissing = false;
  if (!due) {
    factsMissing = true;
    report(
      'INTEREST_FACT_MISSING',
      'ITR_DUE_DATE is required to derive the interest period and base',
      '/facts/ITR_DUE_DATE',
    );
  }
  if (!filing) {
    factsMissing = true;
    report(
      'INTEREST_FACT_MISSING',
      'ITR_FILING_DATE is required to derive the interest period',
      '/facts/ITR_FILING_DATE',
    );
  }

  const components: InterestComponentResult[] = [];
  let total = ZERO;
  for (const instruction of instructions) {
    const computed = computeComponent({
      instruction,
      input,
      taxBeforeInterest,
      due,
      filing,
      report,
      roundBase,
      lateTaxAfter,
      totalIncome: args.totalIncome,
    });
    if (computed.status === 'COMPUTED' || computed.status === 'COMPUTED_ZERO') {
      total = total.plus(parseMoney(computed.amount ?? '0'));
    }
    if (computed.status === 'MISSING_FACTS') factsMissing = true;
    components.push(computed);
    trace.add({
      lineCode: `INTEREST.${instruction.code}`,
      label: instruction.label,
      amount: computed.amount,
      method:
        computed.status === 'COMPUTED' || computed.status === 'COMPUTED_ZERO'
          ? `base ${computed.baseAmount ?? '0.00'} x ${formatDecimal(instruction.ratePerMonth)} per month x ${computed.months ?? 0} month(s)`
          : `not computed: ${computed.status}`,
      legalProvision: instruction.legalProvision,
      ruleParameterCode: INTEREST_PARAMETER,
      explanation: computed.explanation,
    });
  }

  const status: InterestStatus = ruleBroken
    ? 'MISSING_RULE'
    : factsMissing || components.some((component) => component.status === 'MISSING_FACTS')
      ? 'MISSING_FACTS'
      : 'COMPUTED';

  trace.add({
    lineCode: 'INTEREST.TOTAL',
    label: 'Interest on tax',
    amount: status === 'COMPUTED' ? formatDecimal(total) : undefined,
    method:
      status === 'COMPUTED'
        ? 'sum of released interest instructions computed from the case snapshot'
        : `not computed (${status})`,
    ruleParameterCode: INTEREST_PARAMETER,
    explanation:
      status === 'COMPUTED'
        ? `Interest computed as ${formatDecimal(total)} from the snapshot dates and payments.`
        : `Interest is ${status}; no total is asserted.`,
  });

  return { status, ...(status === 'COMPUTED' ? { total } : {}), components };
}

function parseInstruction(
  raw: Record<string, unknown>,
  index: number,
  asOf: ISODate,
  report: Reporter,
): InterestInstruction | null {
  const path = `/parameters/${INTEREST_PARAMETER}[${index}]`;
  const fail = (message: string): null => {
    report('INVALID_INTEREST_INSTRUCTION', message, path);
    return null;
  };

  const code = text(raw['code']);
  const trigger = raw['trigger'];
  const baseMethodology = raw['baseMethodology'];
  const monthCounting = raw['monthCounting'];
  const legalProvision = text(raw['legalProvision']);
  const sourceId = text(raw['sourceId']);
  const effectiveFrom = text(raw['effectiveFrom']);
  const effectiveTo =
    raw['effectiveTo'] === undefined ? undefined : (text(raw['effectiveTo']) ?? undefined);

  if (!code) return fail('code must be a non-empty string');
  if (typeof trigger !== 'string' || !TRIGGERS.has(trigger as Trigger)) {
    return fail(`trigger must be one of ${[...TRIGGERS].join(', ')}`);
  }
  if (typeof baseMethodology !== 'string' || !BASES.has(baseMethodology as BaseMethodology)) {
    return fail(`baseMethodology must be one of ${[...BASES].join(', ')}`);
  }
  if (typeof monthCounting !== 'string' || !MONTH_COUNTING.has(monthCounting as MonthCounting)) {
    return fail(`monthCounting must be one of ${[...MONTH_COUNTING].join(', ')}`);
  }
  if (!legalProvision) return fail('legalProvision is required for every instruction');
  if (!sourceId) return fail('sourceId is required for every instruction');
  if (!effectiveFrom) return fail('effectiveFrom is required for every instruction');
  if (!validDate(effectiveFrom)) return fail('effectiveFrom must be YYYY-MM-DD');
  if (effectiveTo !== undefined && !validDate(effectiveTo)) {
    return fail('effectiveTo must be YYYY-MM-DD');
  }

  const rate = decimalField(raw['ratePerMonth'], 'ratePerMonth', fail);
  if (!rate) return null;
  if (rate.isNegative()) return fail('ratePerMonth must not be negative');

  const minimumBase =
    raw['minimumBase'] === undefined ? ZERO : decimalField(raw['minimumBase'], 'minimumBase', fail);
  if (!minimumBase) return null;
  if (minimumBase.isNegative()) return fail('minimumBase must not be negative');

  const minimumInterest =
    raw['minimumInterest'] === undefined
      ? ZERO
      : decimalField(raw['minimumInterest'], 'minimumInterest', fail);
  if (!minimumInterest) return null;
  if (minimumInterest.isNegative()) return fail('minimumInterest must not be negative');

  const advanceTaxThreshold =
    raw['advanceTaxThreshold'] === undefined
      ? ZERO
      : decimalField(raw['advanceTaxThreshold'], 'advanceTaxThreshold', fail);
  if (!advanceTaxThreshold) return null;
  if (advanceTaxThreshold.isNegative()) return fail('advanceTaxThreshold must not be negative');

  let paidThresholdPercent: Decimal | undefined;
  if (raw['paidThresholdPercent'] !== undefined) {
    const parsedPercent = decimalField(raw['paidThresholdPercent'], 'paidThresholdPercent', fail);
    if (!parsedPercent) return null;
    if (parsedPercent.isNegative() || parsedPercent.greaterThan(HUNDRED)) {
      return fail('paidThresholdPercent must be between 0 and 100');
    }
    paidThresholdPercent = parsedPercent;
  }
  const startFromRaw = raw['startFrom'] ?? 'DUE_DATE';
  if (typeof startFromRaw !== 'string' || !START_FROM.has(startFromRaw as StartFrom)) {
    return fail(`startFrom must be one of ${[...START_FROM].join(', ')}`);
  }
  const exemptionFactCode = text(raw['exemptionFactCode']) ?? undefined;

  try {
    if (!isEffectiveOn(asOf, effectiveFrom, effectiveTo ?? undefined)) {
      report(
        'INTEREST_INSTRUCTION_NOT_EFFECTIVE',
        `${code} is not effective on ${asOf} (${effectiveFrom} to ${effectiveTo ?? 'open'})`,
        path,
      );
      return null;
    }
  } catch (error) {
    return fail((error as Error).message);
  }

  const instalments: InstalmentInstruction[] = [];
  if (trigger === 'INSTALMENT_SHORTFALL') {
    const rawInstalments = raw['instalments'];
    if (!Array.isArray(rawInstalments) || rawInstalments.length === 0) {
      return fail('instalment instructions require a non-empty instalments array');
    }
    for (const [position, rawInstalment] of rawInstalments.entries()) {
      if (
        rawInstalment === null ||
        typeof rawInstalment !== 'object' ||
        Array.isArray(rawInstalment)
      ) {
        return fail(`instalments[${position}] must be an object`);
      }
      const item = rawInstalment as Record<string, unknown>;
      const dueDate = validDate(item['dueDate']);
      const percent = decimalField(
        item['cumulativePercent'],
        `instalments[${position}].cumulativePercent`,
        fail,
      );
      if (!dueDate) return fail(`instalments[${position}].dueDate must be YYYY-MM-DD`);
      if (!percent) return null;
      if (percent.isNegative() || percent.greaterThan(HUNDRED)) {
        return fail(`instalments[${position}].cumulativePercent must be between 0 and 100`);
      }
      let months: number | undefined;
      if (item['months'] !== undefined) {
        const rawMonths = item['months'];
        if (typeof rawMonths !== 'number' || !Number.isInteger(rawMonths) || rawMonths < 0) {
          return fail(`instalments[${position}].months must be a non-negative integer`);
        }
        months = rawMonths;
      }
      let tolerancePercent: Decimal | undefined;
      if (item['tolerancePercent'] !== undefined) {
        const parsedTolerance = decimalField(
          item['tolerancePercent'],
          `instalments[${position}].tolerancePercent`,
          fail,
        );
        if (!parsedTolerance) return null;
        if (parsedTolerance.isNegative() || parsedTolerance.greaterThan(HUNDRED)) {
          return fail(`instalments[${position}].tolerancePercent must be between 0 and 100`);
        }
        tolerancePercent = parsedTolerance;
      }
      instalments.push({
        dueDate,
        cumulativePercent: percent,
        ...(months === undefined ? {} : { months }),
        ...(tolerancePercent === undefined ? {} : { tolerancePercent }),
      });
    }
  }

  let fee: FeeInstruction | undefined;
  if (trigger === 'LATE_FEE') {
    const rawFee = raw['fee'];
    if (rawFee === null || typeof rawFee !== 'object' || Array.isArray(rawFee)) {
      return fail('LATE_FEE instructions require a fee object');
    }
    const item = rawFee as Record<string, unknown>;
    const earlyUntil = validDate(item['earlyUntil']);
    if (!earlyUntil) return fail('fee.earlyUntil must be YYYY-MM-DD');
    const earlyAmount = decimalField(item['earlyAmount'], 'fee.earlyAmount', fail);
    const otherAmount = decimalField(item['otherAmount'], 'fee.otherAmount', fail);
    const lowIncomeThreshold = decimalField(
      item['lowIncomeThreshold'],
      'fee.lowIncomeThreshold',
      fail,
    );
    const lowIncomeCap = decimalField(item['lowIncomeCap'], 'fee.lowIncomeCap', fail);
    if (!earlyAmount || !otherAmount || !lowIncomeThreshold || !lowIncomeCap) return null;
    fee = { earlyAmount, earlyUntil, otherAmount, lowIncomeThreshold, lowIncomeCap };
  }

  return {
    code,
    label: text(raw['label']) ?? code,
    trigger: trigger as Trigger,
    ratePerMonth: rate,
    baseMethodology: baseMethodology as BaseMethodology,
    monthCounting: monthCounting as MonthCounting,
    minimumBase,
    minimumInterest,
    advanceTaxThreshold,
    ...(paidThresholdPercent === undefined ? {} : { paidThresholdPercent }),
    startFrom: startFromRaw as StartFrom,
    ...(exemptionFactCode === undefined ? {} : { exemptionFactCode }),
    instalments,
    ...(fee === undefined ? {} : { fee }),
    legalProvision,
    sourceId,
    effectiveFrom,
    ...(effectiveTo === undefined ? {} : { effectiveTo }),
  };
}

function computeComponent(args: {
  instruction: InterestInstruction;
  input: TaxCaseInput;
  taxBeforeInterest: Decimal;
  due: ISODate | undefined;
  filing: ISODate | undefined;
  report: Reporter;
  roundBase?: (amount: Decimal, context: string) => Decimal;
  lateTaxAfter?: (date: ISODate) => Decimal;
  totalIncome?: Decimal;
}): InterestComponentResult {
  const { instruction, input, taxBeforeInterest, due, filing, report, roundBase, lateTaxAfter } =
    args;
  const missing = (explanation: string): InterestComponentResult => ({
    code: instruction.code,
    label: instruction.label,
    status: 'MISSING_FACTS',
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    explanation,
  });

  if (!due || !filing) {
    return missing('Required snapshot dates are missing, so interest was not computed.');
  }
  if (instruction.trigger === 'LATE_FEE') {
    return computeLateFee(instruction, args.totalIncome, due, filing, report);
  }
  if (instruction.trigger !== 'LATE_FILING') {
    const exempt = advanceTaxExemption(instruction, input, taxBeforeInterest, report);
    if (exempt) return zeroComponent(instruction, exempt);
  }
  if (instruction.trigger === 'LATE_FILING' && dateValue(filing) <= dateValue(due)) {
    return {
      code: instruction.code,
      label: instruction.label,
      status: 'COMPUTED_ZERO',
      amount: '0.00',
      baseAmount: '0.00',
      months: 0,
      ratePerMonth: formatDecimal(instruction.ratePerMonth),
      legalProvision: instruction.legalProvision,
      sourceId: instruction.sourceId,
      explanation: `Filing date ${filing} is not after the due date ${due}; interest is zero.`,
    };
  }
  if (instruction.trigger === 'INSTALMENT_SHORTFALL') {
    return computeInstalments(
      instruction,
      input,
      taxBeforeInterest,
      filing,
      report,
      roundBase,
      lateTaxAfter,
    );
  }

  const periodEnd = input.case.taxPeriod.periodEnd;
  const start = instruction.startFrom === 'DAY_AFTER_PERIOD_END' ? periodEnd : due;
  const cutoff = start;
  if (instruction.paidThresholdPercent) {
    const advance = advancePayments(input, report);
    if (advance.missingCreditIds.length === 0) {
      const assessed = taxBeforeInterest.minus(sourceCredits(input, report));
      const needed = assessed.times(instruction.paidThresholdPercent).dividedBy(HUNDRED);
      if (advance.paidBy(cutoff).greaterThanOrEqualTo(needed)) {
        return zeroComponent(
          instruction,
          `Advance tax paid by ${cutoff} (${formatDecimal(advance.paidBy(cutoff))}) is at least ${formatDecimal(instruction.paidThresholdPercent)}% of assessed tax ${formatDecimal(assessed)}; no interest.`,
        );
      }
    }
  }
  const base = deriveBase(instruction.baseMethodology, input, taxBeforeInterest, cutoff, report);
  if (base.missingCreditIds.length > 0) {
    report(
      'INTEREST_FACT_MISSING',
      `Advance/self-assessment credit ${base.missingCreditIds.join(', ')} has no payment date; interest was not computed`,
      '/credits',
    );
    return missing(
      `Advance/self-assessment credit ${base.missingCreditIds.join(', ')} has no payment date; interest was not computed.`,
    );
  }
  const baseAmount = roundBase ? roundBase(base.amount, instruction.code) : base.amount;
  const months = monthsBetween(start, filing, instruction.monthCounting);
  // s.234B(2): self-assessment tax paid after the year end, before filing, stops interest on the
  // part it covers from the month of payment.
  if (
    instruction.trigger === 'TAX_SHORTFALL' &&
    instruction.baseMethodology === 'TAX_LESS_PREPAID_BY_DUE_DATE'
  ) {
    const split = splitSelfAssessment({
      instruction,
      input,
      baseAmount,
      start,
      filing,
      months,
      report,
      roundBase,
    });
    if (split) return split;
  }
  return amountFor(instruction, baseAmount, months, `Interest from ${start} to ${filing}.`);
}

function splitSelfAssessment(args: {
  instruction: InterestInstruction;
  input: TaxCaseInput;
  baseAmount: Decimal;
  start: ISODate;
  filing: ISODate;
  months: number;
  report: Reporter;
  roundBase?: (amount: Decimal, context: string) => Decimal;
}): InterestComponentResult | undefined {
  const { instruction, input, start, filing, months, report, roundBase } = args;
  const payments: Array<{ date: ISODate; amount: Decimal }> = [];
  for (const credit of input.credits) {
    if (credit.creditType !== SELF_ASSESSMENT_TYPE) continue;
    const date = validDate(credit.paymentDate);
    if (!date) continue;
    if (dateValue(date) > dateValue(start) && dateValue(date) <= dateValue(filing)) {
      payments.push({ date, amount: creditAmount(credit, report) });
    }
  }
  if (payments.length === 0) return undefined;
  payments.sort((a, b) => dateValue(a.date) - dateValue(b.date));

  let remaining = args.baseAmount;
  let monthsUsed = 0;
  let amount = ZERO;
  const parts: string[] = [];
  const charge = (base: Decimal, segmentMonths: number, label: string): void => {
    if (segmentMonths <= 0) return;
    let effective = base.lessThan(ZERO) ? ZERO : base;
    if (roundBase) effective = roundBase(effective, `${instruction.code}.${label}`);
    if (effective.lessThan(instruction.minimumBase)) effective = ZERO;
    const part = effective.times(instruction.ratePerMonth).times(segmentMonths);
    amount = amount.plus(part);
    parts.push(
      `${label}: ${formatDecimal(effective)} x ${segmentMonths} month(s) = ${formatDecimal(part)}`,
    );
  };
  for (const payment of payments) {
    const upTo = Math.min(monthsBetween(start, payment.date, instruction.monthCounting), months);
    charge(remaining, upTo - monthsUsed, `to ${payment.date}`);
    monthsUsed = Math.max(monthsUsed, upTo);
    remaining = remaining.minus(payment.amount);
  }
  charge(remaining, months - monthsUsed, `to ${filing}`);
  if (amount.lessThan(instruction.minimumInterest)) amount = ZERO;
  return {
    code: instruction.code,
    label: instruction.label,
    status: amount.isZero() ? 'COMPUTED_ZERO' : 'COMPUTED',
    amount: formatDecimal(amount),
    baseAmount: formatDecimal(args.baseAmount),
    months,
    ratePerMonth: formatDecimal(instruction.ratePerMonth),
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    explanation: `Interest from ${start} to ${filing}, reduced as self-assessment tax was paid (s.234B(2)): ${parts.join('; ')}.`,
  };
}

function computeInstalments(
  instruction: InterestInstruction,
  input: TaxCaseInput,
  taxBeforeInterest: Decimal,
  filing: ISODate,
  report: Reporter,
  roundBase?: (amount: Decimal, context: string) => Decimal,
  lateTaxAfter?: (date: ISODate) => Decimal,
): InterestComponentResult {
  const advance = advancePayments(input, report, INSTALMENT_TYPES);
  const periodEnd = input.case.taxPeriod.periodEnd;
  if (advance.missingCreditIds.length > 0) {
    report(
      'INTEREST_FACT_MISSING',
      `Advance-tax credit ${advance.missingCreditIds.join(', ')} has no payment date; interest was not computed`,
      '/credits',
    );
    return {
      code: instruction.code,
      label: instruction.label,
      status: 'MISSING_FACTS',
      legalProvision: instruction.legalProvision,
      sourceId: instruction.sourceId,
      explanation: `Advance-tax credit ${advance.missingCreditIds.join(', ')} has no payment date; interest was not computed.`,
    };
  }

  let shortfallTotal = ZERO;
  let amountTotal = ZERO;
  let longestPeriod = 0;
  const parts: string[] = [];
  // s.211(1)(b): presumptive (44AD / 44ADA) business pays the whole advance tax by the last date.
  const presumptive = isPresumptiveBusiness(input);
  const lastInstalment = instruction.instalments[instruction.instalments.length - 1];
  const schedule =
    presumptive && lastInstalment
      ? [{ ...lastInstalment, cumulativePercent: HUNDRED, tolerancePercent: undefined }]
      : instruction.instalments;
  if (presumptive) {
    parts.push('presumptive business income: single instalment on the last date (s.211(1)(b))');
  }
  const lastDueDate = lastInstalment?.dueDate ?? periodEnd;
  for (const instalment of schedule) {
    if (dateValue(instalment.dueDate) > dateValue(filing)) continue;
    const fullBase =
      instruction.baseMethodology === 'GROSS_TAX'
        ? taxBeforeInterest
        : taxBeforeInterest.minus(sourceCredits(input, report));
    // Provisos to s.234C: a shortfall caused by capital gains or dividends that arose after this
    // instalment date is not charged when the whole tax on that income is paid in the remaining
    // instalments, or by the end of the year when none is due.
    const lateTax = lateTaxAfter ? lateTaxAfter(instalment.dueDate) : ZERO;
    // Paid in the remaining instalments, or by year end when none remains.
    const windowEnd =
      dateValue(instalment.dueDate) < dateValue(lastDueDate) ? lastDueDate : periodEnd;
    const paidAfterDate = advance.paidBy(windowEnd).minus(advance.paidBy(instalment.dueDate));
    const excluded =
      lateTax.greaterThan(ZERO) && paidAfterDate.greaterThanOrEqualTo(lateTax) ? lateTax : ZERO;
    const taxBase = fullBase.minus(excluded);
    const required = taxBase.times(instalment.cumulativePercent).dividedBy(HUNDRED);
    const paid = advance.paidBy(instalment.dueDate);
    const tolerated =
      instalment.tolerancePercent !== undefined &&
      paid.greaterThanOrEqualTo(taxBase.times(instalment.tolerancePercent).dividedBy(HUNDRED));
    const rawShortfall =
      tolerated || required.minus(paid).lessThan(ZERO) ? ZERO : required.minus(paid);
    const shortfall = roundBase
      ? roundBase(rawShortfall, `${instruction.code}.${instalment.dueDate}`)
      : rawShortfall;
    const months =
      instalment.months ?? monthsBetween(instalment.dueDate, filing, instruction.monthCounting);
    const amount = shortfall.times(instruction.ratePerMonth).times(months);
    shortfallTotal = shortfallTotal.plus(shortfall);
    amountTotal = amountTotal.plus(amount);
    longestPeriod = Math.max(longestPeriod, months);
    parts.push(
      `${instalment.dueDate}: required ${formatDecimal(required)}, paid ${formatDecimal(paid)}, shortfall ${formatDecimal(shortfall)}${tolerated ? ' (within the released tolerance)' : ''}${excluded.greaterThan(ZERO) ? ` (tax of ${formatDecimal(excluded)} on income arising after this date excluded, s.234C proviso, as it was paid later)` : ''}, ${months} month(s), interest ${formatDecimal(amount)}`,
    );
  }

  if (shortfallTotal.lessThan(instruction.minimumBase)) {
    shortfallTotal = ZERO;
    amountTotal = ZERO;
  }
  if (amountTotal.lessThan(instruction.minimumInterest)) amountTotal = ZERO;

  return {
    code: instruction.code,
    label: instruction.label,
    status: amountTotal.isZero() ? 'COMPUTED_ZERO' : 'COMPUTED',
    amount: formatDecimal(amountTotal),
    baseAmount: formatDecimal(shortfallTotal),
    months: longestPeriod,
    ratePerMonth: formatDecimal(instruction.ratePerMonth),
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    explanation:
      parts.length === 0
        ? `No instalment fell due on or before filing date ${filing}; interest is zero.`
        : `Instalment shortfalls: ${parts.join('; ')}.`,
  };
}

/**
 * Section 234F: a person who has to file under s.139 and does not file within the time in
 * s.139(1) pays Rs 5,000 when the return comes on or before 31 December of the assessment year
 * and Rs 10,000 otherwise, but no more than Rs 1,000 when total income is Rs 5 lakh or less.
 * Read from the department's published text on 2026-11-30; the amounts and dates are released
 * parameters, not constants here (A-020, owner-unverified).
 */
function computeLateFee(
  instruction: InterestInstruction,
  totalIncome: Decimal | undefined,
  due: ISODate,
  filing: ISODate,
  report: Reporter,
): InterestComponentResult {
  const fee = instruction.fee;
  const base = {
    code: instruction.code,
    label: instruction.label,
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    baseAmount: '0.00',
    months: 0,
    ratePerMonth: '0.00',
  };
  if (!fee) {
    return { ...base, status: 'MISSING_FACTS', explanation: 'The fee instruction is incomplete.' };
  }
  if (dateValue(filing) <= dateValue(due)) {
    return {
      ...base,
      status: 'COMPUTED_ZERO',
      amount: '0.00',
      explanation: `Filing date ${filing} is not after the due date ${due}; no s.234F fee.`,
    };
  }
  if (totalIncome === undefined) {
    report(
      'INTEREST_FACT_MISSING',
      'total income is needed to apply the s.234F low-income cap',
      '/totalIncome',
    );
    return {
      ...base,
      status: 'MISSING_FACTS',
      explanation: 'Total income is missing, so the s.234F fee was not computed.',
    };
  }
  let amount = dateValue(filing) <= dateValue(fee.earlyUntil) ? fee.earlyAmount : fee.otherAmount;
  const capped =
    totalIncome.lessThanOrEqualTo(fee.lowIncomeThreshold) && amount.greaterThan(fee.lowIncomeCap);
  if (capped) amount = fee.lowIncomeCap;
  return {
    ...base,
    status: 'COMPUTED',
    amount: formatDecimal(amount),
    explanation: `Return filed on ${filing}, after the due date ${due}: fee ${formatDecimal(amount)}${capped ? ` (capped because total income ${formatDecimal(totalIncome)} does not exceed ${formatDecimal(fee.lowIncomeThreshold)})` : ''}.`,
  };
}

function amountFor(
  instruction: InterestInstruction,
  rawBase: Decimal,
  months: number,
  explanation: string,
): InterestComponentResult {
  let base = rawBase.lessThan(ZERO) ? ZERO : rawBase;
  if (base.lessThan(instruction.minimumBase)) base = ZERO;
  let amount = base.times(instruction.ratePerMonth).times(months);
  if (amount.lessThan(instruction.minimumInterest)) amount = ZERO;
  const status: InterestComponentStatus = amount.isZero() ? 'COMPUTED_ZERO' : 'COMPUTED';
  return {
    code: instruction.code,
    label: instruction.label,
    status,
    amount: formatDecimal(amount),
    baseAmount: formatDecimal(base),
    months,
    ratePerMonth: formatDecimal(instruction.ratePerMonth),
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    explanation: amount.isZero()
      ? `${explanation} The base is ${formatDecimal(base)} after released thresholds; interest is zero.`
      : `${explanation} ${formatDecimal(base)} x ${formatDecimal(instruction.ratePerMonth)} per month x ${months} month(s).`,
  };
}

function deriveBase(
  methodology: BaseMethodology,
  input: TaxCaseInput,
  tax: Decimal,
  cutoff: ISODate,
  report: Reporter,
): { amount: Decimal; missingCreditIds: string[] } {
  if (methodology === 'GROSS_TAX') return { amount: tax, missingCreditIds: [] };
  if (methodology === 'TAX_LESS_SOURCE_CREDITS') {
    const base = tax.minus(sourceCredits(input, report));
    return { amount: base.lessThan(ZERO) ? ZERO : base, missingCreditIds: [] };
  }
  let prepaid = ZERO;
  const missingCreditIds: string[] = [];
  for (const credit of input.credits) {
    const amount = creditAmount(credit, report);
    if (SOURCE_CREDIT_TYPES.has(credit.creditType)) {
      prepaid = prepaid.plus(amount);
    } else if (ADVANCE_TYPES.has(credit.creditType)) {
      const date = validDate(credit.paymentDate);
      if (!date) {
        missingCreditIds.push(credit.id);
        continue;
      }
      if (dateValue(date) <= dateValue(cutoff)) prepaid = prepaid.plus(amount);
    }
  }
  const base = tax.minus(prepaid);
  return { amount: base.lessThan(ZERO) ? ZERO : base, missingCreditIds };
}

function advancePayments(
  input: TaxCaseInput,
  report: Reporter,
  types: ReadonlySet<string> = ADVANCE_TYPES,
): { paidBy: (date: ISODate) => Decimal; missingCreditIds: string[] } {
  const payments: Array<{ date: ISODate; amount: Decimal }> = [];
  const missingCreditIds: string[] = [];
  for (const credit of input.credits) {
    if (!types.has(credit.creditType)) continue;
    const amount = creditAmount(credit, report);
    const date = validDate(credit.paymentDate);
    if (!date) {
      missingCreditIds.push(credit.id);
      continue;
    }
    payments.push({ date, amount });
  }
  return {
    missingCreditIds,
    paidBy: (date) =>
      payments.reduce(
        (total, payment) =>
          dateValue(payment.date) <= dateValue(date) ? total.plus(payment.amount) : total,
        ZERO,
      ),
  };
}

function sourceCredits(input: TaxCaseInput, report: Reporter): Decimal {
  return input.credits
    .filter((credit) => SOURCE_CREDIT_TYPES.has(credit.creditType))
    .reduce((total, credit) => total.plus(creditAmount(credit, report)), ZERO);
}

function zeroComponent(
  instruction: InterestInstruction,
  explanation: string,
): InterestComponentResult {
  return {
    code: instruction.code,
    label: instruction.label,
    status: 'COMPUTED_ZERO',
    amount: '0.00',
    baseAmount: '0.00',
    months: 0,
    ratePerMonth: formatDecimal(instruction.ratePerMonth),
    legalProvision: instruction.legalProvision,
    sourceId: instruction.sourceId,
    explanation,
  };
}

/** Returns a reason when no advance tax was payable (so no 234B/234C), otherwise undefined. */
function advanceTaxExemption(
  instruction: InterestInstruction,
  input: TaxCaseInput,
  tax: Decimal,
  report: Reporter,
): string | undefined {
  if (instruction.exemptionFactCode) {
    const facts = input.facts.filter((fact) => fact.factCode === instruction.exemptionFactCode);
    const fact = facts.find((candidate) => candidate.status === 'CONFIRMED');
    if (fact && String(fact.value) === 'true') {
      return `${instruction.exemptionFactCode} is confirmed, so no advance tax was payable; interest is zero.`;
    }
  }
  // s.207(2): a resident senior citizen with no business or professional income pays no advance tax.
  if (
    resolveAgeCategory(input) !== 'GENERAL' &&
    !input.incomeItems.some((item) => item.headCode === 'BUSINESS_PROFESSION') &&
    !isNonResident(input)
  ) {
    return 'Resident senior citizen with no business income pays no advance tax (s.207(2)); interest is zero.';
  }
  if (instruction.advanceTaxThreshold.greaterThan(ZERO)) {
    const net = tax.minus(sourceCredits(input, report));
    if (net.lessThan(instruction.advanceTaxThreshold)) {
      return `Tax after TDS/TCS (${formatDecimal(net.lessThan(ZERO) ? ZERO : net)}) is below the advance-tax threshold ${formatDecimal(instruction.advanceTaxThreshold)}; no advance tax was payable, so interest is zero.`;
    }
  }
  return undefined;
}

function isPresumptiveBusiness(input: TaxCaseInput): boolean {
  const business = input.incomeItems.filter((item) => item.headCode === 'BUSINESS_PROFESSION');
  return (
    business.length > 0 &&
    business.every((item) => PRESUMPTIVE_SCHEMES.has(String(item.details['scheme'] ?? '')))
  );
}

function creditAmount(credit: TaxCredit, report: Reporter): Decimal {
  try {
    return parseMoney(credit.amountClaimed, `credits[${credit.id}].amountClaimed`);
  } catch (error) {
    report('INVALID_INPUT_AMOUNT', (error as Error).message, `credits[${credit.id}].amountClaimed`);
    return ZERO;
  }
}

/**
 * Part-month-as-full counts a started month as a full month; whole-months counts
 * only completed month anniversaries. Both are deterministic ISO-date arithmetic.
 */
export function monthsBetween(
  startISO: ISODate,
  endISO: ISODate,
  convention: MonthCounting,
): number {
  const start = parseIsoDate(startISO, 'interest start');
  const end = parseIsoDate(endISO, 'interest end');
  if (end.getTime() <= start.getTime()) return 0;
  let months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());
  if (end.getUTCDate() < start.getUTCDate()) months -= 1;
  if (months < 0) months = 0;
  if (convention === 'PART_MONTH_AS_FULL' && end.getUTCDate() !== start.getUTCDate()) {
    months += 1;
  }
  return months;
}

function readDateFact(input: TaxCaseInput, factCode: string): ISODate | undefined {
  const facts = input.facts.filter((fact) => fact.factCode === factCode);
  const fact = facts.find((candidate) => candidate.status === 'CONFIRMED') ?? facts[0];
  if (!fact) return undefined;
  return validDate(fact.value);
}

function validDate(value: unknown): ISODate | undefined {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return undefined;
  try {
    parseIsoDate(value);
    return value;
  } catch {
    return undefined;
  }
}

function dateValue(value: string): number {
  return parseIsoDate(value).getTime();
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function decimalField(
  value: unknown,
  field: string,
  fail: (message: string) => null,
): Decimal | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return fail(`${field} must be a decimal value`);
  }
  try {
    return parseMoney(String(value), field);
  } catch (error) {
    return fail((error as Error).message);
  }
}

import type { TaxCaseInput } from '@taxsuite/domain';
import { createAy202627Bundle } from '../ay2026-27-release';
import { IssueCollector } from '../computation/blockers';
import { computeInterest } from '../computation/interest';
import { RuleParameterReader } from '../computation/parameters';
import { readRoundingPolicies, roundAtStage } from '../computation/rounding';
import { formatDecimal, parseMoney } from '../money';
import { CalculationTraceBuilder } from '../trace';

/**
 * Interest under ss.234A, 234B and 234C and the s.234F fee for a firm or LLP. The rules and rates are
 * the ones the individual computation uses (the AY 2026-27 release's interest instructions, with the
 * Rule 119A rounding of each base), so a firm and an individual are charged by one definition. What
 * differs is only the input: a firm has no age category, no s.207(2) exemption and no presumptive
 * instalment rule here, because the firm computation is on regular books (A-123).
 *
 * Interest needs the date of each advance-tax and self-assessment payment. A payment without a date
 * means the interest cannot be worked out, and the result says so instead of showing a figure.
 */
export interface FirmPayment {
  type: 'TDS' | 'TCS' | 'ADVANCE_TAX' | 'SELF_ASSESSMENT_TAX';
  amount: string;
  /** ISO date of payment; required for advance tax and self-assessment tax. */
  date?: string;
}

export interface FirmInterestInput {
  /** Financial-year code, for example FY2025-26. */
  periodCode: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  filingDate: string;
  /** Tax with surcharge and cess, before interest. */
  taxBeforeInterest: string;
  totalIncome: string;
  payments: readonly FirmPayment[];
}

export interface FirmInterestResult {
  status: 'COMPUTED' | 'NOT_COMPUTED';
  s234A: string;
  s234B: string;
  s234C: string;
  fee234F: string;
  /** Sum of the four; empty when the status is NOT_COMPUTED. */
  total: string;
  /** Why interest could not be computed, or the engine's qualifications. */
  notes: string[];
}

const ZERO = '0.00';

export function computeFirmInterest(args: FirmInterestInput): FirmInterestResult {
  const issues = new IssueCollector();
  const trace = new CalculationTraceBuilder();
  const reader = new RuleParameterReader(createAy202627Bundle(), args.periodEnd, issues);

  const credits = args.payments.map((payment, index) => ({
    id: `00000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, '0')}`,
    creditType: payment.type,
    amountClaimed: payment.amount,
    ...(payment.date ? { paymentDate: payment.date } : {}),
    details: {},
  }));
  const fact = (suffix: string, factCode: string, value: string) => ({
    id: `00000000-0000-4000-8000-0000000000${suffix}`,
    caseId: '00000000-0000-4000-8000-0000000000ca',
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: {},
    version: 1,
  });
  const input = {
    case: {
      id: '00000000-0000-4000-8000-0000000000ca',
      firmId: '00000000-0000-4000-8000-0000000000f1',
      clientId: '00000000-0000-4000-8000-0000000000c1',
      taxPeriod: {
        id: '00000000-0000-4000-8000-0000000000b1',
        framework: 'ACT_1961',
        periodKind: 'FINANCIAL_YEAR',
        periodCode: args.periodCode,
        periodStart: args.periodStart,
        periodEnd: args.periodEnd,
      },
      purpose: 'ORIGINAL',
      status: 'READY_FOR_REVIEW',
      version: 1,
    },
    facts: [
      fact('d1', 'ITR_DUE_DATE', args.dueDate),
      fact('d2', 'ITR_FILING_DATE', args.filingDate),
    ],
    incomeItems: [],
    capitalTransactions: [],
    deductions: [],
    credits,
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
  } as unknown as TaxCaseInput;

  const policies = readRoundingPolicies({
    reader,
    framework: 'ACT_1961',
    periodCode: args.periodCode,
    asOf: args.periodEnd,
    preview: false,
    issues,
  });
  const result = computeInterest({
    input,
    taxBeforeInterest: parseMoney(args.taxBeforeInterest),
    totalIncome: parseMoney(args.totalIncome),
    reader,
    trace,
    issues,
    preview: false,
    roundBase: (amount, context) =>
      roundAtStage({ policies, stage: 'INTEREST_BASE', amount, trace, context }),
  });

  const notes = issues.list().map((issue) => `${issue.code}: ${issue.message}`);
  if (result.status !== 'COMPUTED' || result.total === undefined) {
    return {
      status: 'NOT_COMPUTED',
      s234A: ZERO,
      s234B: ZERO,
      s234C: ZERO,
      fee234F: ZERO,
      total: '',
      notes,
    };
  }
  const amount = (code: string): string =>
    result.components.find((component) => component.code === code)?.amount ?? ZERO;
  return {
    status: 'COMPUTED',
    s234A: amount('S234A'),
    s234B: amount('S234B'),
    s234C: amount('S234C'),
    fee234F: amount('S234F'),
    total: formatDecimal(result.total),
    notes,
  };
}

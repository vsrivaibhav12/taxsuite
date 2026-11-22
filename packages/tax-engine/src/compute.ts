import type { DecimalString, TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { parseIsoDate, validateTaxPeriod, RuleRoutingError } from './routing';
import type { TaxEngineRequest } from './interfaces';
import { CalculationTraceBuilder } from './trace';
import { formatDecimal, parseMoney, type Decimal } from './money';
import { assertEngineCompatibility } from './compatibility';
import { ComputationBlockedError, IssueCollector } from './computation/blockers';
import { RuleParameterReader } from './computation/parameters';
import { computeSalaryIncome } from './computation/salary';
import { computeOtherSourcesIncome } from './computation/other-sources';
import { computeDeductions } from './computation/deductions';
import { computeSlabTax, readSlabs } from './computation/slabs';
import { computeRebate } from './computation/rebate';
import { computeSurcharge } from './computation/surcharge';
import { computeCess } from './computation/cess';
import { applyTaxCredits } from './computation/credits';
import { computeInterest } from './computation/interest';
import { readRoundingPolicies, roundAtStage } from './computation/rounding';

const ZERO = parseMoney('0');
const SUPPORTED_HEADS = new Set(['SALARY', 'OTHER_SOURCES', 'EXEMPT', 'AGRICULTURAL']);
const UNCONFIRMED_CASE_STATUSES = new Set(['DRAFT', 'COLLECTING', 'PROCESSING', 'CLARIFICATION']);
const COMPUTED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const SNAPSHOT_SHA256 = /^[0-9a-f]{64}$/;

interface RegimeResult {
  regime: string;
  salaryIncome: Decimal;
  grossTotalIncome: Decimal;
  deductionsAllowed: Decimal;
  totalIncome: Decimal;
  slabTax: Decimal;
  rebate: Decimal;
  surcharge: Decimal;
  cess: Decimal;
  liability: Decimal;
}

/**
 * Pure deterministic orchestrator. It reads no clock, database or network:
 * the release, the confirmed snapshot and the caller-supplied computedAt are
 * its only inputs. Any gap in the rule data produces a blocker and no output.
 */
export function computeTaxCase(request: TaxEngineRequest): TaxComputationOutput {
  const { input, rules, engineVersion, computedAt } = request;
  const mode = request.mode;
  const snapshot = (request as Partial<TaxEngineRequest>).snapshot;
  const snapshotId = snapshot?.id ?? '';
  const snapshotSha256 = snapshot?.sha256 ?? '';
  const issues = new IssueCollector();
  const trace = new CalculationTraceBuilder();

  validateRequest(request, issues);
  // Rules are effective for the case period, not for the wall-clock moment of
  // computation: an AY 2026-27 return may be computed months after year end.
  const asOf = input.case.taxPeriod.periodEnd;
  const reader = new RuleParameterReader(rules, asOf, issues);
  const roundingPolicies = readRoundingPolicies({
    reader,
    framework: input.case.taxPeriod.framework,
    periodCode: input.case.taxPeriod.periodCode,
    asOf,
    preview: mode === 'PREVIEW',
    issues,
  });

  trace.add({
    lineCode: 'COMPUTATION.MODE',
    label: mode === 'PREVIEW' ? 'Preview computation (NOT A TAX RESULT)' : 'Final computation',
    method: 'computation mode and frozen snapshot provenance',
    explanation:
      mode === 'PREVIEW'
        ? `Preview mode used provisional inputs; snapshot ${snapshotId || 'missing'} (sha256 ${snapshotSha256 || 'missing'}). NOT A TAX RESULT.`
        : `Final computation from confirmed snapshot ${snapshotId || 'missing'} (sha256 ${snapshotSha256 || 'missing'}).`,
  });

  reportSnapshotGaps(input, issues, mode);

  const otherSources = computeOtherSourcesIncome({ input, trace, issues });
  const regimes = reader.stringList('REGIME.COMPARISON_CODES');
  if (regimes.length === 0 && !issues.hasBlockers()) {
    issues.blocker(
      'MISSING_REGIME_CODES',
      'REGIME.COMPARISON_CODES must list at least one regime',
      '/parameters/REGIME.COMPARISON_CODES',
    );
  }
  if (new Set(regimes).size !== regimes.length) {
    issues.blocker('DUPLICATE_REGIME_CODE', 'REGIME.COMPARISON_CODES contains duplicates');
  }
  const selected = input.case.selectedRegimeCode;
  if (selected && regimes.length > 0 && !regimes.includes(selected)) {
    issues.blocker(
      'UNKNOWN_REGIME',
      `case selects regime ${selected}, which the release does not define`,
      '/case/selectedRegimeCode',
    );
  }

  const results: RegimeResult[] = [];
  for (const regime of regimes) {
    const salary = computeSalaryIncome({ input, regime, reader, trace, issues });
    const grossTotalIncome = salary.income.plus(otherSources.taxable);
    trace.add({
      lineCode: `GTI.${regime}`,
      label: `${regime} gross total income`,
      amount: formatDecimal(grossTotalIncome),
      method: 'salary income + other-source income',
      sourceFactIds: [...salary.sourceItemIds, ...otherSources.sourceItemIds],
      explanation: `Gross total income before Chapter VI-A deductions under the ${regime} regime.`,
    });

    const deductions = computeDeductions({
      input,
      regime,
      bankInterest: otherSources.bankInterest,
      reader,
      trace,
      issues,
    });
    let deductionsAllowed = deductions.totalAllowed;
    if (deductionsAllowed.greaterThan(grossTotalIncome)) {
      issues.warning(
        'DEDUCTIONS_EXCEED_GTI',
        `deductions of ${formatDecimal(deductionsAllowed)} exceed gross total income and were capped`,
        `/regime/${regime}`,
      );
      deductionsAllowed = grossTotalIncome;
    }
    const totalIncome = roundAtStage({
      policies: roundingPolicies,
      stage: 'TOTAL_INCOME',
      amount: grossTotalIncome.minus(deductionsAllowed),
      trace,
      context: regime,
    });
    trace.add({
      lineCode: `TOTAL_INCOME.${regime}`,
      label: `${regime} total income`,
      amount: formatDecimal(totalIncome),
      method: 'gross total income - allowed Chapter VI-A deductions',
      explanation: `Total income on which the ${regime} regime rates are applied.`,
    });

    const bands = readSlabs(reader, regime, issues);
    const slabTax = computeSlabTax({ totalIncome, regime, bands, reader, trace });
    const rebate = computeRebate({
      taxBeforeRebate: slabTax,
      totalIncome,
      regime,
      reader,
      trace,
      issues,
    });
    const taxAfterRebate = slabTax.minus(rebate);
    const surcharge = computeSurcharge({
      taxAfterRebate,
      totalIncome,
      regime,
      slabs: bands,
      reader,
      trace,
      issues,
    });
    const cess = computeCess({
      taxPlusSurcharge: taxAfterRebate.plus(surcharge),
      reader,
      trace,
      issues,
    });
    const liability = roundAtStage({
      policies: roundingPolicies,
      stage: 'TAX_PAYABLE',
      amount: taxAfterRebate.plus(surcharge).plus(cess),
      trace,
      context: regime,
    });

    results.push({
      regime,
      salaryIncome: salary.income,
      grossTotalIncome,
      deductionsAllowed,
      totalIncome,
      slabTax,
      rebate,
      surcharge,
      cess,
      liability,
    });
  }

  const chosen = selectRegime(results, selected, reader, issues);
  if (chosen && selected && selected !== chosen.regime) {
    issues.warning(
      'REGIME_SELECTION_DIFFERS',
      `case selects ${selected}, but ${chosen.regime} produces the lower liability`,
    );
  }

  const interest = computeInterest({
    input,
    taxBeforeInterest: chosen?.liability ?? ZERO,
    reader,
    trace,
    issues,
    preview: mode === 'PREVIEW',
    roundBase: (amount, context) =>
      roundAtStage({
        policies: roundingPolicies,
        stage: 'INTEREST_BASE',
        amount,
        trace,
        context,
      }),
  });
  const interestTotal = interest.total ?? ZERO;
  const grossTaxLiability = (chosen?.liability ?? ZERO).plus(interestTotal);
  const credits = applyTaxCredits({
    input,
    liabilityBeforeCredits: grossTaxLiability,
    reader,
    trace,
    issues,
  });
  const net = roundAtStage({
    policies: roundingPolicies,
    stage: 'REFUND_OR_PAYABLE',
    amount: grossTaxLiability.minus(credits.allowed),
    trace,
  });

  trace.add({
    lineCode: 'REGIME.COMPARISON',
    label: 'Regime comparison',
    amount: chosen ? formatDecimal(chosen.liability) : undefined,
    method: 'lower total liability wins; released tie-break applies on equality',
    explanation:
      results.length === 0
        ? 'No regime could be evaluated.'
        : results
            .map((result) => `${result.regime}: ${formatDecimal(result.liability)}`)
            .join('; '),
  });
  trace.add({
    lineCode: 'TAX.GROSS_LIABILITY',
    label: 'Gross tax liability',
    amount: formatDecimal(grossTaxLiability),
    method: 'tax after rebate + surcharge + cess + interest',
    explanation: `Liability before tax credits; interest ${interest.total === undefined ? 'not computed' : formatDecimal(interest.total)}.`,
  });
  trace.add({
    lineCode: 'PAYABLE.OR_REFUND',
    label: net.isNegative() ? 'Refund due' : 'Tax payable',
    amount: formatDecimal(net.abs()),
    method: 'gross tax liability - tax credits applied',
    explanation: net.isNegative()
      ? `Credits exceed the liability by ${formatDecimal(net.abs())}; the return claims a refund.`
      : `Amount payable after applying ${formatDecimal(credits.allowed)} of credits.`,
  });
  if (net.isNegative()) {
    issues.info('REFUND_DUE', `Computation results in a refund of ${formatDecimal(net.abs())}`);
  }

  if (issues.hasBlockers() || !chosen) {
    throw new ComputationBlockedError(issues.list());
  }

  const incomeByHead: Record<string, DecimalString> = {};
  if (chosen.salaryIncome.gt(0) || input.incomeItems.some((item) => item.headCode === 'SALARY')) {
    incomeByHead['SALARY'] = formatDecimal(chosen.salaryIncome);
  }
  if (otherSources.sourceItemIds.length > 0) {
    incomeByHead['OTHER_SOURCES'] = formatDecimal(otherSources.taxable);
  }

  const interestSummary = {
    status: interest.status,
    ...(interest.total === undefined ? {} : { total: formatDecimal(interest.total) }),
    components: interest.components,
  };

  return {
    caseId: input.case.id,
    ruleRelease: rules.release,
    engineVersion,
    computationMode: mode === 'PREVIEW' ? 'PREVIEW' : 'FINAL',
    snapshotId,
    snapshotSha256,
    ...(mode === 'PREVIEW' ? { disclaimer: 'NOT A TAX RESULT' as const } : {}),
    selectedRegimeCode: chosen.regime,
    incomeByHead,
    grossTotalIncome: formatDecimal(chosen.grossTotalIncome),
    deductionsAllowed: formatDecimal(chosen.deductionsAllowed),
    totalIncome: formatDecimal(chosen.totalIncome),
    normalRateTax: formatDecimal(chosen.slabTax),
    specialRateTax: formatDecimal(ZERO),
    rebate: formatDecimal(chosen.rebate),
    surcharge: formatDecimal(chosen.surcharge),
    cess: formatDecimal(chosen.cess),
    interest: interestSummary,
    grossTaxLiability: formatDecimal(grossTaxLiability),
    taxCreditsAllowed: formatDecimal(credits.allowed),
    netPayableOrRefund: formatDecimal(net),
    trace: [...trace.build()],
    warnings: issues
      .list()
      .filter((issue) => issue.severity !== 'BLOCKER')
      .map((issue) => ({
        code: issue.code,
        message: issue.message,
        severity: issue.severity as 'INFO' | 'WARNING',
      })),
    computedAt,
  };
}

function validateRequest(request: TaxEngineRequest, issues: IssueCollector): void {
  const { input, rules, engineVersion, computedAt } = request;
  if (!input?.case?.taxPeriod) {
    throw new TypeError('request.input.case.taxPeriod is required');
  }
  validateTaxPeriod(input.case.taxPeriod);
  if (rules.release.framework !== input.case.taxPeriod.framework) {
    throw new RuleRoutingError(
      'FRAMEWORK_PERIOD_MISMATCH',
      `release ${rules.release.framework} cannot compute case ${input.case.taxPeriod.framework}/${input.case.taxPeriod.periodCode}`,
    );
  }
  assertEngineCompatibility(engineVersion, rules.release.engineCompatibility);

  if (rules.release.status !== 'APPROVED' && rules.release.status !== 'RELEASED') {
    issues.blocker(
      'RELEASE_NOT_APPROVED',
      `release ${rules.release.releaseCode} is not approved or released`,
    );
  }
  if (typeof computedAt !== 'string' || !COMPUTED_AT.test(computedAt)) {
    issues.blocker('INVALID_COMPUTED_AT', 'computedAt must be an ISO date-time with a zone');
  } else {
    parseIsoDate(computedAt.slice(0, 10), 'computedAt');
  }

  validateModeAndSnapshot(request, issues);
}

/**
 * R12: a final result is only produced from a confirmed case and a confirmed
 * immutable snapshot. Preview keeps the run possible but labels it.
 */
function validateModeAndSnapshot(request: TaxEngineRequest, issues: IssueCollector): void {
  const { mode, snapshot } = request as Partial<TaxEngineRequest>;

  if (mode !== 'FINAL' && mode !== 'PREVIEW') {
    issues.blocker('INVALID_COMPUTATION_MODE', 'mode must be FINAL or PREVIEW', '/mode');
  }
  if (!snapshot) {
    issues.blocker(
      'SNAPSHOT_REQUIRED',
      'a frozen immutable input snapshot reference is required',
      '/snapshot',
    );
    return;
  }
  if (typeof snapshot.id !== 'string' || snapshot.id.trim().length === 0) {
    issues.blocker(
      'INVALID_SNAPSHOT_ID',
      'snapshot.id must identify the frozen snapshot',
      '/snapshot/id',
    );
  }
  if (typeof snapshot.sha256 !== 'string' || !SNAPSHOT_SHA256.test(snapshot.sha256)) {
    issues.blocker(
      'INVALID_SNAPSHOT_HASH',
      'snapshot.sha256 must be a lowercase SHA-256 hex digest',
      '/snapshot/sha256',
    );
  }
  if (mode === 'FINAL' && snapshot.confirmed !== true) {
    issues.blocker(
      'SNAPSHOT_NOT_CONFIRMED',
      'final computation requires a snapshot frozen from confirmed inputs',
      '/snapshot/confirmed',
    );
  }
}

function reportSnapshotGaps(
  input: TaxCaseInput,
  issues: IssueCollector,
  mode: TaxEngineRequest['mode'],
): void {
  const preview = mode === 'PREVIEW';
  /**
   * A gap that invalidates a final result. Preview keeps computing with
   * provisional data but records the same gap as a warning, and the output
   * itself is labelled `NOT A TAX RESULT`.
   */
  const unresolved = (code: string, message: string, path?: string): void => {
    if (preview) {
      issues.warning(`PREVIEW_${code}`, `${message}; preview only and NOT A TAX RESULT`, path);
    } else {
      issues.blocker(code, message, path);
    }
  };

  if (preview) {
    issues.info('PREVIEW_MODE', 'Computation ran in PREVIEW mode; output is NOT A TAX RESULT');
  }
  if (UNCONFIRMED_CASE_STATUSES.has(input.case.status)) {
    unresolved(
      'CASE_NOT_CONFIRMED',
      `case status is ${input.case.status}; final computation requires a confirmed case`,
      '/case/status',
    );
  }
  for (const fact of input.facts) {
    if (fact.status === 'CONFIRMED') continue;
    if (fact.status === 'PROPOSED') {
      unresolved(
        'FACT_NOT_CONFIRMED',
        `fact ${fact.factCode} is PROPOSED and has not been confirmed`,
        `facts[${fact.id}]`,
      );
    } else if (fact.status === 'DISPUTED') {
      unresolved(
        'FACT_DISPUTED',
        `fact ${fact.factCode} is DISPUTED and the dispute is unresolved`,
        `facts[${fact.id}]`,
      );
    } else {
      unresolved(
        'FACT_REJECTED_OR_SUPERSEDED',
        `fact ${fact.factCode} is ${fact.status} and cannot support a final result`,
        `facts[${fact.id}]`,
      );
    }
  }
  for (const claim of input.deductions) {
    if (claim.evidenceStatus === 'SUPPORTED' || claim.evidenceStatus === 'NOT_REQUIRED') continue;
    unresolved(
      'DEDUCTION_EVIDENCE_UNRESOLVED',
      `deduction ${claim.provisionCode} evidence is ${claim.evidenceStatus}`,
      `deductions[${claim.id}]`,
    );
  }

  const heads = new Set(input.incomeItems.map((item) => item.headCode));
  for (const head of heads) {
    if (!SUPPORTED_HEADS.has(head)) {
      issues.blocker(
        'UNSUPPORTED_INCOME_HEAD',
        `income head ${head} has no approved rule in this release`,
      );
    }
    if (head === 'EXEMPT' || head === 'AGRICULTURAL') {
      issues.info('EXEMPT_INCOME_IGNORED', `${head} income is excluded from taxable income`);
    }
  }
  if (input.capitalTransactions.length > 0) {
    issues.blocker(
      'CAPITAL_GAINS_UNSUPPORTED',
      'capital transactions require a capital-gains rule that this release does not contain',
    );
  }
  if (input.losses.length > 0) {
    issues.blocker('LOSSES_UNSUPPORTED', 'loss set-off requires an approved loss rule');
  }
  if (input.elections.length > 0) {
    issues.warning(
      'ELECTIONS_NOT_APPLIED',
      `${input.elections.length} election(s) are present but the engine does not apply elections yet`,
    );
  }
}

function selectRegime(
  results: readonly RegimeResult[],
  selected: string | undefined,
  reader: RuleParameterReader,
  issues: IssueCollector,
): RegimeResult | undefined {
  if (results.length === 0) return undefined;
  const [first, ...rest] = results as [RegimeResult, ...RegimeResult[]];
  let chosen = first;
  for (const result of rest) {
    if (result.liability.lessThan(chosen.liability)) chosen = result;
    else if (result.liability.equals(chosen.liability)) {
      const tieBreak = reader.string('REGIME.TIE_BREAK');
      const tied = [chosen, result].find((candidate) => candidate.regime === tieBreak);
      if (tied) chosen = tied;
      else {
        issues.blocker(
          'REGIME_TIE_UNRESOLVED',
          `regimes ${chosen.regime} and ${result.regime} produce equal liability and REGIME.TIE_BREAK does not resolve it`,
        );
      }
    }
  }
  return chosen;
}

/** Re-exported so callers can compare a selected snapshot without recomputing. */
export function isConfirmedSnapshot(input: TaxCaseInput): boolean {
  return !UNCONFIRMED_CASE_STATUSES.has(input.case.status);
}

/**
 * A stored result is approvable only when it was computed in FINAL mode and
 * carries no preview disclaimer. Approval must also check the persisted run
 * record; preview mode is not promotable by editing this output.
 */
export function isFinalResult(output: TaxComputationOutput): boolean {
  return output.computationMode === 'FINAL' && output.disclaimer === undefined;
}

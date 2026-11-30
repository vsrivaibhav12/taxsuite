import {
  isCapitalGainsLossHead,
  type DecimalString,
  type SelectedRegimeDetail,
  type TaxCaseInput,
  type TaxComputationOutput,
} from '@taxsuite/domain';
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
import { computeSlabTax, readBands, readSlabs } from './computation/slabs';
import { computeRebate } from './computation/rebate';
import { computeMixedSurcharge, computeSurcharge } from './computation/surcharge';
import {
  computeCapitalGains,
  setOffLossAgainstGains,
  type CapitalGainsComputation,
} from './computation/capital-gains';
import { computeCess } from './computation/cess';
import { applyTaxCredits } from './computation/credits';
import { computeInterest } from './computation/interest';
import { computeSection89Relief } from './computation/relief';
import { readRoundingPolicies, roundAtStage } from './computation/rounding';
import { computeHouseProperty, type HousePropertyComputation } from './computation/house-property';
import { reconcileBooksWithStatements } from './books/statements-input';
import { computeBooksIncome, type BooksComputation } from './computation/business-books';
import {
  isBusinessLossHead,
  filedInTime,
  readBusinessLossBalances,
  settleBusinessLosses,
  type BusinessSettlement,
} from './computation/business-losses';
import { computePresumptiveIncome, type PresumptiveComputation } from './computation/presumptive';
import { resolveAgeCategory } from './computation/age-category';

const ZERO = parseMoney('0');

/**
 * Dividend income has its own surcharge cap (15%, Finance Act surcharge proviso). The engine
 * does not split the tax on dividends out of the slab tax, so where that cap would change the
 * answer it refuses to report a surcharge rather than present an overstated one (guardrail
 * item 10; assumption A-257, owner-unverified). PREVIEW records a warning instead.
 */
function guardDividendSurchargeCap(args: {
  dividend: Decimal;
  totalIncome: Decimal;
  regime: string;
  reader: RuleParameterReader;
  issues: IssueCollector;
  preview: boolean;
}): void {
  const { dividend, totalIncome, regime, reader, issues, preview } = args;
  const parameterCode = `SURCHARGE.BANDS.${regime}`;
  if (!dividend.greaterThan(0) || !reader.has('CG.SURCHARGE_CAP') || !reader.has(parameterCode)) {
    return;
  }
  const cap = parseMoney(reader.decimal('CG.SURCHARGE_CAP'));
  let first: Decimal | undefined;
  for (const band of readBands(reader, parameterCode, issues)) {
    if (band.rate.greaterThan(cap) && (first === undefined || band.from.lessThan(first))) {
      first = band.from;
    }
  }
  if (first === undefined || totalIncome.lessThan(first)) return;
  const message =
    `dividend income of ${formatDecimal(dividend)} sits in a ${regime} total income of ${formatDecimal(totalIncome)}, ` +
    `above ${formatDecimal(first)}, where the surcharge on tax on dividends is capped at ${formatDecimal(cap.times(100))}%; ` +
    'that cap is not modelled, so the surcharge would be overstated (A-257)';
  if (preview) {
    issues.warning(
      'PREVIEW_DIVIDEND_SURCHARGE_CAP_UNSUPPORTED',
      `${message}; preview only`,
      '/incomeItems',
    );
  } else {
    issues.blocker('DIVIDEND_SURCHARGE_CAP_UNSUPPORTED', message, '/incomeItems');
  }
}

/**
 * Section 234C provisos: a shortfall caused by capital gains or dividends that arose after an
 * instalment date carries no interest if the whole tax on that income was paid in the remaining
 * instalments (or by 31 March when none is due). The instalment engine charges every shortfall
 * alike. That is exact whenever no advance or self-assessment tax was paid after the late income
 * arose, because the exemption then cannot apply. When such a payment exists the exemption may
 * apply and the interest may be overstated, so a final run is blocked and a preview warns
 * (guardrail item 10; assumption A-258, owner-unverified). The first instalment date is read from
 * the release, not fixed here.
 */
function guardInstalmentProviso(args: {
  interest: ReturnType<typeof computeInterest>;
  input: TaxCaseInput;
  gainsArise: boolean;
  dividend: Decimal;
  reader: RuleParameterReader;
  issues: IssueCollector;
  preview: boolean;
}): void {
  const { interest, input, issues, preview, reader } = args;
  const instalment = interest.components.find(
    (component) => component.code.includes('234C') && component.status === 'COMPUTED',
  );
  if (!instalment || !reader.has('INTEREST.PROVISIONS')) return;
  const instruction = reader
    .objects('INTEREST.PROVISIONS')
    .find((item) => String(item['code'] ?? '').includes('234C'));
  const rawInstalments = instruction?.['instalments'];
  const firstInstalment =
    Array.isArray(rawInstalments) && rawInstalments.length > 0
      ? String((rawInstalments[0] as Record<string, unknown>)['dueDate'] ?? '')
      : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstInstalment)) return;

  // When the late income arose: capital-gain transfers dated after the first instalment; dividends
  // carry no date, so they count from the first instalment.
  const lateDates: string[] = [];
  if (args.gainsArise) {
    for (const transaction of input.capitalTransactions) {
      if (transaction.transferDate && transaction.transferDate > firstInstalment) {
        lateDates.push(transaction.transferDate);
      }
    }
  }
  if (args.dividend.greaterThan(0)) lateDates.push(firstInstalment);
  if (lateDates.length === 0) return;
  const earliestLate = lateDates.reduce((a, b) => (a < b ? a : b));
  const periodEnd = input.case.taxPeriod.periodEnd;
  const paidAfter = input.credits.filter(
    (credit) =>
      (credit.creditType === 'ADVANCE_TAX' || credit.creditType === 'SELF_ASSESSMENT_TAX') &&
      credit.paymentDate !== undefined &&
      credit.paymentDate >= earliestLate &&
      credit.paymentDate <= periodEnd,
  );
  if (paidAfter.length === 0) return;
  const message = `s.234C interest of ${instalment.amount ?? 'an unknown amount'} was charged on every instalment shortfall, but income arose on or after ${earliestLate} and tax was paid after it (${paidAfter.length} payment(s) up to ${periodEnd}); the provisos to s.234C may exempt part of that shortfall and are not modelled, so the interest may be overstated (A-258)`;
  if (preview) {
    issues.warning(
      'PREVIEW_INTEREST_234C_PROVISO_UNSUPPORTED',
      `${message}; preview only`,
      '/credits',
    );
  } else {
    issues.blocker('INTEREST_234C_PROVISO_UNSUPPORTED', message, '/credits');
  }
}

const SUPPORTED_HEADS = new Set([
  'SALARY',
  'OTHER_SOURCES',
  'HOUSE_PROPERTY',
  'BUSINESS_PROFESSION',
  'EXEMPT',
  'AGRICULTURAL',
]);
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
  /** Tax at special rates on capital gains (s.111A, 112, 112A), before surcharge and cess. */
  specialTax: Decimal;
  specialTaxByBucket: Map<string, Decimal>;
  /** Capital gains as they stand in this regime after any house-property loss set-off. */
  capitalGains: CapitalGainsComputation;
  rebate: Decimal;
  surcharge: Decimal;
  cess: Decimal;
  liability: Decimal;
  salary: {
    gross: Decimal;
    exemptions?: Decimal;
    exemptionsByType?: Record<string, Decimal>;
    standardDeduction: Decimal;
    professionalTax: Decimal;
  };
  houseProperty: HousePropertyComputation;
  business: BusinessSettlement;
  deductionsByCode: Record<string, { claimed: Decimal; allowed: Decimal }>;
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
  const ageCategory = resolveAgeCategory(input, { asOf });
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

  const otherSources = computeOtherSourcesIncome({ input, trace, issues, reader });
  const presumptive = computePresumptiveIncome({ input, reader, trace, issues });
  const books = computeBooksIncome({ input, reader, trace, issues });
  reconcileBooksWithStatements({ input, issues });
  const businessBalances = readBusinessLossBalances(input, reader, issues);
  const ordinaryBooks = books.lines.filter((line) => !line.speculative);
  const businessBeforeDepreciation = ordinaryBooks.reduce(
    (sum, line) => sum.plus(line.incomeBeforeDepreciation),
    presumptive.income,
  );
  const businessDepreciation = ordinaryBooks.reduce(
    (sum, line) => sum.plus(line.taxDepreciation),
    ZERO,
  );
  // What the business head offers other heads' losses, before its own loss is settled (never below zero).
  const businessRoom = businessBeforeDepreciation
    .minus(businessDepreciation)
    .plus(books.speculativeIncome);
  const businessPre = businessRoom.isNegative() ? ZERO : businessRoom;
  let businessBlocked = false;
  const timeliness = filedInTime(input);
  let timelinessReported = false;
  const capitalGains = computeCapitalGains({ input, reader, trace, issues });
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
  const results: RegimeResult[] = [];
  for (const regime of regimes) {
    const salary = computeSalaryIncome({ input, regime, reader, trace, issues });
    // A house-property loss can be set off against every other head, capital gains included
    // (s.71(3A)); virtual digital assets are the one exception (s.115BBH).
    const slabGains = capitalGains.buckets
      .filter((bucket) => bucket.rate === undefined)
      .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO);
    const specialGains = capitalGains.buckets
      .filter((bucket) => bucket.rate !== undefined && bucket.code !== 'VDA_115BBH')
      .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO)
      .plus(capitalGains.exemption112A);
    const normalRoom = salary.income.plus(otherSources.taxable).plus(businessPre).plus(slabGains);
    const houseProperty = computeHouseProperty({
      input,
      regime,
      otherIncome: normalRoom.plus(specialGains),
      reader,
      trace,
      issues,
    });
    const businessSettlement = settleBusinessLosses({
      incomeBeforeDepreciation: businessBeforeDepreciation,
      depreciation: businessDepreciation,
      speculativeIncome: books.speculativeIncome,
      balances: businessBalances,
      otherRoom: (otherSources.taxable.isNegative() ? ZERO : otherSources.taxable).plus(
        houseProperty.contribution.isNegative() ? ZERO : houseProperty.contribution,
      ),
      currentPeriodCode: input.case.taxPeriod.periodCode,
      carryForwardAllowed: timeliness !== 'LATE',
    });
    if (
      !timelinessReported &&
      timeliness === 'LATE' &&
      (businessSettlement.unabsorbedAgainstGains.greaterThan(0) ||
        businessSettlement.currentYearSpeculativeLoss.greaterThan(0))
    ) {
      timelinessReported = true;
      issues.warning(
        'LOSS_NOT_CARRIED_FORWARD_LATE_RETURN',
        "the return is filed after the s.139(1) due date, so the year's business and speculative loss cannot be carried forward (ss.72(3), 73(4), 80); unabsorbed depreciation still carries forward",
        '/facts',
      );
    }
    const settledElsewhere = businessSettlement.lossAgainstOtherHeads.plus(
      businessSettlement.depreciationAgainstOtherHeads,
    );
    if (
      !businessBlocked &&
      houseProperty.contribution.isNegative() &&
      settledElsewhere.greaterThan(0)
    ) {
      businessBlocked = true;
      issues.blocker(
        'BUSINESS_AND_HOUSE_LOSS_TOGETHER',
        'a business loss (or unabsorbed depreciation) and a house-property loss both need other income to absorb them; the order between them is not in this release',
        '/incomeItems',
      );
    }
    const gainsToAbsorb = capitalGains.buckets
      .filter((bucket) => bucket.code !== 'VDA_115BBH')
      .reduce((sum, bucket) => sum.plus(bucket.gain), ZERO);
    if (
      !businessBlocked &&
      gainsToAbsorb.greaterThan(0) &&
      (businessSettlement.unabsorbedAgainstGains.greaterThan(0) ||
        businessSettlement.depreciationNotAbsorbed.greaterThan(0))
    ) {
      businessBlocked = true;
      issues.blocker(
        'BUSINESS_LOSS_AGAINST_GAINS_UNSUPPORTED',
        'a business loss or unabsorbed depreciation is left after other income and the case has capital gains that would absorb it; that set-off is not in this release',
        '/incomeItems',
      );
    }
    const lossAgainstGains = houseProperty.contribution.isNegative()
      ? houseProperty.contribution.negated().minus(normalRoom.isNegative() ? ZERO : normalRoom)
      : ZERO;
    const regimeGains = setOffLossAgainstGains(capitalGains, lossAgainstGains);
    const grossTotalIncome = salary.income
      .plus(otherSources.taxable)
      .plus(businessSettlement.contribution)
      .plus(houseProperty.contribution)
      .plus(capitalGains.total);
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
      context: {
        ageCategory,
        bankInterest: otherSources.bankInterest,
        seniorDepositInterest: otherSources.seniorDepositInterest,
        grossTotalIncome,
      },
    });
    let deductionsAllowed = deductions.totalAllowed;
    // Chapter VI-A deductions cannot reduce capital gains taxed at special rates (s.112A(1), s.111A).
    const deductionCeiling = grossTotalIncome.minus(regimeGains.specialTotal);
    if (deductionsAllowed.greaterThan(deductionCeiling)) {
      issues.warning(
        'DEDUCTIONS_EXCEED_GTI',
        `deductions of ${formatDecimal(deductionsAllowed)} exceed gross total income${regimeGains.specialTotal.isZero() ? '' : ' excluding special-rate capital gains'} and were capped`,
        `/regime/${regime}`,
      );
      deductionsAllowed = deductionCeiling.isNegative() ? ZERO : deductionCeiling;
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

    const bands = readSlabs(reader, regime, issues, ageCategory);
    guardDividendSurchargeCap({
      dividend: otherSources.dividend,
      totalIncome,
      regime,
      reader,
      issues,
      preview: mode === 'PREVIEW',
    });
    const normalIncome = totalIncome.minus(regimeGains.specialTotal);
    const slabTax = computeSlabTax({
      totalIncome: normalIncome.isNegative() ? ZERO : normalIncome,
      regime,
      bands,
      reader,
      trace,
      ageCategory,
    });
    const specialDetail = computeSpecialRateTax({
      capitalGains: regimeGains,
      normalIncome,
      bands,
      regime,
      trace,
    });
    const specialTax = specialDetail.total;
    const rebate = computeRebate({
      taxBeforeRebate: slabTax,
      specialRateTax: specialTax,
      totalIncome,
      regime,
      reader,
      trace,
      issues,
    });
    const taxAfterRebate = slabTax.minus(rebate);
    let surcharge: Decimal;
    if (specialTax.greaterThan(0)) {
      // Slab and special-rate tax are surcharged together so that marginal relief sees the
      // whole mix (A-074); the special-rate part is capped at 15% (provisos to ss.111A, 112, 112A).
      surcharge = computeMixedSurcharge({
        slabTaxAfterRebate: taxAfterRebate,
        normalIncome: normalIncome.isNegative() ? ZERO : normalIncome,
        specials: regimeGains.buckets
          .filter((bucket) => bucket.rate !== undefined)
          .map((bucket) => ({
            // The part actually taxed: the gain after the unused basic exemption it absorbed.
            taxable: (specialDetail.byBucket.get(bucket.code) ?? ZERO).dividedBy(
              bucket.rate as Decimal,
            ),
            inTotalIncome:
              bucket.code === 'LTCG_112A'
                ? bucket.gain.plus(regimeGains.exemption112A)
                : bucket.gain,
            rate: bucket.rate as Decimal,
            capped: bucket.code !== 'VDA_115BBH',
          })),
        specialTax,
        totalIncome,
        regime,
        slabs: bands,
        specialCapRate: parseMoney(reader.decimal('CG.SURCHARGE_CAP')),
        reader,
        trace,
        issues,
      });
    } else {
      surcharge = computeSurcharge({
        taxAfterRebate,
        totalIncome,
        regime,
        slabs: bands,
        reader,
        trace,
        issues,
      });
    }
    const cess = computeCess({
      taxPlusSurcharge: taxAfterRebate.plus(specialTax).plus(surcharge),
      reader,
      trace,
      issues,
    });
    const liability = roundAtStage({
      policies: roundingPolicies,
      stage: 'TAX_PAYABLE',
      amount: taxAfterRebate.plus(specialTax).plus(surcharge).plus(cess),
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
      specialTax,
      specialTaxByBucket: specialDetail.byBucket,
      capitalGains: regimeGains,
      rebate,
      surcharge,
      cess,
      liability,
      salary: {
        gross: salary.gross,
        exemptions: salary.exemptions,
        exemptionsByType: salary.exemptionsByType,
        standardDeduction: salary.standardDeduction,
        professionalTax: salary.professionalTax,
      },
      deductionsByCode: deductions.byCode,
      houseProperty,
      business: businessSettlement,
    });
  }

  const resolution = resolveRegime({
    results,
    input,
    reader,
    issues,
    trace,
    preview: mode === 'PREVIEW',
  });
  const chosen = resolution.applied;
  const unappliedElections = input.elections.filter(
    (election) => !resolution.consumedElectionIds.has(election.id),
  );
  if (unappliedElections.length > 0) {
    issues.warning(
      'ELECTIONS_NOT_APPLIED',
      `${unappliedElections.length} election(s) are recorded but this release does not apply them: ${unappliedElections
        .map((election) => election.electionCode)
        .join(', ')}`,
    );
  }
  if (chosen) {
    const lowest = results.reduce((low, result) =>
      result.liability.lessThan(low.liability) ? result : low,
    );
    if (!chosen.liability.equals(lowest.liability)) {
      issues.warning(
        'REGIME_APPLIED_NOT_LOWEST',
        `${chosen.regime} is applied (${formatDecimal(chosen.liability)}) but ${lowest.regime} would produce ${formatDecimal(lowest.liability)}; a lower calculated liability does not establish the legally applicable regime`,
      );
    }
  }

  const section89Relief = computeSection89Relief({
    input,
    taxBeforeRelief: chosen?.liability ?? ZERO,
    trace,
    issues,
  });
  const taxBeforeInterest = chosen?.liability.minus(section89Relief.allowed) ?? ZERO;

  const interest = computeInterest({
    input,
    taxBeforeInterest,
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
  guardInstalmentProviso({
    interest,
    input,
    gainsArise: capitalGains.buckets.some((bucket) => bucket.gain.greaterThan(0)),
    dividend: otherSources.dividend,
    reader,
    issues,
    preview: mode === 'PREVIEW',
  });
  const interestComputed = interest.status === 'COMPUTED' && interest.total !== undefined;
  if (!interestComputed) {
    issues.warning(
      'INTEREST_UNVERIFIED',
      `interest is ${interest.status} and has not been computed; gross liability, credits applied and payable/refund are not asserted, and the missing interest is never treated as zero`,
    );
  }
  // Credits still run so the trace shows their caps; the amounts are only
  // published when interest makes the liability complete.
  const assessedLiability = interestComputed
    ? taxBeforeInterest.plus(interest.total as Decimal)
    : taxBeforeInterest;
  const credits = applyTaxCredits({
    input,
    liabilityBeforeCredits: assessedLiability,
    reader,
    trace,
    issues,
  });
  const net = interestComputed
    ? roundAtStage({
        policies: roundingPolicies,
        stage: 'REFUND_OR_PAYABLE',
        amount: assessedLiability.minus(credits.allowed),
        trace,
      })
    : undefined;

  trace.add({
    lineCode: 'REGIME.COMPARISON',
    label: 'Regime comparison',
    amount: chosen ? formatDecimal(chosen.liability) : undefined,
    method:
      'both regimes are computed for comparison; the applied regime comes from the recorded election or the released default, never from the lower liability',
    explanation:
      results.length === 0
        ? 'No regime could be evaluated.'
        : `${chosen ? `${chosen.regime} applied by ${resolution.appliedBy.toLowerCase()}` : 'No regime applied'}; both regimes: ${results
            .map((result) => `${result.regime}: ${formatDecimal(result.liability)}`)
            .join(
              '; ',
            )}. A lower liability in the other regime does not change the applied regime.`,
  });
  trace.add({
    lineCode: 'TAX.GROSS_LIABILITY',
    label: 'Gross tax liability',
    amount: interestComputed ? formatDecimal(assessedLiability) : undefined,
    method: interestComputed
      ? 'tax after rebate + surcharge + cess - section 89 relief + interest'
      : 'not asserted: interest is not computed',
    explanation: interestComputed
      ? `Liability before tax credits; section 89 relief ${formatDecimal(section89Relief.allowed)}; interest ${formatDecimal(interest.total as Decimal)}.`
      : `Tax before interest and section 89 relief is ${formatDecimal(taxBeforeInterest)}; interest is ${interest.status}, so the gross liability is not asserted and no interest amount is treated as zero.`,
  });
  trace.add({
    lineCode: 'PAYABLE.OR_REFUND',
    label:
      net === undefined ? 'Tax payable or refund' : net.isNegative() ? 'Refund due' : 'Tax payable',
    amount: net === undefined ? undefined : formatDecimal(net.abs()),
    method:
      net === undefined
        ? 'not asserted: interest is not computed'
        : 'gross tax liability - tax credits applied',
    explanation:
      net === undefined
        ? `The payable or refund is not asserted while interest is ${interest.status}.`
        : net.isNegative()
          ? `Credits exceed the liability by ${formatDecimal(net.abs())}; the return claims a refund.`
          : `Amount payable after applying ${formatDecimal(credits.allowed)} of credits.`,
  });
  if (net?.isNegative()) {
    issues.info('REFUND_DUE', `Computation results in a refund of ${formatDecimal(net.abs())}`);
  }

  if (issues.hasBlockers() || !chosen) {
    throw new ComputationBlockedError(issues.list());
  }

  const incomeByHead: Record<string, DecimalString> = {};
  if (chosen.salaryIncome.gt(0) || input.incomeItems.some((item) => item.headCode === 'SALARY')) {
    incomeByHead['SALARY'] = formatDecimal(chosen.salaryIncome);
  }
  if (capitalGains.sourceItemIds.length > 0) {
    incomeByHead['CAPITAL_GAINS'] = formatDecimal(capitalGains.total);
  }
  if (otherSources.sourceItemIds.length > 0) {
    incomeByHead['OTHER_SOURCES'] = formatDecimal(otherSources.taxable);
  }
  if (presumptive.sourceItemIds.length > 0 || books.sourceItemIds.length > 0) {
    incomeByHead['BUSINESS_PROFESSION'] = formatDecimal(chosen.business.contribution);
  }
  if (chosen.houseProperty.sourceItemIds.length > 0) {
    incomeByHead['HOUSE_PROPERTY'] = formatDecimal(chosen.houseProperty.contribution);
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
    regimeComparison: results.map((result) => ({
      regimeCode: result.regime,
      applied: result.regime === chosen.regime,
      totalIncome: formatDecimal(result.totalIncome),
      taxBeforeInterest: formatDecimal(result.liability),
    })),
    selectedRegimeDetail: {
      houseProperty: housePropertyDetail(chosen.houseProperty),
      presumptive: presumptiveDetail(presumptive),
      ...(books.sourceItemIds.length > 0 || businessBalances.length > 0
        ? { businessBooks: businessBooksDetail(books, chosen.business) }
        : {}),
      ...(capitalGains.sourceItemIds.length > 0
        ? {
            capitalGains: {
              buckets: chosen.capitalGains.buckets.map((bucket) => ({
                code: bucket.code,
                gain: formatDecimal(bucket.gain),
                ...(bucket.rate
                  ? {
                      rate: formatDecimal(bucket.rate, { scale: 3 }),
                      tax: formatDecimal(chosen.specialTaxByBucket.get(bucket.code) ?? ZERO),
                    }
                  : {}),
              })),
              carryForward: {
                shortTerm: formatDecimal(capitalGains.unabsorbedShortTermLoss),
                longTerm: formatDecimal(capitalGains.unabsorbedLongTermLoss),
              },
              broughtForward: capitalGains.broughtForward.map((loss) => ({
                lossId: loss.lossId,
                originPeriodCode: loss.originPeriodCode,
                type: loss.type,
                opening: formatDecimal(loss.opening),
                used: formatDecimal(loss.used),
                remaining: formatDecimal(loss.remaining),
                lapsed: loss.lapsed,
              })),
              exemption112A: formatDecimal(chosen.capitalGains.exemption112A),
              ...(chosen.capitalGains.houseLossSetOff?.greaterThan(0)
                ? { houseLossSetOff: formatDecimal(chosen.capitalGains.houseLossSetOff) }
                : {}),
              ...(chosen.capitalGains.houseLossDetail
                ? {
                    houseLossDetail: {
                      byBucket: Object.fromEntries(
                        Object.entries(chosen.capitalGains.houseLossDetail.byBucket).map(
                          ([code, amount]) => [code, formatDecimal(amount)],
                        ),
                      ),
                      exemption: formatDecimal(chosen.capitalGains.houseLossDetail.exemption),
                    },
                  }
                : {}),
              ...(capitalGains.setOffCells
                ? {
                    setOff: {
                      grossByBucket: Object.fromEntries(
                        Object.entries(capitalGains.grossByBucket ?? {}).map(([code, amount]) => [
                          code,
                          formatDecimal(amount),
                        ]),
                      ),
                      cells: capitalGains.setOffCells.map((cell) => ({
                        source: cell.source,
                        lossTerm: cell.lossTerm,
                        bucket: cell.bucket,
                        amount: formatDecimal(cell.amount),
                      })),
                      currentYearLoss: {
                        shortTerm: formatDecimal(capitalGains.currentYearLoss?.shortTerm ?? ZERO),
                        longTerm: formatDecimal(capitalGains.currentYearLoss?.longTerm ?? ZERO),
                      },
                    },
                  }
                : {}),
              lines: capitalGains.lines.map((line) => ({
                transactionId: line.transactionId,
                bucket: line.bucket,
                amount: formatDecimal(line.amount),
                longTerm: line.longTerm,
                ...(line.indexation
                  ? {
                      indexation: {
                        chosen: line.indexation.chosen,
                        indexedCost: formatDecimal(line.indexation.indexedCost),
                        indexedImprovement: formatDecimal(line.indexation.indexedImprovement),
                        indexedGain: formatDecimal(line.indexation.indexedGain),
                        plainGain: formatDecimal(line.indexation.plainGain),
                      },
                    }
                  : {}),
                ...(line.exemption
                  ? {
                      exemption: {
                        section: line.exemption.section,
                        amount: formatDecimal(line.exemption.amount),
                      },
                    }
                  : {}),
              })),
            },
          }
        : {}),
      salaryGross: formatDecimal(chosen.salary.gross),
      salaryExemptions: formatDecimal(chosen.salary.exemptions ?? ZERO),
      salaryExemptionsByType: Object.fromEntries(
        Object.entries(chosen.salary.exemptionsByType ?? {}).map(([type, amount]) => [
          type,
          formatDecimal(amount),
        ]),
      ),
      standardDeduction: formatDecimal(chosen.salary.standardDeduction),
      professionalTax: formatDecimal(chosen.salary.professionalTax),
      deductionsAllowedByCode: Object.fromEntries(
        Object.entries(chosen.deductionsByCode).map(([code, entry]) => [
          code,
          formatDecimal(entry.allowed),
        ]),
      ),
      deductionsClaimedByCode: Object.fromEntries(
        Object.entries(chosen.deductionsByCode).map(([code, entry]) => [
          code,
          formatDecimal(entry.claimed),
        ]),
      ),
      ...(section89Relief.allowed.greaterThan(parseMoney('0'))
        ? { reliefUnderSection89: formatDecimal(section89Relief.allowed) }
        : {}),
    },
    incomeByHead,
    grossTotalIncome: formatDecimal(chosen.grossTotalIncome),
    deductionsAllowed: formatDecimal(chosen.deductionsAllowed),
    totalIncome: formatDecimal(chosen.totalIncome),
    normalRateTax: formatDecimal(chosen.slabTax),
    specialRateTax: formatDecimal(chosen.specialTax),
    rebate: formatDecimal(chosen.rebate),
    surcharge: formatDecimal(chosen.surcharge),
    cess: formatDecimal(chosen.cess),
    interest: interestSummary,
    ...(interestComputed && net !== undefined
      ? {
          grossTaxLiability: formatDecimal(assessedLiability),
          taxCreditsAllowed: formatDecimal(credits.allowed),
          netPayableOrRefund: formatDecimal(net),
        }
      : {}),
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
  // House property losses are handled by the house property module (ss.71(3A), 71B); every
  // other loss head still needs a loss rule this release does not contain.
  if (
    input.losses.some(
      (loss) =>
        loss.lossHeadCode !== 'HOUSE_PROPERTY' &&
        !isCapitalGainsLossHead(loss.lossHeadCode) &&
        !isBusinessLossHead(loss.lossHeadCode),
    )
  ) {
    issues.blocker('LOSSES_UNSUPPORTED', 'loss set-off for this loss head requires a loss rule');
  }
}

interface RegimeElectionValueDefinition {
  selectedValue: string;
  regimeCode: string;
  eligibilityFacts: Array<{ factCode: string; requiredValue?: unknown }>;
}

interface RegimeElectionDefinition {
  electionCode: string;
  values: RegimeElectionValueDefinition[];
}

interface RegimeResolution {
  applied?: RegimeResult;
  appliedBy: 'ELECTION' | 'DEFAULT' | 'UNRESOLVED';
  consumedElectionIds: ReadonlySet<string>;
}

/**
 * The applied regime is a legal conclusion, not an arithmetic minimum. It comes
 * from the recorded election when the release declares that election and the
 * case facts satisfy the release's eligibility requirements; otherwise the
 * release default applies. Both regimes are still computed for comparison, and
 * an unresolved or contradictory election blocks a FINAL computation. Neither
 * the election code, the mapping nor the eligibility conditions live in code.
 */
function resolveRegime(args: {
  results: readonly RegimeResult[];
  input: TaxCaseInput;
  reader: RuleParameterReader;
  issues: IssueCollector;
  trace: CalculationTraceBuilder;
  preview: boolean;
}): RegimeResolution {
  const { results, input, reader, issues, trace, preview } = args;
  const consumedElectionIds = new Set<string>();
  if (results.length === 0) {
    return { appliedBy: 'UNRESOLVED', consumedElectionIds };
  }
  const byCode = new Map(results.map((result) => [result.regime, result] as const));
  const defaultCode = reader.string('REGIME.DEFAULT_CODE');
  const definitions = readRegimeElections(reader, issues);
  const definitionsByCode = new Map(
    definitions.map((definition) => [definition.electionCode, definition] as const),
  );

  const unresolved = (code: string, message: string, path?: string): void => {
    if (preview) {
      issues.warning(`PREVIEW_${code}`, `${message}; preview only and NOT A TAX RESULT`, path);
    } else {
      issues.blocker(code, message, path);
    }
  };

  const applyDefault = (reason: string): RegimeResolution => {
    const fallback = byCode.get(defaultCode);
    if (!fallback) {
      issues.blocker(
        'UNKNOWN_DEFAULT_REGIME',
        `${reason}; release default ${defaultCode || '(missing)'} is not one of ${[...byCode.keys()].join(', ')}`,
        '/parameters/REGIME.DEFAULT_CODE',
      );
    }
    trace.add({
      lineCode: 'REGIME.ELECTION',
      label: 'Regime election resolution',
      method: 'recorded election -> eligibility -> released default',
      explanation: fallback
        ? `${reason}; release default ${defaultCode} applied.`
        : `${reason}; no released default could be applied.`,
    });
    return {
      ...(fallback ? { applied: fallback } : {}),
      appliedBy: 'DEFAULT',
      consumedElectionIds,
    };
  };

  const sources: Array<{
    regimeCode?: string;
    description: string;
    value?: RegimeElectionValueDefinition;
    sourceIds: string[];
  }> = [];
  const caseSelection = input.case.selectedRegimeCode?.trim() ?? '';
  if (caseSelection) {
    sources.push({
      ...(byCode.has(caseSelection) ? { regimeCode: caseSelection } : {}),
      description: `case field selectedRegimeCode=${caseSelection}`,
      sourceIds: [],
    });
  }
  for (const election of input.elections) {
    const definition = definitionsByCode.get(election.electionCode);
    if (!definition) continue;
    consumedElectionIds.add(election.id);
    const selectedValue =
      typeof election.selectedValue === 'string' ? election.selectedValue.trim() : '';
    const value = definition.values.find((item) => item.selectedValue === selectedValue);
    sources.push({
      ...(value && byCode.has(value.regimeCode) ? { regimeCode: value.regimeCode } : {}),
      description: `${definition.electionCode}=${selectedValue || '(no value)'} recorded as election ${election.id}`,
      ...(value ? { value } : {}),
      sourceIds: [election.id],
    });
  }

  if (sources.length === 0) {
    return applyDefault('No regime election is recorded');
  }

  const unknown = sources.filter((source) => source.regimeCode === undefined);
  if (unknown.length > 0) {
    unresolved(
      'REGIME_ELECTION_UNKNOWN',
      `cannot map the recorded regime election to a regime the release defines: ${unknown
        .map((source) => source.description)
        .join('; ')}`,
    );
    return applyDefault('The recorded regime election could not be applied');
  }

  const codes = new Set(sources.map((source) => source.regimeCode as string));
  if (codes.size > 1) {
    unresolved(
      'REGIME_ELECTION_CONFLICT',
      `recorded regime sources disagree: ${sources
        .map((source) => `${source.description} -> ${source.regimeCode}`)
        .join('; ')}`,
    );
    return applyDefault('The recorded regime election is contradictory');
  }

  const regimeCode = [...codes][0] as string;
  const applied = byCode.get(regimeCode) as RegimeResult;
  const structuredValue = sources.find((source) => source.value !== undefined)?.value;
  const eligibility = evaluateEligibility(structuredValue, input);
  const describe = (action: string): void => {
    trace.add({
      lineCode: 'REGIME.ELECTION',
      label: 'Regime election resolution',
      method: 'recorded election -> eligibility -> released default',
      sourceFactIds: sources.flatMap((source) => source.sourceIds),
      explanation: `${sources
        .map((source) => source.description)
        .join('; ')} -> ${regimeCode}; eligibility ${eligibility.outcome}${
        eligibility.reason ? ` (${eligibility.reason})` : ''
      }; release default ${defaultCode}; ${action}.`,
    });
  };

  if (eligibility.outcome === 'INELIGIBLE') {
    unresolved(
      'REGIME_ELECTION_INELIGIBLE',
      `the election for ${regimeCode} is not available on the recorded facts: ${eligibility.reason}`,
    );
    return applyDefault(`Election ${regimeCode} is not eligible`);
  }
  if (eligibility.outcome === 'UNRESOLVED') {
    unresolved(
      'REGIME_ELIGIBILITY_UNRESOLVED',
      `eligibility of the election for ${regimeCode} is unresolved: ${eligibility.reason}`,
    );
    describe(`applied ${regimeCode} by election on provisional eligibility`);
    return { applied, appliedBy: 'ELECTION', consumedElectionIds };
  }
  describe(`applied ${regimeCode} by election`);
  return { applied, appliedBy: 'ELECTION', consumedElectionIds };
}

function readRegimeElections(
  reader: RuleParameterReader,
  issues: IssueCollector,
): RegimeElectionDefinition[] {
  const definitions: RegimeElectionDefinition[] = [];
  reader.objects('REGIME.ELECTIONS').forEach((entry, index) => {
    const path = `/parameters/REGIME.ELECTIONS/${index}`;
    const electionCode = entry['electionCode'];
    const values = entry['values'];
    if (typeof electionCode !== 'string' || electionCode.trim() === '' || !Array.isArray(values)) {
      issues.blocker(
        'INVALID_RULE_PARAMETER',
        `REGIME.ELECTIONS[${index}] must declare a non-empty electionCode and a values array`,
        path,
      );
      return;
    }
    const parsed: RegimeElectionValueDefinition[] = [];
    values.forEach((raw, valueIndex) => {
      const valuePath = `${path}/values/${valueIndex}`;
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        issues.blocker(
          'INVALID_RULE_PARAMETER',
          `REGIME.ELECTIONS[${index}].values[${valueIndex}] must be an object`,
          valuePath,
        );
        return;
      }
      const record = raw as Record<string, unknown>;
      const selectedValue = record['selectedValue'];
      const regimeCode = record['regimeCode'];
      if (
        typeof selectedValue !== 'string' ||
        selectedValue.trim() === '' ||
        typeof regimeCode !== 'string' ||
        regimeCode.trim() === ''
      ) {
        issues.blocker(
          'INVALID_RULE_PARAMETER',
          `REGIME.ELECTIONS[${index}].values[${valueIndex}] needs selectedValue and regimeCode`,
          valuePath,
        );
        return;
      }
      const eligibilityFacts: Array<{ factCode: string; requiredValue?: unknown }> = [];
      const rawFacts = record['eligibilityFacts'];
      if (rawFacts !== undefined) {
        if (!Array.isArray(rawFacts)) {
          issues.blocker(
            'INVALID_RULE_PARAMETER',
            `REGIME.ELECTIONS[${index}].values[${valueIndex}].eligibilityFacts must be an array`,
            valuePath,
          );
        } else {
          rawFacts.forEach((rawFact, factIndex) => {
            if (
              rawFact === null ||
              typeof rawFact !== 'object' ||
              Array.isArray(rawFact) ||
              typeof (rawFact as Record<string, unknown>)['factCode'] !== 'string'
            ) {
              issues.blocker(
                'INVALID_RULE_PARAMETER',
                `REGIME.ELECTIONS[${index}].values[${valueIndex}].eligibilityFacts[${factIndex}] needs a factCode`,
                valuePath,
              );
              return;
            }
            const fact = rawFact as Record<string, unknown>;
            eligibilityFacts.push({
              factCode: fact['factCode'] as string,
              ...('requiredValue' in fact ? { requiredValue: fact['requiredValue'] } : {}),
            });
          });
        }
      }
      parsed.push({ selectedValue, regimeCode, eligibilityFacts });
    });
    definitions.push({ electionCode, values: parsed });
  });
  return definitions;
}

type EligibilityOutcome = 'ELIGIBLE' | 'INELIGIBLE' | 'UNRESOLVED';

function evaluateEligibility(
  value: RegimeElectionValueDefinition | undefined,
  input: TaxCaseInput,
): { outcome: EligibilityOutcome; reason?: string } {
  const requirements = value?.eligibilityFacts ?? [];
  if (requirements.length === 0) return { outcome: 'ELIGIBLE' };
  const unmet: string[] = [];
  const failed: string[] = [];
  for (const requirement of requirements) {
    const fact = findCurrentFact(input, requirement.factCode);
    if (!fact) {
      unmet.push(`${requirement.factCode} is not recorded`);
      continue;
    }
    if (fact.status !== 'CONFIRMED') {
      unmet.push(`${requirement.factCode} is ${fact.status}`);
      continue;
    }
    if (
      requirement.requiredValue !== undefined &&
      !sameFactValue(fact.value, requirement.requiredValue)
    ) {
      failed.push(
        `${requirement.factCode} is ${JSON.stringify(fact.value)}; the release requires ${JSON.stringify(requirement.requiredValue)}`,
      );
    }
  }
  if (failed.length > 0) return { outcome: 'INELIGIBLE', reason: failed.join('; ') };
  if (unmet.length > 0) return { outcome: 'UNRESOLVED', reason: unmet.join('; ') };
  return {
    outcome: 'ELIGIBLE',
    reason: `${requirements.map((requirement) => requirement.factCode).join(', ')} confirmed`,
  };
}

function findCurrentFact(
  input: TaxCaseInput,
  factCode: string,
): TaxCaseInput['facts'][number] | undefined {
  const matches = input.facts.filter(
    (fact) => fact.factCode === factCode && fact.status !== 'SUPERSEDED',
  );
  return matches.find((fact) => fact.status === 'CONFIRMED') ?? matches[0];
}

function sameFactValue(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (typeof expected === 'string') return String(actual) === expected;
  if (typeof expected === 'boolean' || typeof expected === 'number') {
    return typeof actual === typeof expected && actual === expected;
  }
  return JSON.stringify(actual) === JSON.stringify(expected);
}

/**
 * A stored result is approvable only when it was computed in FINAL mode and
 * carries no preview disclaimer. Approval must also check the persisted run
 * record; preview mode is not promotable by editing this output.
 */
export function isFinalResult(output: TaxComputationOutput): boolean {
  return output.computationMode === 'FINAL' && output.disclaimer === undefined;
}

function housePropertyDetail(
  result: HousePropertyComputation,
): SelectedRegimeDetail['houseProperty'] {
  return {
    properties: result.lines.map((line) => ({
      itemId: line.itemId,
      propertyType: line.propertyType,
      annualLetableValue: formatDecimal(line.annualLetableValue),
      rentNotRealized: formatDecimal(line.rentNotRealized),
      localTaxes: formatDecimal(line.localTaxes),
      balanceAlv: formatDecimal(line.balanceAlv),
      sharePercent: formatDecimal(line.sharePercent),
      annualValueOfPropertyOwned: formatDecimal(line.annualValueOfPropertyOwned),
      thirtyPercent: formatDecimal(line.thirtyPercent),
      interestAllowed: formatDecimal(line.interestAllowed),
      arrearsAfterDeduction: formatDecimal(line.arrearsAfterDeduction),
      income: formatDecimal(line.income),
    })),
    broughtForward: result.broughtForwardLines.map((line) => ({
      lossId: line.lossId,
      originPeriodCode: line.originPeriodCode,
      opening: formatDecimal(line.opening),
      setOff: formatDecimal(line.setOff),
      closing: formatDecimal(line.closing),
    })),
    incomeBeforeSetOff: formatDecimal(result.incomeBeforeSetOff),
    broughtForwardSetOff: formatDecimal(result.broughtForwardSetOff),
    lossSetOffAgainstOtherHeads: formatDecimal(result.lossSetOffAgainstOtherHeads),
    lossCarriedForward: formatDecimal(result.lossCarriedForward),
    contribution: formatDecimal(result.contribution),
  };
}

function presumptiveDetail(result: PresumptiveComputation): SelectedRegimeDetail['presumptive'] {
  return {
    lines: result.lines.map((line) => ({
      itemId: line.itemId,
      scheme: line.scheme,
      natureOfBusiness: line.natureOfBusiness,
      receiptsDigital: formatDecimal(line.receiptsDigital),
      receiptsOther: formatDecimal(line.receiptsOther),
      totalReceipts: formatDecimal(line.totalReceipts),
      presumptiveIncome: formatDecimal(line.presumptiveIncome),
      incomeAtDigitalRate: formatDecimal(line.incomeAtDigitalRate),
      incomeAtOtherRate: formatDecimal(line.incomeAtOtherRate),
      declaredIncome: formatDecimal(line.declaredIncome),
      vehicles: line.vehicles.map((vehicle) => ({
        kind: vehicle.kind,
        grossWeightKg: formatDecimal(vehicle.grossWeightKg),
        months: vehicle.months,
        amount: formatDecimal(vehicle.amount),
      })),
    })),
    income: formatDecimal(result.income),
  };
}

/**
 * Tax at special rates on capital gains. A resident individual's unused basic exemption is
 * applied against special-rate gains (proviso to s.111A and s.112), highest rate first (A-066).
 */
function computeSpecialRateTax(args: {
  capitalGains: CapitalGainsComputation;
  normalIncome: Decimal;
  bands: ReadonlyArray<{ from: Decimal; to: Decimal | null; rate: Decimal }>;
  regime: string;
  trace: CalculationTraceBuilder;
}): { total: Decimal; byBucket: Map<string, Decimal> } {
  const { capitalGains, normalIncome, bands, regime, trace } = args;
  const byBucket = new Map<string, Decimal>();
  const special = capitalGains.buckets.filter((bucket) => bucket.rate !== undefined);
  if (special.length === 0) return { total: ZERO, byBucket };
  const zeroBand = bands[0];
  const exemptionLimit = zeroBand && zeroBand.rate.isZero() && zeroBand.to ? zeroBand.to : ZERO;
  let shortfall = exemptionLimit.minus(normalIncome.isNegative() ? ZERO : normalIncome);
  if (shortfall.isNegative()) shortfall = ZERO;
  let total = ZERO;
  for (const bucket of [...special].sort((a, b) =>
    (b.rate as Decimal).comparedTo(a.rate as Decimal),
  )) {
    // s.115BBH income gets no benefit of the unused basic exemption.
    const used =
      bucket.code === 'VDA_115BBH'
        ? ZERO
        : shortfall.lessThan(bucket.gain)
          ? shortfall
          : bucket.gain;
    shortfall = shortfall.minus(used);
    const taxable = bucket.gain.minus(used);
    const tax = taxable.times(bucket.rate as Decimal);
    total = total.plus(tax);
    byBucket.set(bucket.code, tax);
    trace.add({
      lineCode: `CG.TAX.${regime}.${bucket.code}`,
      label: `${regime} tax on ${bucket.code}`,
      amount: formatDecimal(tax),
      method: `(${formatDecimal(bucket.gain)} - ${formatDecimal(used)} unused basic exemption) x ${formatDecimal(bucket.rate as Decimal)}`,
      legalProvision: 's.111A, s.112, s.112A, s.115BBH',
      explanation: `Gain ${formatDecimal(bucket.gain)} at the special rate; ${formatDecimal(used)} covered by the unused basic exemption.`,
    });
  }
  // Excess-tax relief of property taxed under the indexed option (A-081), never below zero.
  const relief = capitalGains.excessTaxRelief ?? ZERO;
  const tax112 = byBucket.get('LTCG_112');
  if (relief.greaterThan(0) && tax112) {
    const applied = relief.lessThan(tax112) ? relief : tax112;
    byBucket.set('LTCG_112', tax112.minus(applied));
    total = total.minus(applied);
    trace.add({
      lineCode: `CG.TAX.${regime}.EXCESS_RELIEF`,
      label: `${regime} excess-tax relief on indexed property`,
      amount: formatDecimal(applied.negated()),
      method: 'tax at 12.5% on the unindexed gain less tax at 20% on the indexed gain',
      legalProvision: 's.112, second proviso',
      explanation:
        'The indexed option would tax less; the saving is relief against the tax on the unindexed gain.',
    });
  }
  return { total, byBucket };
}

function businessBooksDetail(
  books: BooksComputation,
  settlement: BusinessSettlement,
): NonNullable<SelectedRegimeDetail['businessBooks']> {
  return {
    lines: books.lines.map((line) => ({
      itemId: line.itemId,
      natureOfBusiness: line.natureOfBusiness,
      speculative: line.speculative,
      netProfitPerBooks: formatDecimal(line.netProfitPerBooks),
      additions: line.additions.map((entry) => ({
        section: entry.section,
        amount: formatDecimal(entry.amount),
      })),
      deductions: line.deductions.map((entry) => ({
        section: entry.section,
        amount: formatDecimal(entry.amount),
      })),
      bookDepreciation: formatDecimal(line.bookDepreciation),
      taxDepreciation: formatDecimal(line.taxDepreciation),
      blocks: line.blocks.map((block) => ({
        code: block.code,
        rate: formatDecimal(block.rate, { scale: 3 }),
        openingWdv: formatDecimal(block.openingWdv),
        additionsFull: formatDecimal(block.additionsFull),
        additionsHalf: formatDecimal(block.additionsHalf),
        saleProceeds: formatDecimal(block.saleProceeds),
        depreciation: formatDecimal(block.depreciation),
        closingWdv: formatDecimal(block.closingWdv),
      })),
      incomeBeforeDepreciation: formatDecimal(line.incomeBeforeDepreciation),
      income: formatDecimal(line.income),
    })),
    settlement: {
      businessIncome: formatDecimal(settlement.businessIncome),
      speculativeIncome: formatDecimal(settlement.speculativeIncome),
      currentYearLoss: formatDecimal(settlement.currentYearLoss),
      currentYearSpeculativeLoss: formatDecimal(settlement.currentYearSpeculativeLoss),
      currentYearUnabsorbedDepreciation: formatDecimal(
        settlement.currentYearUnabsorbedDepreciation,
      ),
      lossAgainstOtherHeads: formatDecimal(settlement.lossAgainstOtherHeads),
      depreciationAgainstOtherHeads: formatDecimal(settlement.depreciationAgainstOtherHeads),
      contribution: formatDecimal(settlement.contribution),
      broughtForward: settlement.broughtForward.map((balance) => ({
        lossId: balance.lossId,
        kind: balance.kind,
        originPeriodCode: balance.originPeriodCode,
        opening: formatDecimal(balance.opening),
        used: formatDecimal(balance.used),
        remaining: formatDecimal(balance.remaining),
        lapsed: balance.lapsed,
      })),
      carryForward: {
        businessLoss: formatDecimal(settlement.carryForward.businessLoss),
        speculativeLoss: formatDecimal(settlement.carryForward.speculativeLoss),
        unabsorbedDepreciation: formatDecimal(settlement.carryForward.unabsorbedDepreciation),
      },
    },
  };
}

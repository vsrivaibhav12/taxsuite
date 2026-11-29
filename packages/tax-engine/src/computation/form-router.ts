import type { TaxCaseInput, TaxComputationOutput, UUID } from '@taxsuite/domain';
import { parseMoney } from '../money';

export type SupportedItrForm = 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4';

export interface ItrFormRouteResult {
  /** Advisory form selection; `UNSUPPORTED` means no Phase-B form fits. */
  formCode: SupportedItrForm | 'UNSUPPORTED';
  /** Human-readable reasons for the final decision. */
  reasons: string[];
  /** Evidence gaps that could change the decision once confirmed. */
  missingEvidence: string[];
  /** Forms still eligible after applying the rules. */
  eligibleForms: SupportedItrForm[];
}

interface FormEligibility {
  itr1: boolean;
  itr2: boolean;
  itr3: boolean;
  itr4: boolean;
  reasons: string[];
  missingEvidence: string[];
}

const ITR_1_TOTAL_INCOME_LIMIT = parseMoney('5000000');
const ITR_4_TOTAL_INCOME_LIMIT = parseMoney('5000000');
const ITR_1_AGRICULTURAL_INCOME_LIMIT = parseMoney('5000');

function incomeHeadTotal(input: TaxCaseInput, headCode: string): ReturnType<typeof parseMoney> {
  return input.incomeItems
    .filter((item) => item.headCode === headCode)
    .reduce(
      (sum, item) => sum.plus(parseMoney(item.taxableAmount ?? item.grossAmount)),
      parseMoney('0'),
    );
}

function hasForeignIndicator(input: TaxCaseInput): boolean {
  return (
    input.incomeItems.some((item) => item.foreignCurrency !== undefined) ||
    input.facts.some((fact) => fact.factCode.startsWith('FOREIGN_'))
  );
}

function hasHousePropertyLoss(detail: TaxComputationOutput['selectedRegimeDetail']): boolean {
  if (!detail) return false;
  const hp = detail.houseProperty;
  return (
    !parseMoney(hp.lossCarriedForward).isZero() ||
    !parseMoney(hp.lossSetOffAgainstOtherHeads).isZero() ||
    (hp.broughtForward?.length ?? 0) > 0
  );
}

function propertyCount(detail: TaxComputationOutput['selectedRegimeDetail']): number {
  return detail?.houseProperty.properties.length ?? 0;
}

function hasPresumptiveIncome(detail: TaxComputationOutput['selectedRegimeDetail']): boolean {
  return (detail?.presumptive.lines.length ?? 0) > 0;
}

function hasNonPresumptiveBusiness(
  input: TaxCaseInput,
  detail: TaxComputationOutput['selectedRegimeDetail'],
): boolean {
  const hasPresumptive = hasPresumptiveIncome(detail);
  return (
    input.incomeItems.some((item) => item.headCode === 'BUSINESS_PROFESSION') && !hasPresumptive
  );
}

function parseTotalIncome(computation: TaxComputationOutput): ReturnType<typeof parseMoney> {
  return parseMoney(computation.totalIncome);
}

/**
 * Advisory ITR form router for Phase B.
 *
 * The router is deliberately conservative: any fact that would require a schedule
 * not supported by ITR-1 removes ITR-1 from eligibility, and any unsupported
 * combination returns `UNSUPPORTED` with reasons. It does **not** auto-select the
 * return form for filing; the preparer confirms `case.itrFormCode` separately.
 *
 * Framework: Income-tax Act, 1961; FY 2025-26 / AY 2026-27.
 */
export function routeItrForm(
  input: TaxCaseInput,
  computation: TaxComputationOutput,
): ItrFormRouteResult {
  const state: FormEligibility = {
    itr1: true,
    itr2: true,
    itr3: false,
    itr4: true,
    reasons: [],
    missingEvidence: [],
  };

  if (input.case.taxPeriod.framework !== 'ACT_1961') {
    state.itr1 = false;
    state.itr2 = false;
    state.itr4 = false;
    state.reasons.push('Phase-B routing supports only the Income-tax Act, 1961');
    return finalize(state);
  }

  const totalIncome = parseTotalIncome(computation);

  if (hasForeignIndicator(input)) {
    state.itr1 = false;
    state.itr2 = false;
    state.itr4 = false;
    state.reasons.push('Foreign income/assets are outside Phase-B scope');
    return finalize(state);
  }

  if (hasNonPresumptiveBusiness(input, computation.selectedRegimeDetail)) {
    state.itr1 = false;
    state.itr2 = false;
    state.itr4 = false;
    const onRegularBooks = input.incomeItems.some(
      (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] === 'BOOKS',
    );
    if (onRegularBooks) {
      state.itr3 = true;
      state.reasons.push(
        'Business income on regular books of account is reported in ITR-3 (balance sheet and profit and loss account)',
      );
    } else {
      state.reasons.push('Regular business/professional income requires ITR-3 or audit forms');
    }
    return finalize(state);
  }

  if (input.capitalTransactions.length > 0) {
    state.itr1 = false;
    state.itr4 = false;
    state.reasons.push('Capital gains require ITR-2');
  }

  const properties = propertyCount(computation.selectedRegimeDetail);
  if (properties > 1) {
    state.itr1 = false;
    state.itr4 = false;
    state.reasons.push(`More than one house property (${properties}) requires ITR-2`);
  }

  if (hasHousePropertyLoss(computation.selectedRegimeDetail)) {
    state.itr1 = false;
    state.itr4 = false;
    state.reasons.push('House-property loss set-off or carry-forward requires ITR-2');
  }

  const agriculturalIncome = incomeHeadTotal(input, 'AGRICULTURAL');
  if (agriculturalIncome.greaterThan(ITR_1_AGRICULTURAL_INCOME_LIMIT)) {
    state.itr1 = false;
    state.reasons.push('Agricultural income above ITR-1 threshold requires ITR-2');
  }

  const specialRateIncome = incomeHeadTotal(input, 'SPECIAL_RATE');
  if (!specialRateIncome.isZero()) {
    state.itr1 = false;
    state.itr4 = false;
    state.reasons.push('Special-rate income is not reportable in ITR-1/ITR-4');
  }

  if (totalIncome.greaterThan(ITR_1_TOTAL_INCOME_LIMIT)) {
    state.itr1 = false;
    state.reasons.push('Total income exceeds ITR-1 limit of Rs 50 lakh');
  }

  if (totalIncome.greaterThan(ITR_4_TOTAL_INCOME_LIMIT)) {
    state.itr4 = false;
    state.reasons.push('Total income exceeds ITR-4 limit of Rs 50 lakh');
  }

  const presumptive = hasPresumptiveIncome(computation.selectedRegimeDetail);
  if (presumptive) {
    state.itr1 = false;
    state.itr2 = false;
    state.reasons.push('Presumptive income makes ITR-4 the relevant candidate');
  } else {
    state.itr4 = false;
    state.reasons.push('No presumptive income; ITR-4 is not eligible');
  }

  // Residential status is not modelled on TaxCaseInput directly; it is a fact.
  // If no confirmed residential status exists, flag it as missing evidence.
  const residentialStatus = input.facts.find(
    (fact) =>
      fact.factCode === 'RESIDENTIAL_STATUS' || fact.factCode === 'PREFILL.RESIDENTIAL_STATUS',
  );
  if (!residentialStatus || residentialStatus.status !== 'CONFIRMED') {
    state.missingEvidence.push('Confirmed residential status (resident/non-resident)');
  }

  return finalize(state);
}

function finalize(state: FormEligibility): ItrFormRouteResult {
  const eligible: SupportedItrForm[] = [];
  if (state.itr1) eligible.push('ITR-1');
  if (state.itr2) eligible.push('ITR-2');
  if (state.itr3) eligible.push('ITR-3');
  if (state.itr4) eligible.push('ITR-4');

  const priority: SupportedItrForm[] = ['ITR-1', 'ITR-2', 'ITR-3', 'ITR-4'];
  const selected = eligible.find((form) => priority.includes(form));

  if (selected) {
    state.reasons.unshift(`Selected ${selected} as the simplest eligible form`);
  } else {
    state.reasons.unshift('No Phase-B form is eligible');
  }

  return {
    formCode: selected ?? 'UNSUPPORTED',
    reasons: state.reasons,
    missingEvidence: state.missingEvidence,
    eligibleForms: eligible,
  };
}

// Keep exports tree-shakeable and explicit.
export type { UUID };

import type { components } from '@taxsuite/api-client';

type InterestSummary = components['schemas']['TaxComputationOutput']['interest'];
type InterestComponent = components['schemas']['InterestComponent'];
type InterestStatus = InterestSummary['status'];

export interface InterestComponentView {
  code: string;
  label: string;
  status: string;
  amount: string | null;
  detail: string;
}

export interface InterestSummaryView {
  status: InterestStatus | 'LEGACY' | 'UNKNOWN';
  total: string | null;
  totalLabel: string;
  components: InterestComponentView[];
}

const NOT_COMPUTED_LABEL: Record<Exclude<InterestStatus, 'COMPUTED'>, string> = {
  MISSING_RULE: 'Not computed — no effective released interest instruction',
  MISSING_FACTS: 'Not computed — required dates or payment facts are missing',
  NOT_COMPUTED: 'Not computed',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStatus(value: unknown): value is InterestStatus {
  return (
    value === 'COMPUTED' ||
    value === 'MISSING_RULE' ||
    value === 'MISSING_FACTS' ||
    value === 'NOT_COMPUTED'
  );
}

function componentView(component: InterestComponent): InterestComponentView {
  const computed = component.status === 'COMPUTED' || component.status === 'COMPUTED_ZERO';
  return {
    code: component.code,
    label: component.label,
    status: component.status,
    amount: computed ? (component.amount ?? null) : null,
    detail:
      component.status === 'COMPUTED_ZERO'
        ? 'computed zero'
        : computed
          ? 'computed'
          : `not computed (${component.status})`,
  };
}

/**
 * Reads a stored interest snapshot for display. Runs persisted before the
 * structured contract carry only a decimal map; they are shown as a labelled
 * historical value instead of being coerced into zero.
 */
export function describeInterest(raw: InterestSummary | unknown): InterestSummaryView {
  if (!isRecord(raw)) {
    return {
      status: 'UNKNOWN',
      total: null,
      totalLabel: 'Interest summary unavailable',
      components: [],
    };
  }

  if (isStatus(raw.status) && Array.isArray(raw.components)) {
    const status = raw.status;
    const components = (raw.components as InterestComponent[]).map(componentView);
    const total = typeof raw.total === 'string' ? raw.total : null;
    return {
      status,
      total,
      totalLabel:
        status === 'COMPUTED'
          ? (total ?? 'Computed; total not recorded')
          : NOT_COMPUTED_LABEL[status],
      components,
    };
  }

  const legacy = Object.entries(raw).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (legacy.length > 0) {
    return {
      status: 'LEGACY',
      total: null,
      totalLabel: `Historical format: ${legacy
        .map(([code, amount]) => `${code}: ${amount}`)
        .join(' · ')}`,
      components: [],
    };
  }

  return {
    status: 'UNKNOWN',
    total: null,
    totalLabel: 'Interest summary unavailable',
    components: [],
  };
}

/**
 * Pure view logic for the Practice Ops drawer. No amounts are derived with
 * IEEE-754 floats: decimal-string sums use BigInt paise arithmetic (R6).
 */

export type OpsTabId = 'billing' | 'registers' | 'governance' | 'advtax' | 'client-link';

export interface OpsTab {
  id: OpsTabId;
  label: string;
  /** When set, the tab renders disabled with this reason; nothing is mocked. */
  disabledReason: string | null;
}

export const OPS_TABS: readonly OpsTab[] = Object.freeze([
  { id: 'billing', label: 'Billing & Fees', disabledReason: null },
  { id: 'registers', label: 'Registers', disabledReason: null },
  { id: 'governance', label: 'Governance', disabledReason: null },
  {
    id: 'advtax',
    label: 'Advance Tax Q1–Q4',
    disabledReason:
      'Installment percentages and shortfall are statutory (ss.208–211, 234C) and need a cited legal source and CA review (R1/R2). LEGAL_SOURCE_REQUIRED.',
  },
  {
    id: 'client-link',
    label: 'Client doc-request link',
    disabledReason:
      'A zero-login outward-facing upload link needs an approved integration and owner authorisation (R14/R15). Not built.',
  },
]);

/** Exact sum of non-negative decimal strings with at most 2 decimals; returns a 2-decimal string. */
export function sumAmounts(values: readonly string[]): string {
  let total = 0n;
  for (const value of values) {
    if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(value)) continue;
    const [whole = '0', fraction = ''] = value.split('.');
    total += BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  }
  const whole = total / 100n;
  const fraction = (total % 100n).toString().padStart(2, '0');
  return `${whole}.${fraction}`;
}

export type BillingTone = 'ok' | 'amb' | 'bad' | 'none';

export function billingStatusTone(status: string): BillingTone {
  switch (status) {
    case 'COLLECTED':
      return 'ok';
    case 'WRITTEN_OFF':
      return 'bad';
    case 'BILLED':
    case 'PARTIALLY_COLLECTED':
      return 'amb';
    default:
      return 'none';
  }
}

export function billingStatusLabel(status: string): string {
  return status.replaceAll('_', ' ').toLowerCase();
}

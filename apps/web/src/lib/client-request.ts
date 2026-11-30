import type { MissingItemReport } from './itr-rollforward';

/**
 * Plain-language request list for the client, built from the prior-year comparison (item 19).
 * It only lists what is unresolved, each with the internal reason kept apart from the client's
 * words, and it is text to review and copy: nothing here is sent anywhere, and the client text
 * never carries the internal reason, the case number or a tax figure the preparer has not seen.
 */
export interface ClientRequestRow {
  /** What the client reads. */
  ask: string;
  /** Why the preparer is asking; shown to the preparer, never copied into the message. */
  reason: string;
}

export interface ClientRequest {
  rows: ClientRequestRow[];
  /** The text to copy; empty when nothing is outstanding. */
  message: string;
}

const ASK: Record<string, (label: string) => string> = {
  INCOME_HEAD: (label) =>
    `Please send the documents for your ${label.toLowerCase()} this year, or tell us if it has stopped.`,
  OTHER_SOURCE: (label) =>
    `Please send the statement or certificate for ${label.toLowerCase()} this year, or tell us if you no longer have it.`,
  DEDUCTION: (label) =>
    `Please send the proof for ${label} this year, or tell us if you are not claiming it again.`,
};

export function buildClientRequest(
  report: MissingItemReport | null,
  clientName: string,
): ClientRequest {
  if (!report || report.alerts.length === 0) return { rows: [], message: '' };
  const rows = report.alerts.map((alert) => ({
    ask: (ASK[alert.kind] ?? ASK['DEDUCTION'])?.(alert.label) ?? '',
    reason: `Last year's return (AY ${report.priorAssessmentYear ?? 'unknown'}) showed ${alert.label}${
      alert.priorAmount ? ` of ${alert.priorAmount}` : ''
    }; nothing equivalent is entered for this year.`,
  }));
  const message = [
    `Dear ${clientName},`,
    '',
    'To prepare your return we still need the following:',
    ...rows.map((row, index) => `${index + 1}. ${row.ask}`),
    '',
    'Thank you.',
  ].join('\n');
  return { rows, message };
}

import type { components } from '@taxsuite/api-client';
import { apiFetch } from './api';
import { buildCreditSchedulePayload, creditScheduleSchema } from './credit-schedule-schemas';
import { buildOtherSourcePayload, otherSourceFormSchema } from './other-sources-schemas';
import { problemText } from './workbench';

type ReconciliationItem = components['schemas']['ReconciliationItem'];

const API = '/api/v1';
const JSON_HEADERS = { 'content-type': 'application/json' };

export type PostKind = 'SAVINGS_INTEREST' | 'FD_INTEREST' | 'TDS';

const POSTABLE: ReadonlySet<string> = new Set(['SAVINGS_INTEREST', 'FD_INTEREST', 'TDS']);

function strings(item: ReconciliationItem, key: string): string[] {
  const value = item.itemData?.[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

/**
 * Which schedule an item can be posted to, or null. Only interest and TDS are offered: they carry a
 * single amount and no other detail the preparer would still have to supply. Salary needs employer
 * details and stays a decision only. An item is postable when the imported amount is known and the
 * schedule either has nothing yet or exactly one record to update.
 */
export function postKind(item: ReconciliationItem): PostKind | null {
  const category = item.itemData?.['category'];
  if (typeof category !== 'string' || !POSTABLE.has(category)) return null;
  if (item.amountB === null || item.amountB === undefined) return null;
  const entered = strings(item, 'enteredIds');
  // An AIS duplicate cluster posts the interest counted once (amountB). It is offered only for the
  // interest categories, and only when at most one entered row would be replaced.
  const cluster = item.itemData?.['cluster'];
  if (
    item.matchStatus === 'POSSIBLE_DUPLICATE' &&
    cluster !== null &&
    typeof cluster === 'object' &&
    category !== 'TDS'
  ) {
    if (entered.length === 0) return category as PostKind;
    if (entered.length === 1 && item.amountA !== item.amountB) return category as PostKind;
    return null;
  }
  if (item.matchStatus === 'MISSING_A' && entered.length === 0) return category as PostKind;
  if (item.matchStatus === 'MISMATCHED' && entered.length === 1) return category as PostKind;
  return null;
}

async function send(
  url: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  version?: number,
): Promise<string | null> {
  const response = await apiFetch(url, {
    method,
    headers: version === undefined ? JSON_HEADERS : { ...JSON_HEADERS, 'if-match': `"${version}"` },
    body: JSON.stringify(body),
  });
  if (response.ok) return null;
  if (response.status === 412)
    return 'The schedule row changed in another session; nothing was posted.';
  return problemText(response);
}

async function currentVersion(url: string): Promise<number | string> {
  const response = await apiFetch(url);
  if (!response.ok) return problemText(response);
  return ((await response.json()) as { version: number }).version;
}

/**
 * Posts the imported amount of an already-accepted item to the matching schedule, through the same
 * schema-validated, versioned endpoints the schedules use, with the source document linked.
 * Resolves to an error message, or null on success.
 */
export async function postToSchedule(
  caseId: string,
  item: ReconciliationItem,
): Promise<string | null> {
  const kind = postKind(item);
  if (!kind || !item.amountB) return 'This item cannot be posted to a schedule.';
  const amount = item.amountB;
  const documentId = strings(item, 'documentIds')[0] ?? '';
  const enteredId = strings(item, 'enteredIds')[0];
  const reference = `Imported: ${item.sourceBReference}`;
  const subject = String(item.itemData?.['subject'] ?? 'Imported item').slice(0, 120);

  if (kind === 'TDS') {
    const url = `${API}/tax-cases/${caseId}/tax-credits`;
    if (enteredId) {
      const version = await currentVersion(`${url}/${enteredId}`);
      if (typeof version === 'string') return version;
      return send(
        `${url}/${enteredId}`,
        'PATCH',
        { amountClaimed: amount, sourceDocumentId: documentId || null, sourceReference: reference },
        version,
      );
    }
    const checked = creditScheduleSchema.safeParse({
      creditType: 'TDS',
      amountClaimed: amount,
      deductorOrBank: subject,
      challanOrReference: '',
      paymentDate: '',
      sourceDocumentId: documentId,
      sourceReference: reference,
    });
    if (!checked.success) return checked.error.issues[0]?.message ?? 'Value not accepted.';
    return send(url, 'POST', buildCreditSchedulePayload(checked.data));
  }

  const url = `${API}/tax-cases/${caseId}/income-items`;
  if (enteredId) {
    const version = await currentVersion(`${url}/${enteredId}`);
    if (typeof version === 'string') return version;
    return send(
      `${url}/${enteredId}`,
      'PATCH',
      { grossAmount: amount, sourceDocumentId: documentId || null, sourceReference: reference },
      version,
    );
  }
  const checked = otherSourceFormSchema.safeParse({
    category: kind === 'SAVINGS_INTEREST' ? 'SAVINGS_ACCOUNT_INTEREST' : 'FIXED_DEPOSIT_INTEREST',
    sourceName: subject,
    grossAmount: amount,
    accountReference: '',
    accrualDate: '',
    sourceDocumentId: documentId,
    sourceReference: reference,
    description: '',
  });
  if (!checked.success) return checked.error.issues[0]?.message ?? 'Value not accepted.';
  return send(url, 'POST', buildOtherSourcePayload(checked.data));
}

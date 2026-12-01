import type { components } from '@taxsuite/api-client';

type ReconciliationItem = components['schemas']['ReconciliationItem'];

/**
 * The three import sources the workspace accepts. Each reads a TaxSuite import
 * contract, not an official portal layout, and the screen says so.
 */
export const IMPORT_KINDS = [
  {
    documentType: 'AIS',
    label: 'Annual Information Statement (AIS)',
    mimeType: 'application/json',
    extension: '.json',
    contract: 'taxsuite.ais.v1',
  },
  {
    documentType: 'FORM_26AS',
    label: 'Form 26AS tax credit statement',
    mimeType: 'text/csv',
    extension: '.csv',
    contract: 'taxsuite.form26as.v1',
  },
  {
    documentType: 'TAXPAYER_PREFILL',
    label: 'Taxpayer prefill',
    mimeType: 'application/json',
    extension: '.json',
    contract: 'taxsuite.prefill.v1',
  },
] as const;

export const RAW_IMPORT_KINDS = [
  {
    documentType: 'AIS_RAW',
    label: 'AIS portal JSON (candidate layout)',
    mimeType: 'application/json',
    extension: '.json',
    contract: 'taxsuite.raw.ais.json.itrwala.v1-candidate',
  },
  {
    documentType: 'FORM_26AS_RAW',
    label: 'Form 26AS portal text (candidate layout)',
    mimeType: 'text/plain',
    extension: '.txt',
    contract: 'taxsuite.raw.form26as.text.itrwala.v1-candidate',
  },
  {
    documentType: 'TAXPAYER_PREFILL_RAW',
    label: 'Taxpayer prefill portal JSON (candidate layout)',
    mimeType: 'application/json',
    extension: '.json',
    contract: 'taxsuite.raw.prefill.json.v1-candidate',
  },
] as const;

export type ImportKind = (typeof IMPORT_KINDS)[number] | (typeof RAW_IMPORT_KINDS)[number];

export function importKind(documentType: string): ImportKind | undefined {
  return [...IMPORT_KINDS, ...RAW_IMPORT_KINDS].find((kind) => kind.documentType === documentType);
}

export function isImportDocument(documentType: string): boolean {
  return importKind(documentType) !== undefined;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Why a file cannot be offered for import, or null when it can. */
export function fileProblem(
  kind: ImportKind,
  file: { name: string; size: number } | null,
): string | null {
  if (!file) return 'Choose a file to import.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > 10 * 1024 * 1024) return 'The file is larger than 10 MB.';
  if (!file.name.toLowerCase().endsWith(kind.extension)) {
    return `A ${kind.label} import must be a ${kind.extension} file.`;
  }
  return null;
}

export const CATEGORY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  SALARY: 'Salary',
  SAVINGS_INTEREST: 'Savings account interest',
  FD_INTEREST: 'Fixed deposit interest',
  TDS: 'TDS',
  PREFILL: 'Taxpayer prefill',
});
export const CATEGORY_ORDER = [
  'SALARY',
  'SAVINGS_INTEREST',
  'FD_INTEREST',
  'TDS',
  'PREFILL',
] as const;

export const STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  MATCHED: 'Matched',
  MISMATCHED: 'Difference',
  MISSING_A: 'Not entered',
  MISSING_B: 'Not in imports',
  POSSIBLE_DUPLICATE: 'Possible duplicate',
  NEEDS_REVIEW: 'Needs review',
});

export const RESOLUTION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  ACCEPTED: 'Accepted',
  CORRECTED: 'Corrected',
  REJECTED: 'Rejected',
  ESCALATED: 'Escalated',
  WAIVED: 'Waived',
});

export function categoryOf(item: ReconciliationItem): string {
  const category = item.itemData?.['category'];
  return typeof category === 'string' ? category : 'OTHER';
}

export function subjectOf(item: ReconciliationItem): string {
  const subject = item.itemData?.['subject'];
  return typeof subject === 'string' ? subject : (item.explanation ?? item.id);
}

/** An item can take a decision while it is a difference and not yet settled. */
export function isDecidable(item: ReconciliationItem): boolean {
  return (
    item.matchStatus !== 'MATCHED' &&
    (item.resolutionCode === null || item.resolutionCode === 'ESCALATED')
  );
}

export const AIS_FEEDBACK_TAG = '[AIS_FEEDBACK] ';

export interface DuplicateClusterInfo {
  kind: 'TDS_194A_SFT_OVERLAP' | 'JOINT_HOLDER_SFT';
  payerName: string;
  amount: string;
  countedWithoutMerge: string;
  sftCount: number;
  tdsCount: number;
}

/** The AIS duplicate cluster behind an item, or null for an ordinary item. */
export function clusterOf(item: ReconciliationItem): DuplicateClusterInfo | null {
  const raw = item.itemData?.['cluster'];
  if (raw === null || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const kind = value['kind'];
  if (kind !== 'TDS_194A_SFT_OVERLAP' && kind !== 'JOINT_HOLDER_SFT') return null;
  const count = (key: string) => (Array.isArray(value[key]) ? (value[key] as unknown[]).length : 0);
  return {
    kind,
    payerName: String(value['payerName'] ?? ''),
    amount: String(value['amount'] ?? ''),
    countedWithoutMerge: String(value['countedWithoutMerge'] ?? ''),
    sftCount: count('sftFactIds'),
    tdsCount: count('tdsFactIds'),
  };
}

/** True when the preparer marked the item for AIS feedback. A record only: nothing is sent to the portal. */
export function isAisFeedbackMarked(item: ReconciliationItem): boolean {
  return (
    item.resolutionCode === 'ESCALATED' && (item.resolutionNote ?? '').startsWith(AIS_FEEDBACK_TAG)
  );
}

export function correctableField(
  item: ReconciliationItem,
): { factId: string; field: string } | null {
  const value = item.itemData?.['correctable'];
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record['factId'] === 'string' && typeof record['field'] === 'string') {
      return { factId: record['factId'], field: record['field'] };
    }
  }
  return null;
}

export function linkedCounts(item: ReconciliationItem): { imported: number; entered: number } {
  const count = (key: string) => {
    const value = item.itemData?.[key];
    return Array.isArray(value) ? value.length : 0;
  };
  return { imported: count('factIds'), entered: count('enteredIds') };
}

export interface QueueGroup {
  category: string;
  label: string;
  items: ReconciliationItem[];
  open: number;
}

/** Groups items by category in a fixed order; a category with no items is left out. */
export function groupQueue(items: readonly ReconciliationItem[], openOnly: boolean): QueueGroup[] {
  const visible = openOnly ? items.filter(isDecidable) : [...items];
  const categories = [
    ...CATEGORY_ORDER,
    ...new Set(
      visible
        .map(categoryOf)
        .filter((value) => !(CATEGORY_ORDER as readonly string[]).includes(value)),
    ),
  ];
  return categories
    .map((category) => {
      const inCategory = visible.filter((item) => categoryOf(item) === category);
      return {
        category,
        label: CATEGORY_LABELS[category] ?? category,
        items: inCategory,
        open: inCategory.filter(isDecidable).length,
      };
    })
    .filter((group) => group.items.length > 0);
}

export function queueTotals(items: readonly ReconciliationItem[]): {
  total: number;
  matched: number;
  open: number;
  decided: number;
} {
  const open = items.filter(isDecidable).length;
  const matched = items.filter((item) => item.matchStatus === 'MATCHED').length;
  return { total: items.length, matched, open, decided: items.length - matched - open };
}

export function noteError(note: string): string | null {
  const length = note.trim().length;
  if (length < 5) return 'Give a reason of at least 5 characters.';
  if (length > 2000) return 'Keep the reason to 2000 characters or fewer.';
  return null;
}

export function correctedValueError(value: string): string | null {
  return /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(value.trim())
    ? null
    : 'Enter the corrected amount as a number with up to two decimals.';
}

/** What the imported values will do, in the words the preparer sees. */
export const DECISION_HELP: Readonly<Record<string, string>> = Object.freeze({
  ACCEPT_POST:
    'Confirms the imported record(s) as tax facts and enters the imported amount in the schedule, linked to its source document. Anything already entered is replaced by the imported amount.',
  ACCEPT:
    'Confirms the imported record(s) as tax facts only. The entered schedule is not changed; edit it yourself if it is wrong.',
  CORRECT:
    'Confirms the imported record with the corrected amount you enter. The entered schedule is not changed.',
  REJECT:
    'Refuses the imported record(s); nothing is confirmed. The entered schedule is not changed.',
  ESCALATE: 'Leaves the imported record(s) as proposals and flags the item for follow-up.',
  MERGE:
    'Merges the duplicate so the interest is counted once: the first interest record is confirmed and its repeats are rejected. The tax-deducted (TDS) records are not touched and keep their own credit. The entered schedule is not changed.',
  MERGE_POST:
    'Merges the duplicate (interest counted once) and enters that amount in the schedule, linked to its source document. Anything already entered is replaced by it.',
  MARK_AIS_FEEDBACK:
    'Records that this AIS line should be raised as feedback on the income-tax portal. Nothing is sent to the portal; submit the feedback there yourself. The imported records stay proposals.',
});

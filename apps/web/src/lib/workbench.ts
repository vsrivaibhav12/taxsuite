/**
 * Presentation-only helpers for the workbench screens. They translate API
 * codes into labels and never compute tax amounts or legal outcomes.
 */

const FRAMEWORKS: Readonly<Record<string, string>> = Object.freeze({
  ACT_1961: 'Income-tax Act, 1961',
  ACT_2025: 'Income-tax Act, 2025',
});

const CASE_STATUSES: Readonly<Record<string, string>> = Object.freeze({
  DRAFT: 'Draft',
  COLLECTING: 'Collecting',
  PROCESSING: 'Processing',
  CLARIFICATION: 'Clarification',
  READY_FOR_REVIEW: 'Ready for review',
  UNDER_REVIEW: 'Under review',
  APPROVED: 'Approved',
  RETURN_PREPARED: 'Return prepared',
  FILED: 'Filed',
  CLOSED: 'Closed',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
});

const CASE_PURPOSES: Readonly<Record<string, string>> = Object.freeze({
  ORIGINAL: 'Original',
  BELATED: 'Belated',
  REVISED: 'Revised',
  UPDATED: 'Updated',
  RECTIFICATION: 'Rectification',
  REASSESSMENT: 'Reassessment',
  OTHER: 'Other',
});

const ACTIVE_STATUSES = new Set(['DRAFT', 'COLLECTING', 'PROCESSING', 'CLARIFICATION']);
const REVIEW_STATUSES = new Set(['READY_FOR_REVIEW', 'UNDER_REVIEW']);
const DONE_STATUSES = new Set(['APPROVED', 'RETURN_PREPARED', 'FILED', 'CLOSED']);
const HELD_STATUSES = new Set(['ON_HOLD', 'CANCELLED']);

export function shortId(id: string): string {
  return id.length <= 12 ? id : `${id.slice(0, 8)}…`;
}

export function caseLabel(caseReference: string | null | undefined, caseId: string): string {
  return caseReference && caseReference.trim() !== '' ? caseReference : `Case ${shortId(caseId)}`;
}

export function frameworkLabel(framework: string | null | undefined): string {
  if (!framework) return 'Unknown framework';
  return FRAMEWORKS[framework] ?? framework;
}

export function caseStatusLabel(status: string): string {
  return CASE_STATUSES[status] ?? status;
}

export function caseStatusClass(status: string): string {
  if (ACTIVE_STATUSES.has(status)) return 'state-info';
  if (REVIEW_STATUSES.has(status)) return 'state-warning';
  if (DONE_STATUSES.has(status)) return 'state-accepted';
  if (HELD_STATUSES.has(status)) return 'state-blocker';
  return '';
}

export function purposeLabel(purpose: string): string {
  return CASE_PURPOSES[purpose] ?? purpose;
}

export interface AssignmentView {
  assignedPreparerId: string | null;
  assignedReviewerId: string | null;
}

/** How the signed-in user is attached to a case, or that they are not attached. */
export function assignmentRoleLabel(userId: string | null, view: AssignmentView): string {
  if (!userId) return 'Unknown';
  const preparer = view.assignedPreparerId === userId;
  const reviewer = view.assignedReviewerId === userId;
  if (preparer && reviewer) return 'Preparer and reviewer';
  if (preparer) return 'Preparer';
  if (reviewer) return 'Reviewer';
  return 'Not assigned';
}

export interface TaxPeriodView {
  periodCode: string;
  assessmentYearLabel?: string | null;
  taxYearLabel?: string | null;
  framework: string;
}

export function periodLabel(period: TaxPeriodView): string {
  const label =
    period.assessmentYearLabel ?? period.taxYearLabel ?? frameworkLabel(period.framework);
  return `${period.periodCode} · ${label}`;
}

/** Human summary of the reconciliation outcome recorded by the server. */
export function reconciliationSummaryText(summary: Record<string, unknown> | null): string {
  if (!summary) return 'No summary recorded';
  const parts: string[] = [];
  const count = summary.itemCount;
  if (typeof count === 'number') parts.push(`${count} item${count === 1 ? '' : 's'}`);
  const matched = summary.matched;
  if (typeof matched === 'number') parts.push(`${matched} matched`);
  const mismatches = summary.mismatches;
  if (typeof mismatches === 'number') parts.push(`${mismatches} mismatched`);
  return parts.length > 0 ? parts.join(' · ') : 'Summary recorded';
}

export function dueDateLabel(dueDate: string | null | undefined): string {
  return dueDate && dueDate.trim() !== '' ? dueDate : 'No due date';
}

/** Renders an API timestamp without locale or timezone drift. */
export function utcTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.exec(value);
  return match ? `${value.slice(0, 16).replace('T', ' ')} UTC` : value;
}

export function factValueText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export async function problemText(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string; code?: string };
    return body.detail ?? body.code ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}

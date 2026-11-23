/**
 * The forward workflow step a preparer can take from each case status. This is
 * navigation only: the server owns the transition map and the submit-for-review
 * guard, and refuses anything this table offers that is not currently allowed.
 */
export interface ProgressStep {
  target: string;
  label: string;
  hint: string;
}

const NEXT_STEP: Readonly<Record<string, ProgressStep>> = Object.freeze({
  DRAFT: {
    target: 'COLLECTING',
    label: 'Start collecting information',
    hint: 'Marks the case as in preparation.',
  },
  COLLECTING: {
    target: 'PROCESSING',
    label: 'Mark information collected',
    hint: 'Move on to snapshot, preview and checks.',
  },
  CLARIFICATION: {
    target: 'COLLECTING',
    label: 'Resume collecting',
    hint: 'The open query is answered; return to preparation.',
  },
  PROCESSING: {
    target: 'READY_FOR_REVIEW',
    label: 'Submit for review',
    hint: 'Needs an input snapshot. The assigned reviewer then sees the case in their queue.',
  },
});

export function nextProgressStep(status: string): ProgressStep | null {
  return NEXT_STEP[status] ?? null;
}

const WAITING: Readonly<Record<string, string>> = Object.freeze({
  READY_FOR_REVIEW: 'Submitted. Waiting for the reviewer to start the review.',
  UNDER_REVIEW: 'A reviewer is reviewing this case.',
  ON_HOLD: 'The case is on hold.',
  APPROVED: 'Approved. The case is locked.',
  RETURN_PREPARED: 'Return prepared. The case is locked.',
  FILED: 'Filed. The case is locked.',
  CLOSED: 'Closed. The case is locked.',
  CANCELLED: 'Cancelled. The case is locked.',
});

export function waitingMessage(status: string): string | null {
  return WAITING[status] ?? null;
}

import type { components } from '@taxsuite/api-client';

type TaxCase = components['schemas']['TaxCase'];

/**
 * Exception-first triage (item 17): answers "what needs action next?" from the case list alone.
 * It groups by case status and due date only. Document gaps, open mismatches and readiness are
 * per-case reads, so they are opened from the workspace rather than guessed here. Pure and
 * read-only; it changes nothing and never approves anything (R13, R14).
 */
export type TriageLane =
  'OVERDUE' | 'NEEDS_INPUT' | 'IN_REVIEW' | 'READY_TO_FILE' | 'PROCESSING' | 'ON_HOLD';

export const TRIAGE_LANE_LABELS: Readonly<Record<TriageLane, string>> = Object.freeze({
  OVERDUE: 'Past due date',
  NEEDS_INPUT: 'Needs documents or answers',
  IN_REVIEW: 'Waiting for review',
  READY_TO_FILE: 'Approved, ready to file',
  PROCESSING: 'Being processed',
  ON_HOLD: 'On hold',
});

/** Lane order is urgency order. */
export const TRIAGE_LANE_ORDER: readonly TriageLane[] = [
  'OVERDUE',
  'IN_REVIEW',
  'NEEDS_INPUT',
  'READY_TO_FILE',
  'PROCESSING',
  'ON_HOLD',
];

const NEEDS_INPUT = new Set(['DRAFT', 'COLLECTING', 'CLARIFICATION']);
const IN_REVIEW = new Set(['READY_FOR_REVIEW', 'UNDER_REVIEW']);
const READY_TO_FILE = new Set(['APPROVED', 'RETURN_PREPARED']);
const FINISHED = new Set(['FILED', 'CLOSED', 'CANCELLED']);

export function laneFor(item: TaxCase, today: string): TriageLane | null {
  if (FINISHED.has(item.status)) return null;
  if (item.status === 'ON_HOLD') return 'ON_HOLD';
  if (item.dueDate && item.dueDate < today) return 'OVERDUE';
  if (IN_REVIEW.has(item.status)) return 'IN_REVIEW';
  if (NEEDS_INPUT.has(item.status)) return 'NEEDS_INPUT';
  if (READY_TO_FILE.has(item.status)) return 'READY_TO_FILE';
  if (item.status === 'PROCESSING') return 'PROCESSING';
  return null;
}

export type TriageGroups = Record<TriageLane, TaxCase[]>;

/** Earliest due date first; cases without a due date last, then by case id for a stable order. */
function byUrgency(a: TaxCase, b: TaxCase): number {
  const left = a.dueDate ?? '9999-12-31';
  const right = b.dueDate ?? '9999-12-31';
  return left === right ? a.id.localeCompare(b.id) : left.localeCompare(right);
}

export function triage(cases: readonly TaxCase[], today: string): TriageGroups {
  const groups: TriageGroups = {
    OVERDUE: [],
    NEEDS_INPUT: [],
    IN_REVIEW: [],
    READY_TO_FILE: [],
    PROCESSING: [],
    ON_HOLD: [],
  };
  for (const item of cases) {
    const lane = laneFor(item, today);
    if (lane) groups[lane].push(item);
  }
  for (const lane of TRIAGE_LANE_ORDER) groups[lane].sort(byUrgency);
  return groups;
}

/**
 * The review queue in the order a reviewer works it: every case a reviewer could act on, urgent
 * first, whatever lane triage shows it in. A case the user prepared themselves is skipped so the
 * queue never walks a reviewer into their own work (maker-checker).
 */
export function reviewQueue(cases: readonly TaxCase[], userId: string | null): TaxCase[] {
  return cases
    .filter((item) => IN_REVIEW.has(item.status))
    .filter((item) => !userId || item.assignedPreparerId !== userId)
    .sort(byUrgency);
}

/** The case after `currentId` in the queue, wrapping to none at the end. */
export function nextInQueue(queue: readonly TaxCase[], currentId: string): TaxCase | null {
  const index = queue.findIndex((item) => item.id === currentId);
  return index >= 0 ? (queue[index + 1] ?? null) : (queue[0] ?? null);
}

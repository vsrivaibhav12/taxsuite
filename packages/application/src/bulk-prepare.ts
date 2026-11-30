/**
 * Bulk preparation runner (item 20). It applies one read-only preparation step to a batch of
 * cases, isolating failures so one blocked case never stops the others, and sorts the results
 * into completed, blocked and review-required. It never approves, files or overrides a blocker:
 * a step that needs a human decision reports REVIEW_REQUIRED and stops there (R11, R13, R14).
 *
 * Each case is evaluated on its own, so each result carries that case's own snapshot, release
 * and output hashes as reported by the step. The runner itself reads no clock, so it is
 * deterministic for deterministic steps; concurrency only affects wall time, never results, and
 * results are always returned in input order.
 */
export type BulkOutcome = 'COMPLETED' | 'BLOCKED' | 'REVIEW_REQUIRED';

export interface BulkStepResult {
  outcome: BulkOutcome;
  /** Why the case is blocked or needs review, in words a preparer can act on. */
  reasons: string[];
  /** Immutable evidence for this case: snapshot, release and output hashes, package id, etc. */
  evidence?: Readonly<Record<string, string>>;
}

export interface BulkCaseResult extends BulkStepResult {
  caseId: string;
  /** True when the step itself threw; the batch carried on. */
  failed: boolean;
}

export interface BulkReport {
  total: number;
  completed: BulkCaseResult[];
  blocked: BulkCaseResult[];
  reviewRequired: BulkCaseResult[];
  /** Every case, in the order given. */
  results: BulkCaseResult[];
}

export const BULK_MAX_CASES = 200;

export async function runBulk(
  caseIds: readonly string[],
  step: (caseId: string) => Promise<BulkStepResult>,
  options: { concurrency?: number } = {},
): Promise<BulkReport> {
  const unique = [...new Set(caseIds)];
  if (unique.length > BULK_MAX_CASES) {
    throw new Error(`A batch holds at most ${BULK_MAX_CASES} cases; ${unique.length} were given.`);
  }
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 16));
  const results = new Array<BulkCaseResult>(unique.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < unique.length) {
      const index = next;
      next += 1;
      const caseId = unique[index] as string;
      try {
        const result = await step(caseId);
        results[index] = { ...result, caseId, failed: false };
      } catch (error) {
        // A throwing step is a blocked case, never a completed one and never a stopped batch.
        results[index] = {
          caseId,
          outcome: 'BLOCKED',
          failed: true,
          reasons: [`The step failed: ${error instanceof Error ? error.message : String(error)}`],
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));

  return {
    total: unique.length,
    completed: results.filter((result) => result.outcome === 'COMPLETED'),
    blocked: results.filter((result) => result.outcome === 'BLOCKED'),
    reviewRequired: results.filter((result) => result.outcome === 'REVIEW_REQUIRED'),
    results,
  };
}

/**
 * Maps a readiness result to a bulk outcome. A case is COMPLETED only when nothing blocks it and
 * nothing awaits a person; a case awaiting its reviewer is REVIEW_REQUIRED, never auto-approved.
 */
export function outcomeFromReadiness(args: {
  blockingItems: readonly string[];
  awaitingReviewItems: readonly string[];
}): BulkStepResult {
  if (args.blockingItems.length > 0)
    return { outcome: 'BLOCKED', reasons: [...args.blockingItems] };
  if (args.awaitingReviewItems.length > 0) {
    return { outcome: 'REVIEW_REQUIRED', reasons: [...args.awaitingReviewItems] };
  }
  return { outcome: 'COMPLETED', reasons: [] };
}

/**
 * Turns one case's stored readiness into a bulk result. Items that block, and a snapshot that is
 * missing or stale, make the case BLOCKED; items awaiting a reviewer make it REVIEW_REQUIRED; the
 * case is COMPLETED only when neither applies. Evidence carries that case's own snapshot hash and
 * run id, so every result stays tied to its own immutable data.
 */
export function readinessToBulkResult(readiness: {
  items: ReadonlyArray<{ classification: string; title: string; detail: string }>;
  snapshot: { state: string; snapshotSha256: string | null };
  dimensions: { approval: { runId: string | null } };
}): BulkStepResult {
  const blocking = readiness.items
    .filter((item) => item.classification === 'BLOCKING')
    .map((item) => `${item.title}: ${item.detail}`);
  if (readiness.snapshot.state === 'NONE') blocking.push('No confirmed-input snapshot exists yet.');
  if (readiness.snapshot.state === 'STALE') {
    blocking.push('The latest snapshot no longer matches the confirmed inputs.');
  }
  const awaiting = readiness.items
    .filter((item) => item.classification === 'REVIEW_REQUIRED')
    .map((item) => `${item.title}: ${item.detail}`);
  const evidence: Record<string, string> = {};
  if (readiness.snapshot.snapshotSha256)
    evidence['snapshotSha256'] = readiness.snapshot.snapshotSha256;
  if (readiness.dimensions.approval.runId) evidence['runId'] = readiness.dimensions.approval.runId;
  return {
    ...outcomeFromReadiness({ blockingItems: blocking, awaitingReviewItems: awaiting }),
    evidence,
  };
}

import type { UUID } from '@taxsuite/domain';

/**
 * Safe COLLECTING -> PROCESSING advance.
 *
 * A plain edit never advances a case: moving on every edit would skip collecting. The case moves
 * only when the documented condition below holds, and the check runs where that condition can
 * change (an extracted fact reviewed, a tax fact confirmed, a document accepted, rejected or
 * archived, an extraction finishing). It fails safe: an unreadable input, a thrown error or a
 * concurrent edit means "do not advance"; the preparer can always use the manual button.
 *
 * ASSUMPTION (register COLLECT-001): "collection is finished" means every live document has
 * finished extraction, none failed, and no extracted or proposed fact is awaiting review. A case
 * with no documents never auto-advances, because there is no signal that collecting is done.
 */

/** Document statuses that mean extraction is still pending or running. */
export const IN_FLIGHT_DOCUMENT_STATUSES: ReadonlySet<string> = new Set([
  'UPLOAD_PENDING',
  'UPLOADED',
  'QUEUED',
  'PROCESSING',
]);
/** Document statuses that mean processing failed and a person must look. */
export const FAILED_DOCUMENT_STATUSES: ReadonlySet<string> = new Set([
  'FAILED',
  'QUARANTINED',
  'SCAN_FAILED',
]);
/** Documents that no longer take part in collection. */
export const RETIRED_DOCUMENT_STATUSES: ReadonlySet<string> = new Set(['REJECTED', 'ARCHIVED']);
const FAILED_SCAN_STATUSES: ReadonlySet<string> = new Set(['INFECTED', 'FAILED']);

export interface AutoAdvanceFacts {
  caseStatus: string;
  documents: ReadonlyArray<{ status: string; scanStatus: string }>;
  /** Extracted facts still waiting for a preparer decision (review_state PENDING). */
  pendingExtractedFactCount: number;
  /** Tax facts still PROPOSED. */
  proposedTaxFactCount: number;
}

export interface AutoAdvanceDecision {
  advance: boolean;
  /** Stable code for the first reason the case stays in COLLECTING, or ALL_CLEAR. */
  code:
    | 'ALL_CLEAR'
    | 'NOT_COLLECTING'
    | 'NO_DOCUMENTS'
    | 'DOCUMENTS_IN_FLIGHT'
    | 'DOCUMENT_FAILED'
    | 'EXTRACTED_FACTS_PENDING'
    | 'TAX_FACTS_PROPOSED';
  evidence: {
    liveDocuments: number;
    inFlightDocuments: number;
    failedDocuments: number;
    pendingExtractedFacts: number;
    proposedTaxFacts: number;
  };
}

export function evaluateCollectingAdvance(facts: AutoAdvanceFacts): AutoAdvanceDecision {
  const live = facts.documents.filter((doc) => !RETIRED_DOCUMENT_STATUSES.has(doc.status));
  const inFlight = live.filter((doc) => IN_FLIGHT_DOCUMENT_STATUSES.has(doc.status)).length;
  const failed = live.filter(
    (doc) => FAILED_DOCUMENT_STATUSES.has(doc.status) || FAILED_SCAN_STATUSES.has(doc.scanStatus),
  ).length;
  const evidence = {
    liveDocuments: live.length,
    inFlightDocuments: inFlight,
    failedDocuments: failed,
    pendingExtractedFacts: facts.pendingExtractedFactCount,
    proposedTaxFacts: facts.proposedTaxFactCount,
  };
  const stay = (code: AutoAdvanceDecision['code']): AutoAdvanceDecision => ({
    advance: false,
    code,
    evidence,
  });
  if (facts.caseStatus !== 'COLLECTING') return stay('NOT_COLLECTING');
  if (live.length === 0) return stay('NO_DOCUMENTS');
  if (inFlight > 0) return stay('DOCUMENTS_IN_FLIGHT');
  if (failed > 0) return stay('DOCUMENT_FAILED');
  if (
    !Number.isInteger(facts.pendingExtractedFactCount) ||
    facts.pendingExtractedFactCount !== 0
  ) {
    return stay('EXTRACTED_FACTS_PENDING');
  }
  if (!Number.isInteger(facts.proposedTaxFactCount) || facts.proposedTaxFactCount !== 0) {
    return stay('TAX_FACTS_PROPOSED');
  }
  return { advance: true, code: 'ALL_CLEAR', evidence };
}

/**
 * Called after something that can complete collecting (a fact reviewed or confirmed, an extraction
 * finished). Implementations must not throw; the services also ignore a rejection.
 */
export type CaseChangeHook = (
  firmId: UUID,
  caseId: UUID,
  actorId: UUID | null,
  trigger: string,
) => Promise<void>;

/** What the data layer reads to decide, and the one guarded write it makes. */
export interface CaseAutoAdvanceStore {
  /** Reads the facts for one case, or null when the case does not exist in the firm. */
  readFacts(firmId: UUID, caseId: UUID): Promise<AutoAdvanceFacts | null>;
  /**
   * Moves COLLECTING -> PROCESSING only if the case is still COLLECTING (compare-and-set on the
   * status) and writes the audit entry in the same transaction. Returns false when nothing moved.
   */
  advance(input: {
    firmId: UUID;
    caseId: UUID;
    actorId: UUID | null;
    decision: AutoAdvanceDecision;
    trigger: string;
  }): Promise<boolean>;
}

export class CaseAutoAdvanceService {
  constructor(private readonly store: CaseAutoAdvanceStore) {}

  /** Never throws: any failure means the case stays where it is. */
  async check(
    firmId: UUID,
    caseId: UUID,
    actorId: UUID | null,
    trigger: string,
  ): Promise<AutoAdvanceDecision | null> {
    try {
      const facts = await this.store.readFacts(firmId, caseId);
      if (!facts) return null;
      const decision = evaluateCollectingAdvance(facts);
      if (!decision.advance) return decision;
      const moved = await this.store.advance({ firmId, caseId, actorId, decision, trigger });
      return moved ? decision : { ...decision, advance: false, code: 'NOT_COLLECTING' };
    } catch {
      return null;
    }
  }
}

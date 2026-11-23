import type { components } from '@taxsuite/api-client';

/**
 * Readiness is computed by the server (GET /tax-cases/{id}/readiness) from
 * persisted data; this module only labels and links what the server returns.
 */
export type CaseReadiness = components['schemas']['CaseReadiness'];
export type ReadinessItem = components['schemas']['ReadinessItem'];
export type ReadinessSection = components['schemas']['ReadinessSection'];
export type ReadinessState = components['schemas']['ReadinessState'];
export type ReadinessClassification = ReadinessItem['classification'];

export const READINESS_STATE_LABELS: Readonly<Record<ReadinessState, string>> = Object.freeze({
  COMPLETE: 'Ready',
  ACTION_REQUIRED: 'Action required',
  BLOCKED: 'Blocked',
  NOT_STARTED: 'Not started',
});

export const CLASSIFICATION_LABELS: Readonly<Record<ReadinessClassification, string>> =
  Object.freeze({
    BLOCKING: 'Blocking',
    REVIEW_REQUIRED: 'Reviewer decision',
    WARNING: 'Warning',
    INFORMATION: 'Information',
    RESOLVED: 'Resolved',
  });

const SECTION_ANCHORS: Readonly<Record<Exclude<ReadinessSection, 'profile'>, string>> =
  Object.freeze({
    'case-setup': 'case-setup-heading',
    'case-details': 'case-details-heading',
    documents: 'documents-heading',
    facts: 'documents-heading',
    income: 'income-heading',
    deductions: 'deductions-heading',
    credits: 'credits-heading',
    elections: 'elections-heading',
    reconciliations: 'reconciliations-heading',
    runs: 'runs-heading',
    approval: 'approval-heading',
    readiness: 'readiness-heading',
  });

export function sectionHref(
  caseId: string,
  clientId: string,
  section: ReadinessSection,
  targetId?: string,
): string {
  if (section === 'profile') return `/clients/${clientId}/taxpayer-profile`;
  if (section === 'documents' && targetId) return `/review/${targetId}`;
  return `/cases/${caseId}#${SECTION_ANCHORS[section]}`;
}

export function snapshotStateLabel(snapshot: CaseReadiness['snapshot']): string {
  switch (snapshot.state) {
    case 'NONE':
      return 'No snapshot yet';
    case 'CURRENT':
      return `Snapshot v${snapshot.snapshotVersion} is current`;
    case 'STALE':
      return `Snapshot v${snapshot.snapshotVersion} is stale: the inputs have changed`;
    case 'UNVERIFIABLE':
      return `Snapshot v${snapshot.snapshotVersion} cannot be compared with the inputs`;
  }
}

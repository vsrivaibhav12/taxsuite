import { describe, expect, it } from 'vitest';
import {
  PORTAL_ARTIFACT_OPTIONS,
  PORTAL_INGESTION_LABELS,
  isActivePortalRun,
  portalArtifactLabel,
} from './portal-fetch';
import type { PortalFetchRun } from './portal-fetch';

function run(state: PortalFetchRun['state']): PortalFetchRun {
  return {
    id: crypto.randomUUID(),
    caseId: crypto.randomUUID(),
    clientId: crypto.randomUUID(),
    authenticationMode: 'TAXPAYER',
    periodCode: 'FY2025-26',
    assessmentYear: '2026-27',
    financialYear: '2025-26',
    state,
    authorisationReference: 'test-consent',
    requestedBy: crypto.randomUUID(),
    version: 1,
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    updatedAt: new Date().toISOString(),
    artifacts: [],
  };
}

describe('portal fetch presentation', () => {
  it('offers the three primary structured artifacts', () => {
    for (const kind of ['PREFILL_JSON', 'AIS_JSON', 'FORM_26AS_TXT'] as const) {
      expect(PORTAL_ARTIFACT_OPTIONS.some((option) => option.kind === kind)).toBe(true);
      expect(portalArtifactLabel(kind)).not.toBe(kind);
    }
  });

  it('distinguishes unread originals from proposals ready for review', () => {
    expect(PORTAL_INGESTION_LABELS.STORED_UNREAD).toContain('layout not read');
    expect(PORTAL_INGESTION_LABELS.REVIEW_REQUIRED).toContain('Proposals');
  });

  it('polls only active run states', () => {
    expect(isActivePortalRun(run('NEEDS_USER_ACTION'))).toBe(true);
    expect(isActivePortalRun(run('GENERATING'))).toBe(true);
    expect(isActivePortalRun(run('COMPLETED'))).toBe(false);
    expect(isActivePortalRun(run('CANCELLED'))).toBe(false);
  });
});

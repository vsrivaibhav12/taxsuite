import { describe, expect, it } from 'vitest';
import { canvasSectionHref, snapshotStateLabel, type CaseReadiness } from './readiness';

describe('readiness links and labels', () => {
  it('routes the profile to the client page and other sections to canvas anchors', () => {
    expect(canvasSectionHref('k1', 'profile')).toBe('/clients/k1/taxpayer-profile');
    expect(canvasSectionHref('k1', 'income')).toBe('#sheet-salary');
    expect(canvasSectionHref('k1', 'facts')).toBe('#drawer-ais');
    expect(canvasSectionHref('k1', 'documents', 'd1')).toBe('/review/d1');
    expect(canvasSectionHref('k1', 'documents')).toBe('#drawer-ais');
    expect(canvasSectionHref('k1', 'approval')).toBe('#drawer-review');
  });

  it('labels every snapshot state', () => {
    const base = {
      latestSnapshotId: null,
      snapshotSha256: null,
      currentStateSha256: null,
      snapshotStateSha256: null,
    };
    const label = (state: CaseReadiness['snapshot']['state']) =>
      snapshotStateLabel({ ...base, state, snapshotVersion: 3 });
    expect(label('NONE')).toBe('No snapshot yet');
    expect(label('CURRENT')).toContain('v3 is current');
    expect(label('STALE')).toContain('stale');
    expect(label('UNVERIFIABLE')).toContain('cannot be compared');
  });
});

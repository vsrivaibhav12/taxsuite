import { describe, expect, it } from 'vitest';
import { anchorSections, parseNavCommand, DRAWER_AVAILABILITY, DRAWER_LABELS } from './canvas';

describe('anchorSections', () => {
  it('hides conditional heads unless the case setup lists them', () => {
    const ids = anchorSections(['SALARY', 'OTHER_SOURCES']).map((s) => s.id);
    expect(ids).toEqual([
      'assessee',
      'salary',
      'other-sources',
      'elections',
      'deductions',
      'taxes-credits',
    ]);
  });
  it('adds house property, capital gains and business when recorded', () => {
    const ids = anchorSections(['HOUSE_PROPERTY', 'CAPITAL_GAINS', 'BUSINESS_PROFESSION']).map(
      (s) => s.id,
    );
    expect(ids).toContain('house-property');
    expect(ids).toContain('capital-gains');
    expect(ids).toContain('business');
  });
  it('tolerates a case without setup', () => {
    expect(anchorSections(null).length).toBe(6);
  });
});

describe('losses section', () => {
  it('appears only when asked for', () => {
    expect(anchorSections(['SALARY']).some((s) => s.id === 'losses')).toBe(false);
    expect(anchorSections(['SALARY'], { showLosses: true }).some((s) => s.id === 'losses')).toBe(
      true,
    );
  });
});

describe('parseNavCommand', () => {
  it('opens drawers and sections', () => {
    expect(parseNavCommand('portal')).toEqual({ kind: 'drawer', drawer: 'portal' });
    expect(parseNavCommand('notices')).toEqual({ kind: 'drawer', drawer: 'notices' });
    expect(parseNavCommand(' HRA ')).toEqual({ kind: 'section', sectionId: 'salary' });
  });
  it('flags value-writing commands instead of executing them', () => {
    expect(parseNavCommand('80d 25000')).toEqual({ kind: 'entry' });
    expect(parseNavCommand('rent 40k/mo')).toEqual({ kind: 'entry' });
  });
  it('ignores empty input', () => {
    expect(parseNavCommand('  ')).toEqual({ kind: 'none' });
  });
});

describe('drawer availability', () => {
  it('does not claim endpoints that do not exist', () => {
    expect(DRAWER_AVAILABILITY.queue.ready).toBe(true);
    expect(DRAWER_AVAILABILITY.notices.ready).toBe(true);
    expect(DRAWER_AVAILABILITY.books.ready).toBe(false);
    expect(DRAWER_AVAILABILITY.ops.ready).toBe(true);
    expect(DRAWER_LABELS.notices).toBe('Notices');
  });
});

import { sectionTone } from './canvas';

describe('sectionTone', () => {
  const items = [
    { section: 'income', classification: 'WARNING' },
    { section: 'deductions', classification: 'BLOCKING' },
    { section: 'credits', classification: 'RESOLVED' },
  ];
  it('uses the worst relevant readiness item', () => {
    expect(sectionTone('salary', items)).toBe('amb');
    expect(sectionTone('deductions', items)).toBe('bad');
    expect(sectionTone('taxes-credits', items)).toBe('ok');
  });
  it('shows nothing when readiness could not be read', () => {
    expect(sectionTone('salary', null)).toBeNull();
  });
});

describe('sectionTone not-started work', () => {
  it('never shows not-started work as green', () => {
    expect(
      sectionTone('salary', [
        { section: 'income', classification: 'INFORMATION', workState: 'NOT_STARTED' },
      ]),
    ).toBe('amb');
  });
});

import { readinessTarget } from './canvas';

describe('readinessTarget', () => {
  it('sends entry sections to their sheet card', () => {
    expect(readinessTarget('deductions')).toEqual({ kind: 'section', sectionId: 'deductions' });
    expect(readinessTarget('credits')).toEqual({ kind: 'section', sectionId: 'taxes-credits' });
    expect(readinessTarget('profile')).toEqual({ kind: 'section', sectionId: 'assessee' });
  });
  it('sends evidence, runs and approval to the drawer that holds them', () => {
    expect(readinessTarget('facts')).toEqual({ kind: 'drawer', drawer: 'ais' });
    expect(readinessTarget('runs')).toEqual({ kind: 'drawer', drawer: 'explain' });
    expect(readinessTarget('approval')).toEqual({ kind: 'drawer', drawer: 'review' });
  });
  it('does not link a section that has no home on the canvas', () => {
    expect(readinessTarget('readiness')).toBeNull();
    expect(readinessTarget('unknown')).toBeNull();
  });
});

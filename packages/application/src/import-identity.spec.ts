import { describe, expect, it } from 'vitest';
import { createFieldProtector } from '@taxsuite/security';
import {
  assessImportIdentity,
  checkImportIdentity,
  maskPan,
  normaliseAssessmentYear,
} from './import-identity';

const protector = createFieldProtector({
  encryptionKey: Buffer.alloc(32, 7),
  fingerprintKey: Buffer.alloc(32, 9),
});
const CLIENT_PAN = 'ABCDE1234F'; // synthetic
const fingerprint = protector.protect(CLIENT_PAN).fingerprint;

describe('import identity association', () => {
  it('matches the same PAN regardless of case and spacing', () => {
    expect(checkImportIdentity(protector, fingerprint, CLIENT_PAN)).toBe('MATCH');
    expect(checkImportIdentity(protector, fingerprint, ' abcde1234f ')).toBe('MATCH');
  });
  it('reports a different PAN as a mismatch', () => {
    expect(checkImportIdentity(protector, fingerprint, 'ABCDE1234G')).toBe('MISMATCH');
  });
  it('distinguishes absent, malformed and unregistered identifiers', () => {
    expect(checkImportIdentity(protector, fingerprint, undefined)).toBe('NOT_PROVIDED');
    expect(checkImportIdentity(protector, fingerprint, '')).toBe('NOT_PROVIDED');
    expect(checkImportIdentity(protector, fingerprint, 'XXXXX')).toBe('MALFORMED');
    expect(checkImportIdentity(protector, null, CLIENT_PAN)).toBe('CLIENT_HAS_NO_PAN');
  });
  it('returns only a status, never the identifier or fingerprint', () => {
    const outcome = checkImportIdentity(protector, fingerprint, CLIENT_PAN);
    expect(outcome).not.toContain(CLIENT_PAN);
    expect(outcome).not.toContain(fingerprint);
  });
});

describe('assessImportIdentity (advisory case-association guard)', () => {
  const context = { clientPanFingerprint: fingerprint, assessmentYearLabel: 'AY 2026-27' };
  const structured = { assessmentYears: ['2026-27'], structured: true } as const;

  it('masks a PAN to its last four characters', () => {
    expect(maskPan('ABCDE1234F')).toBe('XXXXXX234F');
    expect(maskPan('abc')).toBe('XXXXXXXXXX');
  });

  it('normalises assessment-year labels', () => {
    expect(normaliseAssessmentYear('AY 2026-27')).toBe('2026-27');
    expect(normaliseAssessmentYear('2026-2027')).toBe('2026-27');
    expect(normaliseAssessmentYear('2026-28')).toBeNull();
    expect(normaliseAssessmentYear('FY')).toBeNull();
  });

  it('finds nothing when PAN and year agree', () => {
    expect(assessImportIdentity(protector, context, { ...structured, pan: CLIENT_PAN })).toEqual(
      [],
    );
  });

  it('blocks a structured file with another PAN and never echoes either PAN', () => {
    const findings = assessImportIdentity(protector, context, { ...structured, pan: 'ZZZZZ9999Z' });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: 'PAN_MISMATCH', blocking: true });
    expect(findings[0]?.message).toContain('XXXXXX999Z');
    expect(JSON.stringify(findings)).not.toContain('ZZZZZ9999Z');
    expect(JSON.stringify(findings)).not.toContain(CLIENT_PAN);
    expect(JSON.stringify(findings)).not.toContain(fingerprint);
  });

  it('blocks a structured file for another assessment year and names both years', () => {
    const findings = assessImportIdentity(protector, context, {
      assessmentYears: ['2025-26'],
      structured: true,
    });
    expect(findings[0]).toMatchObject({ kind: 'AY_MISMATCH', blocking: true });
    expect(findings[0]?.message).toContain('2025-26');
    expect(findings[0]?.message).toContain('2026-27');
  });

  it('only flags, never blocks, text read from a PDF or image', () => {
    const findings = assessImportIdentity(protector, context, {
      pan: 'ZZZZZ9999Z',
      assessmentYears: ['2024-25'],
      structured: false,
    });
    expect(findings.map((finding) => finding.kind).sort()).toEqual(['AY_MISMATCH', 'PAN_MISMATCH']);
    expect(findings.every((finding) => !finding.blocking)).toBe(true);
  });

  it('only flags a declared year when the case has no assessment year (Tax Year case)', () => {
    const findings = assessImportIdentity(
      protector,
      { ...context, assessmentYearLabel: null },
      structured,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: 'AY_NOT_COMPARABLE', blocking: false });
  });

  it('does not block when the client has no PAN, and does not block without a declared PAN', () => {
    const noPan = assessImportIdentity(
      protector,
      { ...context, clientPanFingerprint: null },
      { ...structured, pan: CLIENT_PAN },
    );
    expect(noPan).toHaveLength(1);
    expect(noPan[0]).toMatchObject({ kind: 'CLIENT_HAS_NO_PAN', blocking: false });
    expect(assessImportIdentity(protector, context, structured)).toEqual([]);
  });

  it('fails closed for a structured file whose PAN cannot be verified without field protection', () => {
    const findings = assessImportIdentity(null, context, { ...structured, pan: CLIENT_PAN });
    expect(findings[0]).toMatchObject({ kind: 'PAN_UNVERIFIABLE', blocking: true });
  });
});

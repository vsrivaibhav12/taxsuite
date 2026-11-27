import type { SensitiveFieldProtector } from '@taxsuite/security';

/**
 * Secure association of an imported file with a client. A real AIS, Form 26AS or
 * prefill download carries the taxpayer PAN. The PAN is never stored in an
 * imported fact (the adapters reject PAN-shaped values); instead the identifier
 * is compared with the client's protected record through the keyed fingerprint
 * the client PAN already uses, and discarded. `checkImportIdentity` never returns the
 * PAN, a fragment of it, or the fingerprint. `assessImportIdentity` builds the
 * messages that may be stored or shown, and by design they carry the file's PAN
 * masked to its last four characters (`maskPan`) so a preparer can see which file
 * was wrong; nothing else of the PAN leaves the comparison.
 */
export type ImportIdentityOutcome =
  'MATCH' | 'MISMATCH' | 'NOT_PROVIDED' | 'CLIENT_HAS_NO_PAN' | 'MALFORMED';

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function checkImportIdentity(
  protector: SensitiveFieldProtector,
  clientPanFingerprint: string | null,
  importedIdentifier: string | null | undefined,
): ImportIdentityOutcome {
  if (importedIdentifier === undefined || importedIdentifier === null || importedIdentifier === '')
    return 'NOT_PROVIDED';
  const normalised = importedIdentifier.trim().toUpperCase();
  if (!PAN.test(normalised)) return 'MALFORMED';
  if (clientPanFingerprint === null) return 'CLIENT_HAS_NO_PAN';
  return protector.protect(normalised).fingerprint === clientPanFingerprint ? 'MATCH' : 'MISMATCH';
}

/** Masks a PAN for any message, log or audit entry: only the last four characters survive. */
export function maskPan(pan: string): string {
  const value = pan.trim().toUpperCase();
  return value.length <= 4 ? 'XXXXXXXXXX' : `${'X'.repeat(value.length - 4)}${value.slice(-4)}`;
}

/**
 * Normalises an assessment-year label (`2026-27`, `AY 2026-27`, `2026-2027`) to
 * `YYYY-YY`, or null when it is not one.
 */
export function normaliseAssessmentYear(label: string | null | undefined): string | null {
  if (!label) return null;
  const match = /(\d{4})\s*[-/\u2013]\s*(\d{4}|\d{2})\b/.exec(label);
  if (!match) return null;
  const start = Number(match[1]);
  const end = (match[2] as string).slice(-2);
  return (start + 1) % 100 === Number(end) ? `${start}-${end}` : null;
}

/** What the file itself declares; transient, compared and then discarded. */
export interface DeclaredImportIdentity {
  pan?: string;
  assessmentYears: readonly string[];
  /** Structured TaxSuite contract (hard guard) versus OCR/PDF text (flag only). */
  structured: boolean;
}

/** The case's side of the comparison. */
export interface ImportIdentityContext {
  clientPanFingerprint: string | null;
  /** The case's assessment-year label, for example `AY 2026-27`. */
  assessmentYearLabel: string | null;
}

/** Read port for the case's side; implemented by the workflow repository. */
export interface ImportIdentityContextProvider {
  loadImportIdentityContext(firmId: string, caseId: string): Promise<ImportIdentityContext | null>;
}

export type IdentityFindingKind =
  'PAN_MISMATCH' | 'AY_MISMATCH' | 'AY_NOT_COMPARABLE' | 'CLIENT_HAS_NO_PAN' | 'PAN_UNVERIFIABLE';

export interface IdentityFinding {
  kind: IdentityFindingKind;
  /** Safe to log or show: any PAN in it is masked. */
  message: string;
  /** Whether a structured contract must be rejected for this finding. */
  blocking: boolean;
}

/**
 * Advisory association guard. Pure given the protector: compares the identity a
 * file declares with the case's client and assessment year. It never echoes the
 * file's PAN or any fingerprint, only the masked form.
 */
export function assessImportIdentity(
  protector: SensitiveFieldProtector | null,
  context: ImportIdentityContext,
  declared: DeclaredImportIdentity,
): IdentityFinding[] {
  const findings: IdentityFinding[] = [];
  const caseYear = normaliseAssessmentYear(context.assessmentYearLabel);

  if (caseYear === null && declared.assessmentYears.length > 0) {
    // A Tax Year (2025 Act) case has no assessment year (R3): the year cannot be compared, so say so.
    findings.push({
      kind: 'AY_NOT_COMPARABLE',
      blocking: false,
      message:
        'The file declares an assessment year, but this case has no assessment year (it is not a 1961-Act assessment-year case), so the year could not be checked',
    });
  }
  if (caseYear !== null) {
    for (const year of declared.assessmentYears) {
      const normalised = normaliseAssessmentYear(year);
      if (normalised === caseYear) continue;
      findings.push({
        kind: 'AY_MISMATCH',
        blocking: declared.structured,
        message:
          normalised === null
            ? `The file declares an assessment year that could not be read; this case is for assessment year ${caseYear}`
            : `The file declares assessment year ${normalised} but this case is for assessment year ${caseYear}`,
      });
      break;
    }
  }

  if (declared.pan !== undefined) {
    const masked = maskPan(declared.pan);
    if (protector === null) {
      findings.push({
        kind: 'PAN_UNVERIFIABLE',
        blocking: declared.structured,
        message: `The PAN in the file (${masked}) could not be verified because field protection is not configured here`,
      });
    } else {
      const outcome = checkImportIdentity(protector, context.clientPanFingerprint, declared.pan);
      if (outcome === 'MISMATCH' || outcome === 'MALFORMED') {
        findings.push({
          kind: 'PAN_MISMATCH',
          blocking: declared.structured,
          message: `The PAN in the file (${masked}) does not match this case's client`,
        });
      } else if (outcome === 'CLIENT_HAS_NO_PAN') {
        findings.push({
          kind: 'CLIENT_HAS_NO_PAN',
          blocking: false,
          message: `The file carries a PAN (${masked}) but the client has no PAN on record, so it could not be matched to the client`,
        });
      }
    }
  }
  return findings;
}

import type { SensitiveFieldProtector } from '@taxsuite/security';

/**
 * Secure association of an imported file with a client. A real AIS, Form 26AS or
 * prefill download carries the taxpayer PAN. The PAN is never stored in an
 * imported fact (the adapters reject PAN-shaped values); instead the identifier
 * is compared with the client's protected record through the keyed fingerprint
 * the client PAN already uses, and discarded. The outcome never contains the PAN,
 * a fragment of it, or the fingerprint.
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

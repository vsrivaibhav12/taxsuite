/** The artifact kinds the TaxSuite API accepts at `POST /tax-cases/{caseId}/portal-captures`. */
export const PORTAL_KINDS = [
  'PREFILL_JSON',
  'AIS_JSON',
  'AIS_PDF',
  'TIS_PDF',
  'FORM_26AS_TXT',
  'FORM_26AS_PDF',
] as const;

export type PortalKind = (typeof PORTAL_KINDS)[number];

export interface Classification {
  /** The single best guess, or null when the content cannot tell the kinds apart. */
  kind: PortalKind | null;
  /** Kinds the preparer may choose between when `kind` is null. */
  candidates: PortalKind[];
}

const HEX_PREFIX = /^[0-9a-f]{64}/i;
const PART_HEADING = /PART[-\s]*[IVX]+/i;

function startsWith(bytes: Uint8Array, text: string): boolean {
  if (bytes.length < text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  return sample.length > 0 && !sample.includes(0);
}

function decodeHead(bytes: Uint8Array, limit = 200_000): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, limit));
}

/**
 * Names the portal artifact a file most likely is, from its content first and its filename only to
 * split PDFs. This is a suggestion for the preparer; the server re-validates the file and rejects
 * one that does not match the chosen kind, the taxpayer or the assessment year.
 */
export function classifyPortalFile(bytes: Uint8Array, filename: string): Classification {
  if (bytes.length === 0) return { kind: null, candidates: [] };
  const name = filename.toLowerCase();

  if (startsWith(bytes, '%PDF-')) {
    if (/(^|[^a-z])tis([^a-z]|$)|taxpayer.?information/.test(name))
      return { kind: 'TIS_PDF', candidates: [] };
    if (/26\s?as|form.?26/.test(name)) return { kind: 'FORM_26AS_PDF', candidates: [] };
    if (/(^|[^a-z])ais([^a-z]|$)|annual.?information/.test(name))
      return { kind: 'AIS_PDF', candidates: [] };
    return { kind: null, candidates: ['AIS_PDF', 'TIS_PDF', 'FORM_26AS_PDF'] };
  }

  // A 26AS download from the portal can be a zip of the text statement.
  if (startsWith(bytes, 'PK')) return { kind: 'FORM_26AS_TXT', candidates: [] };

  if (!looksLikeText(bytes)) return { kind: null, candidates: [] };

  // The AIS export is an encrypted blob that starts with a 64-character hex header (IV and salt).
  if (bytes.length > 64 && HEX_PREFIX.test(decodeHead(bytes, 64))) {
    return { kind: 'AIS_JSON', candidates: [] };
  }

  const text = decodeHead(bytes);
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(bytes.length <= 200_000 ? text : decodeHead(bytes, bytes.length));
      return { kind: 'PREFILL_JSON', candidates: [] };
    } catch {
      return { kind: null, candidates: [] };
    }
  }

  if (text.includes('^') && PART_HEADING.test(text)) {
    return { kind: 'FORM_26AS_TXT', candidates: [] };
  }
  return { kind: null, candidates: [] };
}

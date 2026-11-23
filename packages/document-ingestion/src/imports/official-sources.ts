/**
 * Register of OFFICIAL portal download formats, kept apart from the TaxSuite
 * contract adapters (ais-json, form26as-csv, prefill-json). A contract adapter
 * reads a layout this project defined; an official-source adapter would read a
 * layout the Income Tax Department publishes or that a CA-reviewed mapping from a
 * client-authorised real download defines. None exists yet, so every entry is
 * UNVERIFIED and compatibility is NOT claimed. An entry moves to VERIFIED only
 * with: a real authorised download, its SHA-256, the portal format revision, a
 * field mapping reviewed by a CA, and an adapter with tests.
 */
export type OfficialSourceStatus = 'UNVERIFIED_NO_ADAPTER' | 'VERIFIED';

export interface OfficialSourceFormat {
  sourceType: 'AIS' | 'FORM_26AS' | 'TAXPAYER_PREFILL' | 'FORM_16' | 'HISTORICAL_RETURN';
  format: 'JSON' | 'CSV' | 'PDF' | 'XLSX' | 'TEXT' | 'HTML';
  /** What the portal is reported to offer; not evidence that the layout is known. */
  portalOffers: boolean;
  status: OfficialSourceStatus;
  adapter: string | null;
  note: string;
}

const NO_LAYOUT = 'No published record layout was found; a real authorised download is required.';

function unverified(
  sourceType: OfficialSourceFormat['sourceType'],
  format: OfficialSourceFormat['format'],
  portalOffers: boolean,
  note: string = NO_LAYOUT,
): OfficialSourceFormat {
  return { sourceType, format, portalOffers, status: 'UNVERIFIED_NO_ADAPTER', adapter: null, note };
}

export const OFFICIAL_SOURCE_FORMATS: readonly OfficialSourceFormat[] = Object.freeze([
  unverified('TAXPAYER_PREFILL', 'JSON', true),
  unverified('AIS', 'JSON', true),
  unverified('AIS', 'CSV', true),
  unverified(
    'AIS',
    'PDF',
    true,
    `${NO_LAYOUT} PDF extraction would be proposal-only with evidence.`,
  ),
  unverified('FORM_26AS', 'TEXT', true),
  unverified(
    'FORM_26AS',
    'CSV',
    false,
    'CSV is not a confirmed official Form 26AS download; only the TaxSuite contract reads CSV.',
  ),
  unverified('FORM_26AS', 'XLSX', true),
  unverified('FORM_26AS', 'PDF', true),
  unverified('FORM_26AS', 'HTML', true),
  unverified('FORM_16', 'PDF', true),
  unverified('HISTORICAL_RETURN', 'JSON', true),
  unverified('HISTORICAL_RETURN', 'PDF', true),
]);

export function officialSourceFormat(
  sourceType: string,
  format: string,
): OfficialSourceFormat | undefined {
  return OFFICIAL_SOURCE_FORMATS.find(
    (entry) => entry.sourceType === sourceType && entry.format === format,
  );
}

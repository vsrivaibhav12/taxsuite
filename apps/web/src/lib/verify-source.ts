/**
 * Where a figure's source sits inside a client document, read only from what was recorded.
 *
 * An extracted fact stores the page it was read from (`sourcePage`) and a locator object. This
 * module turns that into a location the document viewer can open. It never guesses: a figure with
 * no recorded page opens the document at page 1 and says the page is unknown, and a figure that is
 * not tied to any document resolves to nothing.
 */
export interface FactLike {
  id: string;
  factCode: string;
  sourcePage?: number | null;
  sourceLocator?: Record<string, unknown> | null;
  sourceDocumentId?: string | null;
}

export interface TaxFactLike {
  extractedFactId?: string | null;
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
}

export interface SourceItemLike {
  sourceDocumentId?: string | null;
  sourceReference?: string | null;
  extractedFactId?: string | null;
  details?: Record<string, unknown> | null;
}

export interface SourceLocation {
  documentId: string;
  /** 1-based. Always 1 when `pageKnown` is false; it is then only a starting point. */
  page: number;
  pageKnown: boolean;
  /** Text recorded with the extraction (for example the label line), or null when none was. */
  snippet: string | null;
  factCode: string | null;
  /** Why this location was chosen, in words the popover can show. */
  basis: string;
}

const MAX_SNIPPET = 300;
/** Locator keys that hold a human-readable line, in order of preference. */
const SNIPPET_KEYS = ['snippet', 'text', 'labelLine', 'jsonPath', 'path'] as const;

/** A positive integer page, or null when the recorded value is absent or not a valid page. */
export function recordedPage(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null;
}

/** The text recorded with an extracted fact's locator, trimmed and capped; null when none. */
export function snippetOf(locator: Record<string, unknown> | null | undefined): string | null {
  if (!locator) return null;
  for (const key of SNIPPET_KEYS) {
    const value = locator[key];
    if (typeof value === 'string' && value.trim()) {
      const text = value.trim().replace(/\s+/g, ' ');
      return text.length > MAX_SNIPPET ? `${text.slice(0, MAX_SNIPPET)}…` : text;
    }
  }
  return null;
}

/** The location an extracted fact records inside its own document. */
export function locationOfFact(fact: FactLike, documentId: string): SourceLocation {
  const page = recordedPage(fact.sourcePage);
  return {
    documentId,
    page: page ?? 1,
    pageKnown: page !== null,
    snippet: snippetOf(fact.sourceLocator),
    factCode: fact.factCode,
    basis: 'Extracted fact',
  };
}

function explicitFactId(item: SourceItemLike): string | null {
  const direct = item.extractedFactId;
  if (typeof direct === 'string' && direct) return direct;
  const nested = item.details?.['extractedFactId'];
  return typeof nested === 'string' && nested ? nested : null;
}

/**
 * Resolves a sheet record to a place in a document. The link to an extracted fact must be
 * recorded: either the record names the fact, or a recorded tax fact on the same document and
 * with the same source reference does. Having only a document gives page 1 with the page marked
 * unknown. Having no document gives null.
 */
export function resolveSourceLocation(
  item: SourceItemLike,
  context: { extractedFacts: ReadonlyArray<FactLike>; taxFacts?: ReadonlyArray<TaxFactLike> },
): SourceLocation | null {
  let factId = explicitFactId(item);
  let basis = 'Extracted fact named on the record';
  if (!factId && item.sourceDocumentId && item.sourceReference) {
    const linked = (context.taxFacts ?? []).find(
      (fact) =>
        fact.extractedFactId &&
        fact.sourceDocumentId === item.sourceDocumentId &&
        fact.sourceReference === item.sourceReference,
    );
    if (linked?.extractedFactId) {
      factId = linked.extractedFactId;
      basis = 'Extracted fact behind a recorded tax fact with the same reference';
    }
  }
  const fact = factId ? context.extractedFacts.find((entry) => entry.id === factId) : undefined;
  const documentId = fact?.sourceDocumentId ?? item.sourceDocumentId ?? null;
  if (!documentId) return null;
  if (fact) return { ...locationOfFact(fact, documentId), basis };
  return {
    documentId,
    page: 1,
    pageKnown: false,
    snippet: null,
    factCode: null,
    basis: factId
      ? 'The recorded extracted fact could not be read'
      : 'Linked document only; no extracted fact is recorded for this figure',
  };
}

/** One sentence the popover and the viewer show about the page. */
export function describeLocation(location: SourceLocation): string {
  return location.pageKnown
    ? `Recorded source page ${location.page}.`
    : 'The source page was not recorded for this figure. Showing page 1 only as a starting point.';
}

/** Keeps a page inside 1..pageCount (when the count is known); never below 1. */
export function clampPage(page: number, pageCount: number | null | undefined): number {
  const whole = Number.isFinite(page) ? Math.trunc(page) : 1;
  const upper = pageCount && pageCount >= 1 ? pageCount : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(whole, 1), upper);
}

export interface PageStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const pageKey = (documentId: string) => `taxsuite:verify-page:${documentId}`;

/** The page last viewed for a document; null when none is remembered or storage is unavailable. */
export function readRememberedPage(store: PageStore | null, documentId: string): number | null {
  try {
    const raw = store?.getItem(pageKey(documentId)) ?? null;
    return raw === null ? null : recordedPage(Number(raw));
  } catch {
    return null;
  }
}

export function rememberPage(store: PageStore | null, documentId: string, page: number): void {
  try {
    store?.setItem(pageKey(documentId), String(clampPage(page, null)));
  } catch {
    /* Storage can be blocked; the page is simply not remembered. */
  }
}

export const ZOOM_STEPS = [50, 75, 100, 125, 150, 200] as const;

/** The next zoom step in a direction, staying inside the table. */
export function stepZoom(current: number, direction: 1 | -1): number {
  const index = ZOOM_STEPS.findIndex((step) => step >= current);
  const from = index === -1 ? ZOOM_STEPS.length - 1 : index;
  const next = Math.min(Math.max(from + direction, 0), ZOOM_STEPS.length - 1);
  return ZOOM_STEPS[next] ?? 100;
}

export const VERIFY_OPEN_EVENT = 'taxsuite:verify-open';
export const VERIFY_TOGGLE_EVENT = 'taxsuite:verify-toggle';

import type { components } from '@taxsuite/api-client';
import { apiFetch } from './api';
import { problemText } from './workbench';
import {
  resolveSourceLocation,
  type FactLike,
  type SourceItemLike,
  type SourceLocation,
  type TaxFactLike,
} from './verify-source';

type ExtractionBundle = components['schemas']['ExtractionBundle'];

const cache = new Map<string, Promise<FactLike[]>>();

/**
 * Extracted facts of one document, through the existing authenticated extraction endpoint. A
 * document with no extraction yet (404) has no facts. Failures are not cached, so a retry works.
 */
export function loadExtractedFacts(documentId: string): Promise<FactLike[]> {
  const known = cache.get(documentId);
  if (known) return known;
  const pending = (async () => {
    const response = await apiFetch(`/api/v1/documents/${documentId}/extraction`);
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(await problemText(response));
    const bundle = (await response.json()) as ExtractionBundle;
    return bundle.runs.flatMap((run) =>
      run.facts.map((fact) => ({
        id: fact.id,
        factCode: fact.factCode,
        sourcePage: fact.sourcePage ?? null,
        sourceLocator: fact.sourceLocator ?? null,
        sourceDocumentId: fact.sourceDocumentId,
      })),
    );
  })();
  cache.set(documentId, pending);
  pending.catch(() => cache.delete(documentId));
  return pending;
}

/** Drops cached extractions, for example after the preparer reviews facts in the dock. */
export function forgetExtractedFacts(): void {
  cache.clear();
}

/** Resolves a sheet record to a document location, reading the document's extraction if needed. */
export async function locateSource(
  item: SourceItemLike,
  taxFacts: ReadonlyArray<TaxFactLike>,
): Promise<SourceLocation | null> {
  const documentId = item.sourceDocumentId ?? null;
  const extractedFacts = documentId ? await loadExtractedFacts(documentId) : [];
  return resolveSourceLocation(item, { extractedFacts, taxFacts });
}

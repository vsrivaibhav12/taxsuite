'use client';

import { useState } from 'react';
import { provenanceOf } from '../../../../../lib/provenance';
import { locateSource } from '../../../../../lib/verify-source-client';
import {
  describeLocation,
  VERIFY_OPEN_EVENT,
  type SourceLocation,
} from '../../../../../lib/verify-source';
import { useSourceLookup } from '../verify-context';

type Lookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; location: SourceLocation | null }
  | { state: 'failed'; message: string };

/**
 * A short source tag beside an amount. Opening it shows what the record itself says about where the
 * figure came from: the linked document, the source reference and any formula the preparer typed.
 * When the figure is tied to a document it also reads the recorded page and snippet of the
 * extracted fact behind it and can open the document there in Verify Mode. A page that was never
 * recorded is reported as unknown; nothing is inferred.
 */
export function ProvenanceTag({
  item,
  documents,
}: {
  item: {
    sourceDocumentId?: string | null;
    sourceReference?: string | null;
    details?: Record<string, unknown> | null;
  };
  documents: ReadonlyArray<{ id: string; filename?: string | null }>;
}) {
  const proof = provenanceOf(item, documents);
  const { taxFacts } = useSourceLookup();
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  const hasDocument = Boolean(item.sourceDocumentId);

  function resolve() {
    if (lookup.state === 'loading' || lookup.state === 'done') return;
    setLookup({ state: 'loading' });
    locateSource(item, taxFacts).then(
      (location) => setLookup({ state: 'done', location }),
      (failure: unknown) =>
        setLookup({
          state: 'failed',
          message: failure instanceof Error ? failure.message : 'The extraction could not be read.',
        }),
    );
  }

  function openInVerify() {
    const location: SourceLocation | null =
      lookup.state === 'done' && lookup.location
        ? lookup.location
        : item.sourceDocumentId
          ? {
              documentId: item.sourceDocumentId,
              page: 1,
              pageKnown: false,
              snippet: null,
              factCode: null,
              basis: 'Linked document only',
            }
          : null;
    if (location) window.dispatchEvent(new CustomEvent(VERIFY_OPEN_EVENT, { detail: location }));
  }

  return (
    <details
      className="canvas-prov"
      data-tag={proof.tag}
      onToggle={(event) => {
        if ((event.currentTarget as HTMLDetailsElement).open && hasDocument) resolve();
      }}
    >
      <summary aria-label={`Source: ${proof.label}`} title={proof.label}>
        {proof.formula ? 'fx · ' : ''}
        {proof.tag}
      </summary>
      <div className="canvas-prov-body canvas-small">
        <p>
          <b>{proof.label}</b>
        </p>
        {proof.documentName ? <p>Document: {proof.documentName}</p> : null}
        {proof.reference ? <p>Reference: {proof.reference}</p> : null}
        {proof.formula ? <p>Formula: {proof.formula}</p> : null}
        {proof.tag === 'MAN' ? (
          <p className="canvas-faint">No document or reference is linked to this figure.</p>
        ) : null}
        {hasDocument ? (
          <div data-testid="prov-location" aria-live="polite">
            {lookup.state === 'loading' ? (
              <p className="canvas-faint">Reading the recorded source location…</p>
            ) : null}
            {lookup.state === 'failed' ? <p className="canvas-warn">{lookup.message}</p> : null}
            {lookup.state === 'done' && lookup.location ? (
              <>
                <p>{describeLocation(lookup.location)}</p>
                {lookup.location.snippet ? (
                  <blockquote className="canvas-prov-snippet">{lookup.location.snippet}</blockquote>
                ) : null}
                <p className="canvas-faint">{lookup.location.basis}.</p>
              </>
            ) : null}
          </div>
        ) : null}
        {hasDocument ? (
          <button
            type="button"
            className="canvas-drawer-btn"
            data-testid="prov-open-verify"
            onClick={openInVerify}
          >
            Open in Verify Mode
          </button>
        ) : null}{' '}
        <button
          type="button"
          className="canvas-drawer-btn"
          onClick={() =>
            window.dispatchEvent(new CustomEvent('taxsuite:open-drawer', { detail: 'ais' }))
          }
        >
          Open AIS / Docs
        </button>
      </div>
    </details>
  );
}

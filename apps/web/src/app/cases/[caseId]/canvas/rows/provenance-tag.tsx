'use client';

import { provenanceOf } from '../../../../../lib/provenance';

/**
 * A short source tag beside an amount. Opening it shows what the record itself says about where the
 * figure came from: the linked document, the source reference and any formula the preparer typed.
 * It only reads the record; it does not open a page of the document or confirm the source.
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
  return (
    <details className="canvas-prov" data-tag={proof.tag}>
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

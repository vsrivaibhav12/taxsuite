'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { problemText } from '../../../../lib/workbench';

type SourceDocument = components['schemas']['SourceDocument'];
type ExtractedFact = components['schemas']['ExtractedFact'];
type ExtractionBundle = components['schemas']['ExtractionBundle'];

type Decision = 'ACCEPT' | 'CORRECT' | 'REJECT';

const API = '/api/v1';

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * Inline extracted-fact review for the AIS dock. It is the same review the
 * full /review/[documentId] page offers (identical endpoints, identical
 * append-only decisions) in a dock-sized layout, so a preparer can clear
 * proposals without leaving the return sheet. The full page remains the place
 * for the wide side-by-side PDF view.
 */
export function CanvasFactReview({
  documents,
  locked,
  onChanged,
}: {
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [documentId, setDocumentId] = useState<string | null>(documents[0]?.id ?? null);
  const [bundle, setBundle] = useState<ExtractionBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>('ACCEPT');
  const [correctedValue, setCorrectedValue] = useState('');
  const [note, setNote] = useState('');
  const [page, setPage] = useState(1);
  const [showPage, setShowPage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    setDocumentId((current) => {
      if (current && documents.some((doc) => doc.id === current)) return current;
      return documents[0]?.id ?? null;
    });
  }, [documents]);

  const load = useCallback(async (id: string, keepSelection: boolean) => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    try {
      const response = await apiFetch(`${API}/documents/${id}/extraction`);
      if (seq !== loadSeqRef.current) return;
      if (!response.ok) {
        setBundle(null);
        setSelectedId(null);
        setLoadError(
          response.status === 404
            ? 'No extraction for this document yet. Text PDFs are extracted by the worker.'
            : await problemText(response),
        );
        return;
      }
      const body = (await response.json()) as ExtractionBundle;
      if (seq !== loadSeqRef.current) return;
      setBundle(body);
      const firstFact = body.runs[0]?.facts[0] ?? null;
      setSelectedId((current) =>
        keepSelection && current && body.runs[0]?.facts.some((fact) => fact.id === current)
          ? current
          : (firstFact?.id ?? null),
      );
      if (!keepSelection && firstFact?.sourcePage) {
        setPage(firstFact.sourcePage);
      }
    } catch (failure) {
      if (seq !== loadSeqRef.current) return;
      setBundle(null);
      setSelectedId(null);
      setLoadError(failure instanceof Error ? failure.message : String(failure));
    }
  }, []);

  useEffect(() => {
    if (!documentId) {
      loadSeqRef.current += 1;
      setBundle(null);
      setSelectedId(null);
      setLoadError(null);
      return;
    }
    void load(documentId, false);
  }, [documentId, load]);

  const facts = bundle?.runs[0]?.facts ?? [];
  const selected = facts.find((fact) => fact.id === selectedId) ?? null;
  const pending = facts.filter((fact) => fact.reviewState === 'PENDING').length;

  function selectFact(fact: ExtractedFact) {
    setSelectedId(fact.id);
    setDecision('ACCEPT');
    setCorrectedValue('');
    setNote('');
    setError(null);
    if (fact.sourcePage) setPage(fact.sourcePage);
  }

  async function submit() {
    if (!selected || !documentId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API}/documents/${documentId}/extracted-facts/${selected.id}/review`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            decision,
            ...(decision === 'CORRECT' ? { correctedValue: correctedValue.trim() } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        },
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      await load(documentId, true);
      setNote('');
      setCorrectedValue('');
      onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  if (documents.length === 0) {
    return <p className="canvas-faint">No documents uploaded for this case.</p>;
  }

  return (
    <div className="canvas-factreview">
      <label className="canvas-field">
        Document
        <select
          value={documentId ?? ''}
          onChange={(event) => {
            setBundle(null);
            setSelectedId(null);
            setDecision('ACCEPT');
            setCorrectedValue('');
            setNote('');
            setError(null);
            setLoadError(null);
            setShowPage(false);
            setPage(1);
            setDocumentId(event.target.value || null);
          }}
        >
          {documents.map((document) => (
            <option key={document.id} value={document.id}>
              {document.filename} ({document.documentType})
            </option>
          ))}
        </select>
      </label>

      {loadError ? <p className="canvas-faint">{loadError}</p> : null}
      {!loadError && bundle ? (
        <p className="canvas-faint canvas-small" role="status">
          {facts.length === 0
            ? 'No proposed fields for this document.'
            : `${facts.length} extracted field${facts.length === 1 ? '' : 's'} · ${pending} awaiting a decision.`}
        </p>
      ) : null}

      {facts.length > 0 ? (
        <ul className="canvas-factlist">
          {facts.map((fact) => (
            <li key={fact.id}>
              <button
                type="button"
                aria-pressed={fact.id === selectedId}
                className={fact.id === selectedId ? 'canvas-factrow selected' : 'canvas-factrow'}
                onClick={() => selectFact(fact)}
              >
                <span className="canvas-mono">{fact.factCode}</span>
                <span>{displayValue(fact.reviewedValue ?? fact.extractedValue)}</span>
                <span className="canvas-faint canvas-small">
                  {fact.reviewState}
                  {fact.sourcePage ? ` · p${fact.sourcePage}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <div className="canvas-factform">
          <dl className="canvas-fields">
            <div>
              <dt>Extracted</dt>
              <dd>{displayValue(selected.extractedValue)}</dd>
            </div>
            {selected.reviewedValue !== null && selected.reviewedValue !== undefined ? (
              <div>
                <dt>Reviewed</dt>
                <dd>{displayValue(selected.reviewedValue)}</dd>
              </div>
            ) : null}
          </dl>

          <p className="canvas-small">
            {selected.sourcePage ? (
              <>
                <button
                  type="button"
                  className="canvas-drawer-btn"
                  aria-expanded={showPage}
                  onClick={() => {
                    setPage(selected.sourcePage ?? 1);
                    setShowPage((show) => !show);
                  }}
                >
                  {showPage ? 'Hide' : 'Show'} page {selected.sourcePage}
                </button>{' '}
              </>
            ) : null}
            <a href={`/review/${documentId}`}>Full review view</a>
          </p>

          {showPage && documentId ? (
            <iframe
              key={page}
              title="Original PDF page"
              className="canvas-pagepreview"
              src={`${API}/documents/${documentId}/content#page=${page}&zoom=page-width`}
            />
          ) : null}

          <fieldset disabled={locked || busy}>
            <div className="canvas-decision" role="group" aria-label="Decision">
              {(['ACCEPT', 'CORRECT', 'REJECT'] as Decision[]).map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="canvas-decision"
                    value={value}
                    checked={decision === value}
                    onChange={() => setDecision(value)}
                  />
                  {value.toLowerCase()}
                </label>
              ))}
            </div>
            {decision === 'CORRECT' ? (
              <label className="canvas-field">
                Corrected value
                <input
                  value={correctedValue}
                  onChange={(event) => setCorrectedValue(event.target.value)}
                  placeholder="Exact value, for example 1500000.00"
                />
              </label>
            ) : null}
            <label className="canvas-field">
              Reason (required for rejections and corrections)
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder="Explain the decision or the correction"
              />
            </label>
            {error ? (
              <p className="canvas-hint" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="canvas-drawer-btn canvas-primary"
              disabled={busy || (decision === 'CORRECT' && correctedValue.trim() === '')}
              onClick={() => void submit()}
            >
              {busy ? 'Recording…' : `Record ${decision.toLowerCase()}`}
            </button>
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}

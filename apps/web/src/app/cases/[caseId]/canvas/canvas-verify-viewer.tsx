'use client';

import { useEffect, useRef, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { problemText } from '../../../../lib/workbench';
import {
  clampPage,
  describeLocation,
  readRememberedPage,
  rememberPage,
  stepZoom,
  type SourceLocation,
} from '../../../../lib/verify-source';

type SourceDocument = components['schemas']['SourceDocument'];

type Loaded =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'pdf' | 'image'; url: string; hashWarning: string | null }
  | { state: 'text'; text: string; truncated: boolean; hashWarning: string | null }
  | { state: 'unsupported' };

const MAX_TEXT = 200_000;

function kindOf(document: SourceDocument): 'pdf' | 'image' | 'text' | 'unsupported' {
  const mime = document.mimeType.toLowerCase();
  if (mime.includes('pdf')) return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.includes('json') || mime.startsWith('text/')) return 'text';
  return 'unsupported';
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The pinned document in Verify Mode. Bytes come from the same authenticated endpoint as the
 * review screen (GET /documents/{id}/content, which checks `document:read` and verifies the stored
 * hash) and stay in this browser tab as an object URL; nothing is sent anywhere else. The current
 * page is remembered per document in this browser only.
 */
export function CanvasVerifyViewer({
  documents,
  target,
  onClose,
}: {
  documents: SourceDocument[];
  /** The place to open; `nonce` changes each time so the same place can be requested again. */
  target: { location: SourceLocation | null; nonce: number };
  onClose: () => void;
}) {
  const [documentId, setDocumentId] = useState<string | null>(
    target.location?.documentId ?? documents[0]?.id ?? null,
  );
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [location, setLocation] = useState<SourceLocation | null>(target.location);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const document_ = documents.find((entry) => entry.id === documentId) ?? null;
  const pageCount = document_?.pageCount ?? null;
  const kind = document_ ? kindOf(document_) : 'unsupported';
  const paged = kind === 'pdf';

  // A new request from a source tag moves the viewer there; the same request can be repeated.
  useEffect(() => {
    if (target.location) {
      setDocumentId(target.location.documentId);
      setPage(clampPage(target.location.page, pageCount));
      setLocation(target.location);
    }
    headingRef.current?.focus();
    // pageCount belongs to the previous document here; the clamp is re-applied on load below.
  }, [target.nonce]);

  // Opening a document without a requested place resumes where it was left.
  useEffect(() => {
    if (!documentId) return;
    if (location && location.documentId === documentId) return;
    setLocation(null);
    setPage(readRememberedPage(storage(), documentId) ?? 1);
  }, [documentId]);

  useEffect(() => {
    if (documentId) rememberPage(storage(), documentId, page);
  }, [documentId, page]);

  useEffect(() => {
    if (!document_) {
      setLoaded({ state: 'unsupported' });
      return;
    }
    const wanted = kindOf(document_);
    if (wanted === 'unsupported') {
      setLoaded({ state: 'unsupported' });
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoaded({ state: 'loading' });
    void (async () => {
      try {
        const response = await apiFetch(`/api/v1/documents/${document_.id}/content`);
        if (!response.ok) {
          if (!cancelled) {
            setLoaded({
              state: 'error',
              message:
                response.status === 403
                  ? 'You do not have permission to read this document.'
                  : await problemText(response),
            });
          }
          return;
        }
        const served = response.headers.get('x-content-sha256');
        const hashWarning =
          served && document_.sha256 && served.toLowerCase() !== document_.sha256.toLowerCase()
            ? 'The served bytes do not match the recorded hash of this document. Do not rely on it.'
            : null;
        if (wanted === 'text') {
          const text = await response.text();
          if (!cancelled) {
            setLoaded({
              state: 'text',
              text: text.slice(0, MAX_TEXT),
              truncated: text.length > MAX_TEXT,
              hashWarning,
            });
          }
          return;
        }
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(
          new Blob([blob], { type: document_.mimeType || blob.type }),
        );
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setLoaded({ state: wanted, url: objectUrl, hashWarning });
      } catch (failure) {
        if (!cancelled) {
          setLoaded({
            state: 'error',
            message: failure instanceof Error ? failure.message : 'The document could not be read.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [document_]);

  const go = (next: number) => setPage(clampPage(next, pageCount));

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target_ = event.target as HTMLElement | null;
      const typing =
        target_?.tagName === 'INPUT' ||
        target_?.tagName === 'TEXTAREA' ||
        target_?.tagName === 'SELECT' ||
        target_?.isContentEditable;
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '[' && paged) {
        event.preventDefault();
        setPage((current) => clampPage(current - 1, pageCount));
      } else if (event.key === ']' && paged) {
        event.preventDefault();
        setPage((current) => clampPage(current + 1, pageCount));
      } else if (event.key === '-') {
        event.preventDefault();
        setZoom((current) => stepZoom(current, -1));
      } else if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        setZoom((current) => stepZoom(current, 1));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paged, pageCount]);

  return (
    <aside className="canvas-verify" aria-label="Verify Mode document" data-testid="verify-pane">
      <header className="canvas-verify-head">
        <h2 ref={headingRef} tabIndex={-1}>
          Verify
        </h2>
        <select
          aria-label="Pinned document"
          value={documentId ?? ''}
          onChange={(event) => setDocumentId(event.target.value || null)}
        >
          {documents.length === 0 ? <option value="">No documents</option> : null}
          {documents.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.filename}
            </option>
          ))}
        </select>
        <button type="button" className="canvas-drawer-btn" onClick={onClose}>
          Close <kbd>Alt+V</kbd>
        </button>
      </header>

      <div className="canvas-verify-tools" role="toolbar" aria-label="Page and zoom">
        <button
          type="button"
          className="canvas-drawer-btn"
          disabled={!paged || page <= 1}
          aria-label="Previous page"
          onClick={() => go(page - 1)}
        >
          ‹ <kbd>[</kbd>
        </button>
        <span data-testid="verify-page" aria-live="polite">
          {paged ? (
            <>
              Page {page}
              {pageCount ? ` of ${pageCount}` : ''}
            </>
          ) : (
            'No pages'
          )}
        </span>
        <button
          type="button"
          className="canvas-drawer-btn"
          disabled={!paged || (pageCount !== null && page >= pageCount)}
          aria-label="Next page"
          onClick={() => go(page + 1)}
        >
          <kbd>]</kbd> ›
        </button>
        <span className="canvas-verify-sep" aria-hidden="true" />
        <button
          type="button"
          className="canvas-drawer-btn"
          aria-label="Zoom out"
          onClick={() => setZoom((current) => stepZoom(current, -1))}
        >
          −
        </button>
        <span data-testid="verify-zoom">{zoom}%</span>
        <button
          type="button"
          className="canvas-drawer-btn"
          aria-label="Zoom in"
          onClick={() => setZoom((current) => stepZoom(current, 1))}
        >
          +
        </button>
      </div>

      {location && location.documentId === documentId ? (
        <div className="canvas-verify-source" role="status" data-testid="verify-source">
          <p>
            <b>{location.pageKnown ? `Page ${location.page}` : 'Page not recorded'}</b>
            {location.factCode ? ` · ${location.factCode}` : ''}
          </p>
          <p className="canvas-small">{describeLocation(location)}</p>
          {location.snippet ? (
            <blockquote className="canvas-prov-snippet">{location.snippet}</blockquote>
          ) : (
            <p className="canvas-faint canvas-small">No snippet was recorded for this figure.</p>
          )}
        </div>
      ) : null}

      <div className="canvas-verify-body">
        {loaded.state === 'loading' ? <p role="status">Loading the document…</p> : null}
        {loaded.state === 'error' ? <p role="alert">{loaded.message}</p> : null}
        {loaded.state === 'unsupported' ? (
          <p className="canvas-faint">
            {document_
              ? `${document_.mimeType} cannot be previewed here. Open it from the AIS / Docs list.`
              : 'Choose a document to pin.'}
          </p>
        ) : null}
        {'hashWarning' in loaded && loaded.hashWarning ? (
          <p role="alert" className="canvas-warn">
            {loaded.hashWarning}
          </p>
        ) : null}
        {loaded.state === 'pdf' ? (
          <iframe
            key={`${loaded.url}-${page}-${zoom}`}
            title={`${document_?.filename ?? 'Document'}, page ${page}`}
            className="canvas-verify-frame"
            data-testid="verify-frame"
            src={`${loaded.url}#page=${page}&zoom=${zoom}`}
          />
        ) : null}
        {loaded.state === 'image' ? (
          <img
            className="canvas-verify-image"
            src={loaded.url}
            alt={document_?.filename ?? 'Document'}
            style={{ width: `${zoom}%` }}
          />
        ) : null}
        {loaded.state === 'text' ? (
          <>
            <pre className="canvas-verify-text" style={{ fontSize: `${(12 * zoom) / 100}px` }}>
              {loaded.text}
            </pre>
            {loaded.truncated ? (
              <p className="canvas-faint canvas-small">Showing the first 200,000 characters.</p>
            ) : null}
          </>
        ) : null}
      </div>
    </aside>
  );
}

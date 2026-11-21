'use client';

import { useCallback, useEffect, useState } from 'react';

interface ExtractedFact {
  id: string;
  factCode: string;
  extractedValue: unknown;
  confidence: number | null;
  sourcePage: number | null;
  sourceLocator: Record<string, unknown>;
  reviewState: 'PENDING' | 'ACCEPTED' | 'CORRECTED' | 'REJECTED';
  reviewedValue: unknown;
  reviewedAt: string | null;
  reviewNote: string | null;
}

interface ExtractionRun {
  id: string;
  extractorName: string;
  extractorVersion: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL';
  facts: ExtractedFact[];
}

interface ExtractionBundle {
  document: {
    id: string;
    filename: string;
    status: string;
    scanStatus: string;
    pageCount: number | null;
  };
  runs: ExtractionRun[];
}

interface HistoryItem {
  id: string;
  actionCode: string;
  previousReviewState: string | null;
  newReviewState: string;
  previousValue: unknown;
  newValue: unknown;
  note: string | null;
  actorUserId: string | null;
  occurredAt: string;
}

type Decision = 'ACCEPT' | 'CORRECT' | 'REJECT';

const API = '/api/v1';

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

async function readProblem(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string; code?: string };
    return body.detail ?? body.code ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}

export function ReviewWorkspace({ documentId }: { documentId: string }) {
  const [bundle, setBundle] = useState<ExtractionBundle | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [decision, setDecision] = useState<Decision>('ACCEPT');
  const [correctedValue, setCorrectedValue] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`${API}/documents/${documentId}/extraction`, {
      credentials: 'include',
    });
    if (!response.ok) {
      setError(await readProblem(response));
      return;
    }
    const body = (await response.json()) as ExtractionBundle;
    setBundle(body);
    setSelectedId((current) => current ?? body.runs[0]?.facts[0]?.id ?? null);
    const firstPage = body.runs[0]?.facts.find((fact) => fact.sourcePage)?.sourcePage;
    if (firstPage) setPage(firstPage);
  }, [documentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadHistory = useCallback(
    async (factId: string) => {
      const response = await fetch(
        `${API}/documents/${documentId}/extracted-facts/${factId}/history`,
        { credentials: 'include' },
      );
      if (!response.ok) {
        setHistory([]);
        return;
      }
      const body = (await response.json()) as { items: HistoryItem[] };
      setHistory(body.items);
    },
    [documentId],
  );

  const select = (fact: ExtractedFact) => {
    setSelectedId(fact.id);
    setDecision('ACCEPT');
    setCorrectedValue('');
    setNote('');
    setError(null);
    if (fact.sourcePage) setPage(fact.sourcePage);
    void loadHistory(fact.id);
  };

  const facts = bundle?.runs[0]?.facts ?? [];
  const selected = facts.find((fact) => fact.id === selectedId) ?? null;
  const run = bundle?.runs[0] ?? null;

  async function submit() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `${API}/documents/${documentId}/extracted-facts/${selected.id}/review`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            decision,
            ...(decision === 'CORRECT' ? { correctedValue } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        },
      );
      if (!response.ok) {
        setError(await readProblem(response));
        return;
      }
      await load();
      await loadHistory(selected.id);
      setNote('');
    } finally {
      setBusy(false);
    }
  }

  if (error && !bundle) {
    return (
      <main className="review-shell">
        <h1>Document review</h1>
        <p className="problem" role="alert">
          {error}
        </p>
      </main>
    );
  }

  if (!bundle) {
    return (
      <main className="review-shell">
        <p>Loading extraction…</p>
      </main>
    );
  }

  return (
    <main className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">Document review</p>
          <h1>{bundle.document.filename}</h1>
          <p className="lede">
            Scan {bundle.document.scanStatus} · extraction{' '}
            {run ? `${run.status} (${run.extractorName} ${run.extractorVersion})` : 'not available'}{' '}
            · every value is a proposal until a reviewer confirms it.
          </p>
        </div>
        <label className="page-control">
          PDF page
          <input
            type="number"
            min={1}
            value={page}
            onChange={(event) => setPage(Number(event.target.value) || 1)}
          />
        </label>
      </header>

      {run?.status === 'PARTIAL' && (
        <p className="notice" role="status">
          Extraction is partial. Only fields located in the document are listed; missing or
          unreadable sections were not inferred.
        </p>
      )}

      <div className="review-grid">
        <section className="pdf-pane" aria-label="Original document">
          <iframe
            key={page}
            title="Original PDF page"
            src={`${API}/documents/${documentId}/content#page=${page}&zoom=page-width`}
          />
        </section>

        <section className="facts-pane" aria-label="Extracted fields">
          <h2>Extracted fields</h2>
          {facts.length === 0 && <p>No proposed fields were produced for this document.</p>}
          <ul className="fact-list">
            {facts.map((fact) => (
              <li key={fact.id}>
                <button
                  type="button"
                  className={fact.id === selectedId ? 'fact-row selected' : 'fact-row'}
                  onClick={() => select(fact)}
                >
                  <span className="fact-code">{fact.factCode}</span>
                  <span className="fact-value">
                    {displayValue(fact.reviewedValue ?? fact.extractedValue)}
                  </span>
                  <span className={`state state-${fact.reviewState.toLowerCase()}`}>
                    {fact.reviewState}
                  </span>
                  <span className="fact-meta">
                    {fact.sourcePage ? `page ${fact.sourcePage}` : 'page unknown'}
                    {fact.confidence !== null
                      ? ` · confidence ${(fact.confidence * 100).toFixed(0)}%`
                      : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {selected && (
            <div className="review-form">
              <h2>
                Review {selected.factCode}
                {selected.sourcePage && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => setPage(selected.sourcePage ?? 1)}
                  >
                    show page {selected.sourcePage}
                  </button>
                )}
              </h2>
              <dl className="detail">
                <dt>Extracted</dt>
                <dd>{displayValue(selected.extractedValue)}</dd>
                <dt>Reviewed</dt>
                <dd>{displayValue(selected.reviewedValue)}</dd>
                <dt>Source locator</dt>
                <dd>
                  <code>{JSON.stringify(selected.sourceLocator)}</code>
                </dd>
              </dl>

              <div className="decision-group" role="group" aria-label="Decision">
                {(['ACCEPT', 'CORRECT', 'REJECT'] as Decision[]).map((value) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="decision"
                      value={value}
                      checked={decision === value}
                      onChange={() => setDecision(value)}
                    />
                    {value}
                  </label>
                ))}
              </div>

              {decision === 'CORRECT' && (
                <label className="field">
                  Corrected value
                  <input
                    value={correctedValue}
                    onChange={(event) => setCorrectedValue(event.target.value)}
                    placeholder="Exact value, for example 1500000.00"
                  />
                </label>
              )}

              <label className="field">
                Reason (required for rejections and corrections)
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={2}
                  placeholder="Explain the decision or the correction"
                />
              </label>

              {error && (
                <p className="problem" role="alert">
                  {error}
                </p>
              )}

              <button
                type="button"
                className="primary"
                disabled={busy || (decision === 'CORRECT' && correctedValue.trim() === '')}
                onClick={() => void submit()}
              >
                {busy ? 'Recording…' : `Record ${decision.toLowerCase()}`}
              </button>
            </div>
          )}
        </section>
      </div>

      {selected && (
        <section className="history" aria-label="Review history">
          <h2>History for {selected.factCode}</h2>
          {history.length === 0 ? (
            <p>No review decisions recorded yet.</p>
          ) : (
            <ol>
              {history.map((item) => (
                <li key={item.id}>
                  <strong>{item.actionCode}</strong> by {item.actorUserId ?? 'unknown'} at{' '}
                  {new Date(item.occurredAt).toLocaleString()} — {item.previousReviewState ?? '—'} →{' '}
                  {item.newReviewState}
                  {item.note ? ` · ${item.note}` : ''}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </main>
  );
}

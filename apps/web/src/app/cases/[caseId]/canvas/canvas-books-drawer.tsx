'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { suggestForLedgers } from '@taxsuite/tax-engine';
import { apiFetch } from '../../../../lib/api';
import {
  BOOKS_LINE_GROUPS,
  BOOKS_LINE_LABELS,
  canConfirm,
  connectorMessage,
  formatFromFileName,
  statusLabel,
  tieOuts,
  unmappedLedgers,
  type BooksImportDetail,
  type BooksImportSummary,
  type BooksLine,
  type TallyHandshake,
} from '../../../../lib/books';
import type { CanvasData } from '../../../../lib/canvas-data';
import { CanvasBooksForm3cd } from './canvas-books-form-3cd';
import { CanvasBooksScheduleIii } from './canvas-books-schedule-iii';
import { CanvasBusinessFacts } from './canvas-business-facts';
import { problemText } from '../../../../lib/workbench';

const API = '/api/v1';

/**
 * Books lens: a Tally trial balance imported as a proposal (R12). The preparer reviews the
 * accounting tie-outs, classifies ledgers (saved per client) and confirms. Nothing here computes
 * tax, and nothing is written back to Tally (R14).
 */
export function CanvasBooksDrawer({ data }: { data: CanvasData }) {
  const caseId = data.taxCase.id;
  const editable = data.taxCase.status !== 'CANCELLED';
  const base = `${API}/tax-cases/${caseId}/books`;

  const [handshake, setHandshake] = useState<TallyHandshake | null>(null);
  const [imports, setImports] = useState<BooksImportSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<BooksImportDetail | null>(null);
  const [draft, setDraft] = useState<Record<string, BooksLine>>({});
  const [unmappedOnly, setUnmappedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    const response = await apiFetch(`${base}/imports`);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    const body = (await response.json()) as { items: BooksImportSummary[] };
    setImports(body.items);
    setSelectedId((current) => current ?? body.items[0]?.id ?? null);
  }, [base]);

  useEffect(() => {
    void (async () => {
      try {
        const response = await apiFetch(`${base}/connector`);
        if (response.ok) setHandshake((await response.json()) as TallyHandshake);
      } catch {
        setHandshake({ status: 'UNREACHABLE' });
      }
      await loadList();
    })();
  }, [base, loadList]);

  const loadDetail = useCallback(
    async (importId: string) => {
      const response = await apiFetch(`${base}/imports/${importId}`);
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const body = (await response.json()) as BooksImportDetail;
      setDetail(body);
      setDraft(Object.fromEntries(body.mappings.map((m) => [m.ledgerName, m.line])));
    },
    [base],
  );

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const format = formatFromFileName(file.name);
    if (!format) {
      setError('Choose a .json or .csv trial balance export.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch(`${base}/imports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, content: await file.text() }),
      });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const created = (await response.json()) as BooksImportSummary;
      setMessage(`Imported ${created.ledgerCount} ledgers as a proposal. Review, then confirm.`);
      setSelectedId(created.id);
      await loadList();
      await loadDetail(created.id);
    } finally {
      setBusy(false);
    }
  }

  async function pullFromConnector() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch(`${base}/imports/from-connector`, { method: 'POST' });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const created = (await response.json()) as BooksImportSummary;
      setSelectedId(created.id);
      await loadList();
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`${base}/imports/${detail.id}/confirm`, { method: 'POST' });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      setMessage(
        'Books confirmed. Answer the business questions below, then take a new input snapshot.',
      );
      await loadList();
      await loadDetail(detail.id);
    } finally {
      setBusy(false);
    }
  }

  async function saveClassification() {
    const mappings = Object.entries(draft).map(([ledgerName, line]) => ({ ledgerName, line }));
    if (mappings.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`${base}/mappings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings }),
      });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      setMessage(`Saved ${mappings.length} ledger classification(s) for this client.`);
      if (detail) await loadDetail(detail.id);
    } finally {
      setBusy(false);
    }
  }

  const visibleLedgers = useMemo(() => {
    if (!detail) return [];
    if (!unmappedOnly) return detail.ledgers;
    const live = Object.entries(draft).map(([ledgerName, line]) => ({ ledgerName, line }));
    return unmappedLedgers(detail.ledgers, live);
  }, [detail, draft, unmappedOnly]);

  // Proposals from group and ledger name for ledgers the client has not mapped. Nothing is applied
  // until the preparer uses a suggestion and saves, and last year's saved mapping is never overridden.
  const suggestions = useMemo(
    () => (detail ? suggestForLedgers(detail.ledgers, detail.mappings) : []),
    [detail],
  );
  const suggestionFor = useMemo(
    () => new Map(suggestions.map((row) => [row.ledgerName, row])),
    [suggestions],
  );
  const openSuggestions = suggestions.filter((row) => draft[row.ledgerName] === undefined);
  const confident = openSuggestions.filter((row) => row.confidence === 'HIGH');

  function applySuggestions(rows: typeof suggestions) {
    setDraft((current) => {
      const next = { ...current };
      for (const row of rows)
        if (next[row.ledgerName] === undefined) next[row.ledgerName] = row.line as BooksLine;
      return next;
    });
    setMessage(
      `${rows.length} suggested classification(s) filled in. Review them, then save; nothing is saved yet.`,
    );
  }

  const connectorUsable = handshake?.status === 'AVAILABLE' && Boolean(handshake.companyName);

  return (
    <div className="canvas-books">
      <p className="canvas-faint canvas-small" role="status">
        {connectorMessage(handshake)}
      </p>
      {error ? (
        <p role="alert" className="canvas-small">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="canvas-small" role="status">
          {message}
        </p>
      ) : null}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="canvas-drawer-btn canvas-primary" aria-disabled={!editable || busy}>
          Import trial balance file
          <input
            type="file"
            accept=".json,.csv"
            aria-label="Trial balance file"
            disabled={!editable || busy}
            onChange={(event) => void onFile(event)}
            style={{ display: 'none' }}
          />
        </label>
        <button
          type="button"
          className="canvas-drawer-btn"
          disabled={!editable || busy || !connectorUsable}
          title={
            connectorUsable
              ? undefined
              : 'Available once the connector reports exactly one open company'
          }
          onClick={() => void pullFromConnector()}
        >
          Pull from Tally
        </button>
      </div>
      <p className="canvas-faint canvas-small">
        An import is a proposal until you confirm it. The books period must equal this case&apos;s
        period.
      </p>

      {imports.length === 0 ? (
        <p className="canvas-faint">No books imported for this case yet.</p>
      ) : (
        <ul className="canvas-list" aria-label="Imported snapshots">
          {imports.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="canvas-drawer-btn"
                aria-pressed={item.id === selectedId}
                onClick={() => setSelectedId(item.id)}
              >
                {item.companyName} · {item.periodStart} to {item.periodEnd} · {item.ledgerCount}{' '}
                ledgers · {statusLabel(item.status)}
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail ? (
        <section aria-label="Snapshot detail">
          <h3>{detail.companyName}</h3>
          <p className="canvas-faint canvas-small">
            {statusLabel(detail.status)} · SHA-256 {detail.snapshotSha256.slice(0, 12)}…
          </p>
          <ul className="canvas-list" aria-label="Tie-outs">
            {tieOuts(detail.statements).map((tie) => (
              <li key={tie.label} data-ok={tie.ok}>
                {tie.ok ? '✓' : '✗'} {tie.label}: <span className="canvas-num">{tie.value}</span>
              </li>
            ))}
          </ul>
          {detail.statements.unclassifiedGroups.length > 0 ? (
            <p className="canvas-small" role="alert">
              Ledgers in unrecognised groups are left out of the statements:{' '}
              {detail.statements.unclassifiedGroups.join(', ')}.
            </p>
          ) : null}

          {openSuggestions.length > 0 ? (
            <p className="canvas-small" role="status">
              {openSuggestions.length} ledger(s) have a suggested line.{' '}
              <button
                type="button"
                className="canvas-drawer-btn"
                disabled={!editable || busy || confident.length === 0}
                onClick={() => applySuggestions(confident)}
              >
                Use the {confident.length} confident suggestion(s)
              </button>{' '}
              <button
                type="button"
                className="canvas-drawer-btn"
                disabled={!editable || busy}
                onClick={() => applySuggestions(openSuggestions)}
              >
                Use all {openSuggestions.length}
              </button>
            </p>
          ) : null}
          <label className="canvas-small">
            <input
              type="checkbox"
              checked={unmappedOnly}
              onChange={(event) => setUnmappedOnly(event.target.checked)}
            />{' '}
            Unmapped ledgers only
          </label>
          <table className="canvas-table" aria-label="Trial balance">
            <thead>
              <tr>
                <th>Ledger</th>
                <th>Tally group</th>
                <th>Closing</th>
                <th>Classification</th>
                <th>Suggestion</th>
              </tr>
            </thead>
            <tbody>
              {visibleLedgers.slice(0, 500).map((ledger) => (
                <tr key={ledger.ledgerName}>
                  <td>{ledger.ledgerName}</td>
                  <td>{ledger.tallyGroup}</td>
                  <td className="canvas-num">
                    {ledger.closing.amount} {ledger.closing.side}
                  </td>
                  <td>
                    <select
                      aria-label={`Classification of ${ledger.ledgerName}`}
                      value={draft[ledger.ledgerName] ?? ''}
                      disabled={!editable || busy}
                      onChange={(event) => {
                        const line = event.target.value as BooksLine | '';
                        setDraft((current) => {
                          const next = { ...current };
                          if (line === '') delete next[ledger.ledgerName];
                          else next[ledger.ledgerName] = line;
                          return next;
                        });
                      }}
                    >
                      <option value="">Unmapped</option>
                      {BOOKS_LINE_GROUPS.map((group) => (
                        <optgroup key={group.label} label={group.label}>
                          {group.lines.map((line) => (
                            <option key={line} value={line}>
                              {BOOKS_LINE_LABELS[line]}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </td>
                  <td className="canvas-small">
                    {draft[ledger.ledgerName] === undefined &&
                    suggestionFor.has(ledger.ledgerName) ? (
                      <>
                        {BOOKS_LINE_LABELS[suggestionFor.get(ledger.ledgerName)!.line as BooksLine]}{' '}
                        <span className="canvas-faint">
                          ({suggestionFor.get(ledger.ledgerName)!.confidence.toLowerCase()})
                        </span>{' '}
                        <button
                          type="button"
                          className="canvas-drawer-btn"
                          disabled={!editable || busy}
                          onClick={() => applySuggestions([suggestionFor.get(ledger.ledgerName)!])}
                        >
                          Use
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleLedgers.length > 500 ? (
            <p className="canvas-faint canvas-small">
              Showing the first 500 of {visibleLedgers.length} ledgers.
            </p>
          ) : null}

          <CanvasBooksScheduleIii
            ledgers={detail.ledgers}
            mapping={draft}
            facts={data.facts as unknown as Parameters<typeof CanvasBooksScheduleIii>[0]['facts']}
          />

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="canvas-drawer-btn"
              disabled={!editable || busy || Object.keys(draft).length === 0}
              onClick={() => void saveClassification()}
            >
              Save classification
            </button>
            <button
              type="button"
              className="canvas-drawer-btn canvas-primary"
              disabled={!editable || busy || !canConfirm(detail)}
              title={
                detail.statements.trialBalance.difference !== '0.00'
                  ? 'The trial balance does not balance; re-export it from the books'
                  : undefined
              }
              onClick={() => void confirm()}
            >
              Confirm books
            </button>
          </div>
          <p className="canvas-faint canvas-small">
            Each ledger is placed on a trading, profit and loss or balance sheet line. The ITR-3
            draft is built from these placements once the books are confirmed and the closing stock
            is entered. The Form 3CD draft below uses the latest computation.
          </p>
        </section>
      ) : null}
      <CanvasBusinessFacts data={data} />
      <CanvasBooksForm3cd data={data} />
    </div>
  );
}

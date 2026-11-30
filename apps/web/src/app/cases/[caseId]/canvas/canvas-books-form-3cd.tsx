'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';
import { formatInr } from '../../../../lib/format-inr';
import { problemText } from '../../../../lib/workbench';

type Draft = components['schemas']['Form3cdDraft'];
type Row = components['schemas']['Form3cdRow'];

const STATUS_LABEL: Record<string, string> = {
  AVAILABLE: 'Complete from the data',
  PARTIAL: 'Partly from the data',
  NOT_AVAILABLE: 'Not available',
};

function RowLine({ row }: { row: Row }) {
  const columns = row.columns ? Object.entries(row.columns) : [];
  return (
    <>
      <tr>
        <td>
          <b>{row.code}</b> {row.label}
          {row.status === 'REFERENCE' ? (
            <span className="canvas-faint"> (reference only)</span>
          ) : null}
        </td>
        <td className="canvas-num">
          {row.amount !== undefined ? formatInr(row.amount, true) : 'Not available'}
        </td>
      </tr>
      {columns.length > 0 ? (
        <tr>
          <td colSpan={2} className="canvas-faint canvas-small">
            {columns.map(([name, value]) => `${name}: ${value}`).join(' · ')}
          </td>
        </tr>
      ) : null}
      {row.note || row.sources.length > 0 ? (
        <tr>
          <td colSpan={2} className="canvas-faint canvas-small">
            {row.note ? <>{row.note} </> : null}
            {row.sources.length > 0 ? (
              <>
                Source:{' '}
                {row.sources
                  .map((source) => `${source.kind.toLowerCase().replace('_', ' ')} ${source.ref}`)
                  .join('; ')}
              </>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/**
 * Form 3CD particulars drafted from the same confirmed books and business-income computation as the
 * ITR-3 (nothing is typed twice). A draft for a chartered accountant: it is not an audit report and
 * there is deliberately no signing, export or filing here (R11, R14). Printing is the browser's own.
 */
export function CanvasBooksForm3cd({ data }: { data: CanvasData }) {
  const run = latestRunWithOutput(data.runs);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    if (!run) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `/api/v1/tax-cases/${data.taxCase.id}/calculations/${run.id}/form-3cd`,
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      setDraft((await response.json()) as Draft);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Form 3CD draft" className="canvas-form3cd">
      <div
        className="canvas-form3cd-controls"
        style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
      >
        <h3 style={{ margin: 0 }}>Form 3CD draft</h3>
        <button
          type="button"
          className="canvas-drawer-btn"
          disabled={busy || !run}
          title={run ? undefined : 'Compute the case first; the draft uses the latest run'}
          onClick={() => void load()}
        >
          {draft ? 'Refresh draft' : 'Draft Form 3CD'}
        </button>
        {draft ? (
          <button type="button" className="canvas-drawer-btn" onClick={() => window.print()}>
            Print
          </button>
        ) : null}
      </div>
      {!run ? (
        <p className="canvas-faint canvas-small">
          No computation yet. The draft is built from a saved run of the case.
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {draft ? (
        <div className="canvas-form3cd-sheet">
          <p role="note" className="canvas-form3cd-notice">
            <b>DRAFT, NOT AN AUDIT REPORT.</b> {draft.notice}
          </p>
          <p className="canvas-faint canvas-small">
            {draft.numberingNote} ({draft.numberingAssumption})
          </p>
          {draft.books ? (
            <p className="canvas-small">
              Books of {draft.books.companyName}, {draft.books.periodStart} to{' '}
              {draft.books.periodEnd}; snapshot {draft.books.snapshotSha256.slice(0, 12)}…
            </p>
          ) : null}
          {draft.state === 'NO_BOOKS_BUSINESS' ? (
            <p>
              This run has no business income on regular books, so there are no particulars to
              draft.
            </p>
          ) : null}
          {draft.clauses.map((clause) => (
            <table
              key={clause.number}
              className="canvas-table"
              aria-label={`Clause ${clause.number}`}
            >
              <thead>
                <tr>
                  <th scope="col">
                    Clause {clause.number}. {clause.title}
                    <div className="canvas-faint canvas-small">
                      {clause.provision} · {STATUS_LABEL[clause.status]}
                    </div>
                  </th>
                  <th scope="col" className="canvas-num">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {clause.reason ? (
                  <tr>
                    <td colSpan={2} className="canvas-faint canvas-small">
                      {clause.reason}
                    </td>
                  </tr>
                ) : null}
                {clause.rows.map((row, index) => (
                  <RowLine key={`${row.code}-${index}`} row={row} />
                ))}
              </tbody>
            </table>
          ))}
          {draft.unplaced.length > 0 ? (
            <table className="canvas-table" aria-label="Adjustments not placed in a clause">
              <thead>
                <tr>
                  <th scope="col">Adjustments no clause above carries</th>
                  <th scope="col" className="canvas-num">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {draft.unplaced.map((entry, index) => (
                  <tr key={`${entry.section}-${index}`}>
                    <td>
                      {entry.section} ({entry.direction.toLowerCase()}){' '}
                      <span className="canvas-faint canvas-small">{entry.reason}</span>
                    </td>
                    <td className="canvas-num">{formatInr(entry.amount, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <p className="canvas-faint canvas-small">
            To be reviewed, completed and, if the audit is yours, signed by the chartered accountant
            on the e-filing portal. This screen does not sign, certify or file anything.
          </p>
        </div>
      ) : null}
    </section>
  );
}

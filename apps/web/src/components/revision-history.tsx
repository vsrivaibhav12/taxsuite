'use client';

import { useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText, utcTimestamp } from '../lib/workbench';

type InputRevision = components['schemas']['InputRevision'];

const FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  headCode: 'Income head',
  subheadCode: 'Category code',
  sourceName: 'Source name',
  grossAmount: 'Gross amount',
  exemptAmount: 'Exempt amount',
  taxableAmount: 'Taxable amount',
  description: 'Note',
  details: 'Details',
  sourceDocumentId: 'Source document',
  sourceReference: 'Source reference',
  provisionCode: 'Provision',
  claimedAmount: 'Amount claimed',
  eligibleAmount: 'Eligible amount',
  approvedAmount: 'Approved amount',
  evidenceStatus: 'Evidence status',
  reviewerNote: 'Reviewer note',
  creditType: 'Kind of credit',
  amountClaimed: 'Amount claimed',
  amountMatched: 'Matched amount',
  deductorOrBank: 'Deductor or bank',
  challanOrReference: 'Certificate or challan reference',
  paymentDate: 'Date',
});

const ACTION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  CREATE: 'Created',
  UPDATE: 'Changed',
  DELETE: 'Removed',
});

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

/** Values are shown as recorded: text as text, anything structured as compact JSON. */
export function revisionValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

export function RevisionHistory({
  caseId,
  entityType,
  entityId,
  heading,
  onClose,
}: {
  caseId: string;
  entityType: InputRevision['entityType'];
  entityId: string;
  heading: string;
  onClose: () => void;
}) {
  const [items, setItems] = useState<InputRevision[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError(null);
    const query = new URLSearchParams({ entityType, entityId, limit: '100' });
    void (async () => {
      try {
        const response = await apiFetch(`/api/v1/tax-cases/${caseId}/input-revisions?${query}`);
        if (!response.ok) throw new Error(await problemText(response));
        const body = (await response.json()) as { items: InputRevision[] };
        if (!cancelled) setItems(body.items);
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : String(failure));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [caseId, entityType, entityId]);

  return (
    <section className="wizard-subsection revision-history" aria-label={`History of ${heading}`}>
      <div className="income-editor-head">
        <div>
          <h3>History · {heading}</h3>
          <p className="small muted">
            Read-only. Every change is kept as a separate record, newest first; nothing here can be
            edited or deleted.
          </p>
        </div>
        <button type="button" className="secondary" onClick={onClose}>
          Close history
        </button>
      </div>
      {error ? (
        <p className="problem" role="alert">
          History is unavailable: {error}
        </p>
      ) : null}
      {!error && items === null ? (
        <p className="small muted" role="status">
          Loading history…
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="muted">No history is recorded for this entry.</p>
      ) : null}
      {items && items.length > 0 ? (
        <div className="table-scroll">
          <table className="trace-table" aria-label={`History of ${heading}`}>
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Action</th>
                <th scope="col">When (UTC)</th>
                <th scope="col">By</th>
                <th scope="col">Source</th>
                <th scope="col">Previous → new</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="numeric">{item.version ?? '—'}</td>
                  <td>{ACTION_LABELS[item.action] ?? item.action}</td>
                  <td>{utcTimestamp(item.occurredAt)}</td>
                  <td>{item.actor.name ?? item.actor.id ?? 'Unknown'}</td>
                  <td>
                    {item.sourceReference ?? '—'}
                    {item.sourceDocumentId ? ' · linked document' : ''}
                  </td>
                  <td>
                    {item.changes.length === 0 ? (
                      <span className="muted">No field changed</span>
                    ) : (
                      <ul className="revision-changes">
                        {item.changes.map((change) => (
                          <li key={change.field}>
                            <strong>{fieldLabel(change.field)}</strong>:{' '}
                            <span>{revisionValue(change.before)}</span> →{' '}
                            <span>{revisionValue(change.after)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

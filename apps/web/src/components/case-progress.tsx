'use client';

import { useState } from 'react';
import { apiFetch } from '../lib/api';
import { nextProgressStep, waitingMessage } from '../lib/case-progress';
import { caseStatusClass, caseStatusLabel, problemText } from '../lib/workbench';

const API = '/api/v1';

/**
 * Moves the case along the preparer workflow through the existing versioned
 * case PATCH (If-Match). The server decides whether the move is allowed, so a
 * refusal is shown as returned rather than predicted here.
 */
export function CaseProgress({
  caseId,
  status,
  etag,
  onChanged,
}: {
  caseId: string;
  status: string;
  etag: string | null;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = nextProgressStep(status);
  const waiting = waitingMessage(status);

  async function advance(target: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/merge-patch+json',
          ...(etag ? { 'if-match': etag } : {}),
        },
        body: JSON.stringify({ status: target }),
      });
      if (!response.ok) {
        setError(
          response.status === 412
            ? 'The case changed since this page loaded. Refresh the workspace and try again.'
            : await problemText(response),
        );
        return;
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="progress-heading">
      <h2 id="progress-heading">Case status</h2>
      <p>
        Current status:{' '}
        <span className={`state ${caseStatusClass(status)}`}>{caseStatusLabel(status)}</span>
      </p>
      {waiting ? <p className="muted">{waiting}</p> : null}
      {step ? (
        <div className="wizard-inline-actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void advance(step.target)}
          >
            {busy ? 'Saving…' : step.label}
          </button>
          <span className="small muted">{step.hint}</span>
        </div>
      ) : null}
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

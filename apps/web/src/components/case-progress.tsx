'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { nextProgressStep, waitingMessage } from '../lib/case-progress';
import { caseStatusClass, caseStatusLabel, problemText } from '../lib/workbench';

type Submission = components['schemas']['CaseReadiness']['submission'];
type Section = components['schemas']['ReadinessSection'];

const API = '/api/v1';

/**
 * Moves the case along the preparer workflow through the existing versioned
 * case PATCH (If-Match). The server re-assesses readiness on the transition to
 * READY_FOR_REVIEW and refuses it with the reasons; the reasons shown here come
 * from the same server assessment, and the button is only a convenience.
 */
export function CaseProgress({
  caseId,
  status,
  etag,
  submission,
  sectionLink,
  onChanged,
}: {
  caseId: string;
  status: string;
  etag: string | null;
  submission: Submission | null;
  sectionLink: (section: Section) => string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = nextProgressStep(status);
  const waiting = waitingMessage(status);
  const submitting = step?.target === 'READY_FOR_REVIEW';
  const blocked = submitting && submission !== null && !submission.allowed;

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
            disabled={busy || blocked}
            onClick={() => void advance(step.target)}
          >
            {busy ? 'Saving…' : step.label}
          </button>
          <span className="small muted">{step.hint}</span>
        </div>
      ) : null}
      {blocked && submission ? (
        <div className="notice" role="status" data-testid="submission-blocked">
          <p>
            <strong>Not ready to submit.</strong> The server checks these before it accepts a
            submission:
          </p>
          <ul>
            {submission.reasons.map((reason) => (
              <li key={reason.code}>
                {reason.message} <a href={sectionLink(reason.section)}>Open</a>
              </li>
            ))}
          </ul>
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

'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { nextProgressStep, waitingMessage } from '../../../../lib/case-progress';
import { caseStatusLabel, problemText } from '../../../../lib/workbench';

type Submission = components['schemas']['CaseReadiness']['submission'];

/**
 * Compact case-lifecycle control for the canvas top bar. It offers exactly the
 * same forward step as the legacy workspace (the server owns the transition map
 * and refuses anything not allowed); when the submit-for-review guard blocks
 * the step, the reasons live in the Review & Sign drawer, so the control points
 * there instead of duplicating them.
 */
export function CanvasCaseAdvance({
  caseId,
  status,
  etag,
  submission,
  onAdvanced,
  onShowBlockers,
}: {
  caseId: string;
  status: string;
  etag: string | null;
  submission: Submission | null;
  onAdvanced: () => void;
  onShowBlockers: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = nextProgressStep(status);
  const blocked = step?.target === 'READY_FOR_REVIEW' && submission !== null && !submission.allowed;

  async function advance(target: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/v1/tax-cases/${caseId}`, {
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
            ? 'The case changed since it loaded. Reload and try again.'
            : await problemText(response),
        );
        return;
      }
      onAdvanced();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="canvas-advance" role="group" aria-label="Case status and next step">
      <span className="canvas-chip" title={waitingMessage(status) ?? 'Case status'}>
        {caseStatusLabel(status)}
      </span>
      {step ? (
        <button
          type="button"
          className="canvas-drawer-btn"
          disabled={busy}
          title={blocked ? 'Open Review & Sign to see what blocks submission' : step.hint}
          onClick={() => {
            setError(null);
            if (blocked) onShowBlockers();
            else void advance(step.target);
          }}
        >
          {busy ? 'Saving…' : blocked ? `${step.label} — blocked` : step.label}
        </button>
      ) : null}
      {error ? (
        <span className="canvas-hint" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

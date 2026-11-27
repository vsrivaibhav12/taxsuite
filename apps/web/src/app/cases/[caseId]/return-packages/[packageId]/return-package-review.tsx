'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../../lib/api';
import { problemText } from '../../../../../lib/workbench';
import { formatDateTime } from '../../../../../lib/format-date';

type Package = components['schemas']['ReturnReviewPackage'];
type Decision = 'APPROVED' | 'REJECTED';

export function ReturnPackageReview({ caseId, packageId }: { caseId: string; packageId: string }) {
  const [pkg, setPkg] = useState<Package | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>('APPROVED');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await apiFetch(`/api/v1/tax-cases/${caseId}/return-packages/${packageId}`);
    if (!response.ok) {
      setLoadError(await problemText(response));
      return;
    }
    setPkg((await response.json()) as Package);
  }, [caseId, packageId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!pkg || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `/api/v1/tax-cases/${caseId}/return-packages/${packageId}/reviews`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // The hash sent is the one on screen, so a replaced package is refused.
          body: JSON.stringify({ decision, note: note.trim(), payloadSha256: pkg.payloadSha256 }),
        },
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      setNote('');
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <main id="main-content" className="review-shell">
        <p className="problem" role="alert">
          The review package could not be loaded: {loadError}
        </p>
      </main>
    );
  }
  if (!pkg) {
    return (
      <main id="main-content" className="review-shell">
        <p>Loading the review package…</p>
      </main>
    );
  }

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">Frozen review package · {pkg.formCode}</p>
          <h1>Version {pkg.version}</h1>
          <p className="lede">
            Frozen {formatDateTime(pkg.createdAt)} · adapter {pkg.adapterVersion} · schema{' '}
            {pkg.schemaRelease.schemaVersion} ({pkg.schemaRelease.approvalStatus.toLowerCase()})
          </p>
        </div>
        <span className="badge badge-danger">NOT FOR FILING</span>
      </header>

      <p className="notice notice-danger" role="alert">
        {pkg.disclaimer}
      </p>

      {pkg.superseded ? (
        <p className="notice" role="status">
          A newer version of this draft exists. Reviews of this version no longer count and it can
          no longer be reviewed.
        </p>
      ) : null}

      <section className="panel" aria-label="Pinned provenance">
        <h2>Exactly what was frozen</h2>
        <dl className="hash-grid">
          <dt>Payload</dt>
          <dd>sha256 {pkg.payloadSha256}</dd>
          <dt>Schema</dt>
          <dd>sha256 {pkg.schemaRelease.schemaSha256}</dd>
          <dt>Schema issues</dt>
          <dd>{pkg.validationIssueCount} (identity and verification gaps are expected)</dd>
        </dl>
      </section>

      <section className="panel" aria-label="Release gates">
        <h2>Why this cannot be filed</h2>
        <ul className="plain-list">
          {pkg.gates.map((gate) => (
            <li key={gate.id}>
              <strong>
                {gate.status === 'PASSED' ? '✔' : gate.status === 'UNVERIFIED' ? '◐' : '✖'}
              </strong>{' '}
              {gate.label}
              <br />
              <span className="muted small">{gate.detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="Reviews">
        <h2>Reviews</h2>
        {pkg.reviews.length === 0 ? (
          <p className="muted">No one has reviewed this version.</p>
        ) : (
          <ul className="plain-list">
            {pkg.reviews.map((review) => (
              <li key={review.id}>
                <strong>{review.decision === 'APPROVED' ? 'Acknowledged' : 'Rejected'}</strong> —{' '}
                {review.label}
                <br />
                <span className="muted small">
                  {formatDateTime(review.decidedAt)} · {review.note}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!pkg.superseded && !pkg.activeReview ? (
          <form onSubmit={submit} aria-label="Record a review">
            <p className="lede">
              Record that you read exactly the payload with the hash above. The preparer cannot
              review their own package. This is not a filing approval.
            </p>
            {error ? (
              <p className="problem" role="alert">
                {error}
              </p>
            ) : null}
            <label className="field">
              <span>Decision</span>
              <select
                value={decision}
                onChange={(event) => setDecision(event.target.value as Decision)}
              >
                <option value="APPROVED">Acknowledge as read and correct</option>
                <option value="REJECTED">Reject</option>
              </select>
            </label>
            <label className="field">
              <span>Note</span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
            </label>
            <button type="submit" disabled={busy || note.trim().length < 5}>
              {busy ? 'Recording…' : 'Record review'}
            </button>
          </form>
        ) : null}
      </section>

      <section className="panel" aria-label="Frozen payload">
        <h2>Frozen payload</h2>
        {pkg.payload ? (
          <>
            <p className="muted small">Shown masked. The hash above covers the unmasked payload.</p>
            <details>
              <summary>Show JSON</summary>
              <pre className="json-view">{JSON.stringify(pkg.payload, null, 2)}</pre>
            </details>
          </>
        ) : (
          <p className="muted">Your role cannot read identity data, so the payload is withheld.</p>
        )}
      </section>

      <p>
        <a href={`/cases/${caseId}/calculations/${pkg.runId}/return-draft`}>Back to the draft</a>
      </p>
    </main>
  );
}

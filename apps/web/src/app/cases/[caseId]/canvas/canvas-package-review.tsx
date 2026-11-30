'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';
import { problemText } from '../../../../lib/workbench';
import { formatDateTime } from '../../../../lib/format-date';
import { CanvasPackageFiling } from './canvas-package-filing';

type Package = components['schemas']['ReturnReviewPackage'];
type Decision = 'APPROVED' | 'REJECTED';

const API = '/api/v1';

function defaultPackageId(packages: CanvasData['packages']): string | null {
  return (
    packages.find((pkg) => pkg.current && !pkg.superseded)?.id ??
    packages.find((pkg) => !pkg.superseded)?.id ??
    packages[0]?.id ??
    null
  );
}

/**
 * Freeze, inspect and review frozen return packages without leaving the
 * canvas. Freeze and review use exactly the endpoints the dedicated pages use;
 * the server still owns the gates. A review records that the exact payload hash
 * was read; validation, sign-off, JSON download and the portal acknowledgement
 * live in `CanvasPackageFiling`, which only calls the lifecycle endpoints.
 */
export function CanvasPackageReview({
  caseId,
  packages,
  runs,
  locked,
  onChanged,
}: {
  caseId: string;
  packages: CanvasData['packages'];
  runs: CanvasData['runs'];
  locked: boolean;
  onChanged: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(() => defaultPackageId(packages));
  const [detail, setDetail] = useState<Package | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>('APPROVED');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const run = latestRunWithOutput(runs);

  useEffect(() => {
    setSelectedId((current) => {
      if (current && packages.some((pkg) => pkg.id === current)) return current;
      return defaultPackageId(packages);
    });
  }, [packages]);

  const load = useCallback(
    async (packageId: string) => {
      const seq = ++loadSeqRef.current;
      setLoadError(null);
      try {
        const response = await apiFetch(`${API}/tax-cases/${caseId}/return-packages/${packageId}`);
        if (seq !== loadSeqRef.current) return;
        if (!response.ok) {
          setDetail(null);
          setLoadError(await problemText(response));
          return;
        }
        const body = (await response.json()) as Package;
        if (seq !== loadSeqRef.current) return;
        setDetail(body);
      } catch (failure) {
        if (seq !== loadSeqRef.current) return;
        setDetail(null);
        setLoadError(failure instanceof Error ? failure.message : String(failure));
      }
    },
    [caseId],
  );

  useEffect(() => {
    if (!selectedId) {
      loadSeqRef.current += 1;
      setDetail(null);
      setLoadError(null);
      return;
    }
    void load(selectedId);
  }, [selectedId, load]);

  async function freeze() {
    if (!run) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch(
        `${API}/tax-cases/${caseId}/calculations/${run.id}/return-packages`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const created = (await response.json()) as Package;
      setSelectedId(created.id);
      setDetail(created);
      setNotice(
        response.status === 201
          ? `Frozen as version ${created.version}.`
          : `This exact draft is already frozen as version ${created.version}.`,
      );
      onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API}/tax-cases/${caseId}/return-packages/${detail.id}/reviews`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            decision,
            note: note.trim(),
            payloadSha256: detail.payloadSha256,
          }),
        },
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      setNote('');
      setNotice('Review recorded against the payload hash.');
      await load(detail.id);
      onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="canvas-packagereview">
      {run && !locked ? (
        <p className="canvas-small">
          <button
            type="button"
            className="canvas-drawer-btn"
            disabled={busy}
            onClick={() => void freeze()}
          >
            {busy ? 'Freezing…' : `Freeze draft from run #${run.runSequence}`}
          </button>{' '}
          <span className="canvas-faint">Frozen drafts are encrypted and pinned to a hash.</span>
        </p>
      ) : null}
      {locked ? (
        <p className="canvas-faint canvas-small">This case is locked; nothing can freeze.</p>
      ) : null}
      {!run && !locked ? (
        <p className="canvas-faint canvas-small">
          No stored run with output yet; nothing to freeze.
        </p>
      ) : null}

      {notice ? (
        <p className="canvas-banner" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="canvas-hint" role="alert">
          {error}
        </p>
      ) : null}

      {packages.length > 0 ? (
        <label className="canvas-field">
          Frozen package
          <select
            value={selectedId ?? ''}
            onChange={(event) => {
              setDetail(null);
              setNotice(null);
              setSelectedId(event.target.value || null);
            }}
          >
            {packages.map((pkg) => (
              <option key={pkg.id} value={pkg.id}>
                v{pkg.version} · {pkg.formCode}
                {pkg.current ? ' · current' : ''}
                {pkg.superseded ? ' · superseded' : ''}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="canvas-faint">No return package has been frozen for this case.</p>
      )}

      {loadError ? <p className="canvas-faint">{loadError}</p> : null}

      {detail ? (
        <div className="canvas-package-detail">
          <dl className="canvas-fields">
            <div>
              <dt>Payload SHA-256</dt>
              <dd className="canvas-mono">{detail.payloadSha256.slice(0, 16)}…</dd>
            </div>
            <div>
              <dt>Schema</dt>
              <dd>
                {detail.schemaRelease.schemaReleaseId} ({detail.schemaRelease.schemaVersion},{' '}
                {detail.schemaRelease.approvalStatus.toLowerCase()})
              </dd>
            </div>
            <div>
              <dt>Schema issues</dt>
              <dd>{detail.validationIssueCount}</dd>
            </div>
          </dl>

          <h4>Release gates</h4>
          <ul className="canvas-check">
            {detail.gates.map((gate) => (
              <li
                key={gate.id}
                data-tone={
                  gate.status === 'PASSED' ? 'ok' : gate.status === 'UNVERIFIED' ? 'warn' : 'bad'
                }
              >
                {gate.label} — <span className="canvas-faint">{gate.detail}</span>
              </li>
            ))}
          </ul>

          <h4>Reviews</h4>
          {detail.reviews.length === 0 ? (
            <p className="canvas-faint canvas-small">No one has reviewed this version.</p>
          ) : (
            <ul className="canvas-list">
              {detail.reviews.map((review) => (
                <li key={review.id}>
                  <span>
                    {review.decision === 'APPROVED' ? 'Acknowledged' : 'Rejected'} — {review.label}
                  </span>
                  <span className="canvas-faint canvas-small">
                    {formatDateTime(review.decidedAt)}
                    {review.note ? ` · ${review.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {!detail.superseded && !detail.activeReview ? (
            <fieldset disabled={busy} className="canvas-review-form">
              <p className="canvas-faint canvas-small">
                Record that you read exactly this payload hash. The preparer cannot review their own
                package. This is not a filing approval.
              </p>
              <label className="canvas-field">
                Decision
                <select
                  value={decision}
                  onChange={(event) => setDecision(event.target.value as Decision)}
                >
                  <option value="APPROVED">Acknowledge as read and correct</option>
                  <option value="REJECTED">Reject</option>
                </select>
              </label>
              <label className="canvas-field">
                Note
                <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
              </label>
              <button
                type="button"
                className="canvas-drawer-btn canvas-primary"
                disabled={busy || note.trim().length < 5}
                onClick={() => void submit()}
              >
                {busy ? 'Recording…' : 'Record review'}
              </button>
            </fieldset>
          ) : detail.superseded ? (
            <p className="canvas-faint canvas-small">
              A newer version exists; reviews of this version no longer count.
            </p>
          ) : (
            <p className="canvas-faint canvas-small">This version has a live review.</p>
          )}

          <CanvasPackageFiling
            packageId={detail.id}
            payloadSha256={detail.payloadSha256}
            locked={locked}
            onChanged={onChanged}
          />

          <p className="canvas-small">
            <a href={`/cases/${caseId}/return-packages/${detail.id}`}>Full package page</a>
          </p>
        </div>
      ) : null}
    </div>
  );
}

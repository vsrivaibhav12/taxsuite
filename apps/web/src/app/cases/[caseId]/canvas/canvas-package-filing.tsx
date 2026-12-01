'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { formatDateTime } from '../../../../lib/format-date';
import { problemText } from '../../../../lib/workbench';

type PackageView = components['schemas']['ReturnPackage'];
type ValidationReport = components['schemas']['ValidationReport'];
type FilingRecord = components['schemas']['FilingRecord'];
type FilingStatus = components['schemas']['FilingRecordInput']['filingStatus'];
type ExpressEligibility = components['schemas']['ExpressEligibility'];

const API = '/api/v1';

const FILING_STATUSES: ReadonlyArray<{ code: FilingStatus; label: string }> = [
  { code: 'SUBMITTED', label: 'Submitted on the portal' },
  { code: 'VERIFICATION_PENDING', label: 'Waiting for e-verification' },
  { code: 'VERIFIED', label: 'E-verified' },
  { code: 'PROCESSED', label: 'Processed by the department' },
  { code: 'DEFECTIVE', label: 'Marked defective' },
  { code: 'REJECTED', label: 'Rejected' },
  { code: 'UNKNOWN', label: 'Status not known' },
];

function filenameFrom(header: string | null, fallback: string): string {
  const match = header ? /filename="([^"]+)"/.exec(header) : null;
  return match?.[1] ?? fallback;
}

/**
 * The last steps of a return, in order: check it against the official schema, have a second
 * person sign it off against the exact payload hash, download the ITD JSON, and record the
 * acknowledgement once the person has filed it on the portal. The server owns every gate; the
 * buttons only call the endpoints and show what the server says. Nothing here files anything.
 */
export function CanvasPackageFiling({
  packageId,
  payloadSha256,
  locked,
  onChanged,
}: {
  packageId: string;
  payloadSha256: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const [view, setView] = useState<PackageView | null>(null);
  const [records, setRecords] = useState<FilingRecord[]>([]);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [express, setExpress] = useState<ExpressEligibility | null>(null);
  const [note, setNote] = useState('');
  const [ackNumber, setAckNumber] = useState('');
  const [ackStatus, setAckStatus] = useState<FilingStatus>('SUBMITTED');
  const [ackNote, setAckNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const [packageResponse, recordsResponse, expressResponse] = await Promise.all([
        apiFetch(`${API}/return-packages/${packageId}`),
        apiFetch(`${API}/return-packages/${packageId}/filing-records`),
        apiFetch(`${API}/return-packages/${packageId}/express-eligibility`),
      ]);
      if (seq !== seqRef.current) return;
      if (!packageResponse.ok) {
        setError(await problemText(packageResponse));
        return;
      }
      setView((await packageResponse.json()) as PackageView);
      // Express is optional: when the check cannot be read the strict flow is all that shows.
      setExpress(
        expressResponse.ok ? ((await expressResponse.json()) as ExpressEligibility) : null,
      );
      if (recordsResponse.ok) {
        const body = (await recordsResponse.json()) as { items: FilingRecord[] };
        if (seq === seqRef.current) setRecords(body.items);
      }
    } catch (failure) {
      if (seq === seqRef.current) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    }
  }, [packageId]);

  useEffect(() => {
    setView(null);
    setRecords([]);
    setReport(null);
    setError(null);
    setNotice(null);
    void load();
  }, [load]);

  async function call(
    label: string,
    action: () => Promise<Response>,
    onOk: (response: Response) => Promise<void>,
  ) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const response = await action();
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      await onOk(response);
      await load();
      onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(null);
    }
  }

  const validate = () =>
    call(
      'validate',
      () => apiFetch(`${API}/return-packages/${packageId}/validate`, { method: 'POST' }),
      async (response) => {
        const body = (await response.json()) as ValidationReport;
        setReport(body);
        setNotice(
          body.status === 'FAILED'
            ? `Validation found ${body.errors.length} error(s).`
            : body.warnings.length > 0
              ? `Validation passed with ${body.warnings.length} warning(s).`
              : 'Validation passed.',
        );
      },
    );

  const decide = (decision: 'APPROVE' | 'REJECT') =>
    call(
      decision,
      () =>
        apiFetch(`${API}/return-packages/${packageId}/approve`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // Binding to the payload hash means a later change voids this sign-off.
          body: JSON.stringify({ decision, note: note.trim(), payloadSha256 }),
        }),
      async () => {
        setNote('');
        setNotice(decision === 'APPROVE' ? 'Signed off on this exact payload.' : 'Rejected.');
      },
    );

  async function saveDownload(response: Response) {
    const blob = await response.blob();
    const name = filenameFrom(
      response.headers.get('content-disposition'),
      `return-package-${view?.formCode ?? 'itr'}-v${view?.packageVersion ?? 1}.json`,
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setNotice(`Downloaded ${name}. Upload it on the income-tax portal yourself.`);
  }

  const download = () =>
    call('download', () => apiFetch(`${API}/return-packages/${packageId}/download`), saveDownload);

  /**
   * One click instead of validate, note, sign off and download. The server re-checks eligibility,
   * keeps the preparer out, binds the sign-off to this payload hash and gates the download, so
   * this only saves clicks.
   */
  const expressSignOff = () =>
    call(
      'express',
      () =>
        apiFetch(`${API}/return-packages/${packageId}/express-approve`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ payloadSha256 }),
        }),
      async () => {
        const file = await apiFetch(`${API}/return-packages/${packageId}/download`);
        if (!file.ok) {
          setError(await problemText(file));
          return;
        }
        await saveDownload(file);
      },
    );

  const recordFiling = () =>
    call(
      'record',
      () =>
        apiFetch(`${API}/return-packages/${packageId}/filing-records`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            filingMode: 'MANUAL_PORTAL',
            filingStatus: ackStatus,
            ...(ackNumber.trim() ? { acknowledgementNumber: ackNumber.trim() } : {}),
            ...(ackNote.trim() ? { note: ackNote.trim() } : {}),
          }),
        }),
      async () => {
        setAckNumber('');
        setAckNote('');
        setNotice('Filing outcome recorded.');
      },
    );

  if (!view) {
    return error ? (
      <p className="canvas-hint" role="alert">
        {error}
      </p>
    ) : (
      <p className="canvas-faint canvas-small">Loading filing steps…</p>
    );
  }

  const approved = view.approvalStatus === 'APPROVED';
  const idle = busy === null;
  const canDecide = !locked && !view.superseded && view.approvalStatus === 'PENDING';

  return (
    <div className="canvas-package-filing">
      <h4>Validate, sign off, download, record</h4>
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

      <ol className="canvas-check">
        <li
          data-tone={
            view.validationStatus === 'FAILED'
              ? 'bad'
              : view.validationStatus === 'NOT_RUN'
                ? 'warn'
                : 'ok'
          }
        >
          Validation: {view.validationStatus.replace(/_/g, ' ').toLowerCase()}{' '}
          <button
            type="button"
            className="canvas-drawer-btn"
            disabled={!idle || view.superseded}
            onClick={() => void validate()}
          >
            {busy === 'validate' ? 'Validating…' : 'Run validation'}
          </button>
        </li>
        <li data-tone={approved ? 'ok' : view.approvalStatus === 'PENDING' ? 'warn' : 'bad'}>
          Sign-off: {view.approvalStatus.toLowerCase()}
        </li>
        <li data-tone={view.exportable ? 'ok' : 'warn'}>
          Download: {view.exportable ? 'ready' : 'not available yet'}
        </li>
      </ol>

      {report && (report.errors.length > 0 || report.warnings.length > 0) ? (
        <ul className="canvas-list">
          {[...report.errors, ...report.warnings].slice(0, 20).map((issue, index) => (
            <li key={`${issue.code}-${issue.path ?? ''}-${index}`}>
              <span>{issue.message}</span>
              <span className="canvas-faint canvas-small">
                {issue.severity.toLowerCase()} Â· {issue.code}
                {issue.path ? ` Â· ${issue.path}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {express && !approved && !locked && !view.superseded ? (
        <div className="canvas-express" data-available={express.available ? 'yes' : 'no'}>
          <h4>Express sign-off</h4>
          {express.available ? (
            <>
              <p className="canvas-faint canvas-small">
                Validates if needed, signs off against this exact payload and downloads it. A person
                other than the preparer still signs, and the server re-checks everything.
              </p>
              <button
                type="button"
                className="canvas-drawer-btn canvas-primary"
                disabled={!idle}
                onClick={() => void expressSignOff()}
              >
                {busy === 'express' ? 'Signing off…' : 'Express: sign off and download'}
              </button>
            </>
          ) : (
            <>
              <p className="canvas-faint canvas-small">
                Express is not available for this return. Use the full steps below.
              </p>
              <ul className="canvas-list" aria-label="Why Express is not available">
                {express.reasons.map((reason) => (
                  <li key={reason.code}>
                    <span>{reason.message}</span>
                    <span className="canvas-faint canvas-small">{reason.code}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {canDecide ? (
        <fieldset disabled={!idle} className="canvas-review-form">
          <p className="canvas-faint canvas-small">
            Sign off only after reading this exact payload. The preparer cannot sign off their own
            package, and any later change voids the sign-off.
          </p>
          <label className="canvas-field">
            Sign-off note
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
          </label>
          <button
            type="button"
            className="canvas-drawer-btn canvas-primary"
            disabled={note.trim().length < 5}
            onClick={() => void decide('APPROVE')}
          >
            {busy === 'APPROVE' ? 'Signing off…' : 'Sign off'}
          </button>{' '}
          <button
            type="button"
            className="canvas-drawer-btn"
            disabled={note.trim().length < 5}
            onClick={() => void decide('REJECT')}
          >
            {busy === 'REJECT' ? 'Rejecting…' : 'Reject'}
          </button>
        </fieldset>
      ) : null}

      <p className="canvas-small">
        <button
          type="button"
          className="canvas-drawer-btn canvas-primary"
          disabled={!idle || !view.exportable}
          onClick={() => void download()}
        >
          {busy === 'download' ? 'Preparing…' : 'Download ITD JSON'}
        </button>
        {!view.exportable ? (
          <span className="canvas-faint"> The open items above must clear first.</span>
        ) : null}
      </p>

      {approved || records.length > 0 ? (
        <>
          <h4>Portal filing record</h4>
          {records.length > 0 ? (
            <ul className="canvas-list">
              {records.map((record) => (
                <li key={record.id}>
                  <span>
                    {record.filingStatus.replace(/_/g, ' ').toLowerCase()}
                    {record.acknowledgementNumber ? ` Â· Ack ${record.acknowledgementNumber}` : ''}
                  </span>
                  <span className="canvas-faint canvas-small">
                    {formatDateTime(record.createdAt)}
                    {record.note ? ` Â· ${record.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="canvas-faint canvas-small">Nothing recorded yet.</p>
          )}
          {approved && !locked ? (
            <fieldset disabled={!idle} className="canvas-review-form">
              <label className="canvas-field">
                Outcome
                <select
                  value={ackStatus}
                  onChange={(event) => setAckStatus(event.target.value as FilingStatus)}
                >
                  {FILING_STATUSES.map((status) => (
                    <option key={status.code} value={status.code}>
                      {status.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="canvas-field">
                Acknowledgement number
                <input
                  value={ackNumber}
                  maxLength={64}
                  onChange={(event) => setAckNumber(event.target.value)}
                />
              </label>
              <label className="canvas-field">
                Filing note
                <textarea
                  value={ackNote}
                  onChange={(event) => setAckNote(event.target.value)}
                  rows={2}
                  maxLength={2000}
                />
              </label>
              <button
                type="button"
                className="canvas-drawer-btn canvas-primary"
                onClick={() => void recordFiling()}
              >
                {busy === 'record' ? 'Recording…' : 'Record outcome'}
              </button>
            </fieldset>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

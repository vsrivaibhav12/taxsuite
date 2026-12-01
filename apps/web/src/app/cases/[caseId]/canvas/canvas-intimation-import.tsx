'use client';

import { useRef, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import {
  MAX_INTIMATION_FILE_BYTES,
  bytesToBase64,
  confidenceLabel,
  diffStatusLabel,
  intimationFormatFor,
  type IntimationIngestRequest,
  type IntimationIngestResult,
} from '../../../../lib/intimation';
import type { CaseNotice } from '../../../../lib/notices';
import { problemText } from '../../../../lib/workbench';

const API = '/api/v1';

interface Props {
  caseId: string;
  canWrite: boolean;
  onRecorded: (notice: CaseNotice) => void;
}

/**
 * Reads a forwarded notice file (.eml, PDF with a text layer, or pasted text) into an
 * UNCONFIRMED proposal. Nothing is sent anywhere; the preparer decides whether to record it in
 * the notices register. The 154 note is a draft to copy and edit.
 */
export function CanvasIntimationImport({ caseId, canWrite, onRecorded }: Props) {
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [request, setRequest] = useState<IntimationIngestRequest | null>(null);
  const [result, setResult] = useState<IntimationIngestResult | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function run(next: IntimationIngestRequest) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch(`${API}/intimations/ingest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const body = (await response.json()) as IntimationIngestResult;
      setRequest(next);
      setResult(body);
      setNote(body.rectificationNote ?? '');
    } catch {
      setError('The notice could not be read. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    const format = intimationFormatFor(file.name);
    if (format === null) {
      setError('Choose a .eml, .pdf or .txt file, or paste the notice text.');
      return;
    }
    if (file.size > MAX_INTIMATION_FILE_BYTES) {
      setError('The file is larger than 5 MB.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const content = format === 'TEXT' ? new TextDecoder().decode(bytes) : bytesToBase64(bytes);
    await run({ format, content, filename: file.name });
    if (fileRef.current) fileRef.current.value = '';
  }

  async function record() {
    if (!result?.registerDraft) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/notices`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          noticeTypeLabel: result.registerDraft.noticeTypeLabel,
          referenceNumber: result.registerDraft.referenceNumber,
          receivedDate: result.registerDraft.receivedDate,
          status: 'OPEN',
          notes: result.registerDraft.notes,
        }),
      });
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      onRecorded((await response.json()) as CaseNotice);
      setMessage('Recorded in the notices register as OPEN. The proposal itself was not stored.');
    } finally {
      setBusy(false);
    }
  }

  const linkedHere = result?.link.status === 'LINKED' && result.link.caseId === caseId;
  const linkedElsewhere = result?.link.status === 'LINKED' && result.link.caseId !== caseId;
  const proposal = result?.proposal;
  const fields: Array<
    [string, { value: string | null; snippet: string | null; confidence: number }]
  > = proposal
    ? [
        ['Notice type', proposal.noticeKind],
        ['Section', proposal.section],
        ['Assessment year', proposal.assessmentYear],
        ['Notice date', proposal.noticeDate],
        ['Response due', proposal.responseDueDate],
        ['DIN', proposal.din],
        ['Reference', proposal.referenceNumber],
        ['PAN (masked)', proposal.panMasked],
      ]
    : [];

  return (
    <div className="canvas-factreview">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Read a forwarded notice</h3>
        <button type="button" className="canvas-drawer-btn" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Open'}
        </button>
      </div>
      {open ? (
        <>
          <p className="canvas-banner">
            Reads an uploaded .eml, PDF or pasted text. No mailbox or portal is contacted and
            nothing is stored or sent. Everything below is an unconfirmed proposal; compare it with
            the original before relying on it.
          </p>
          {canWrite ? (
            <>
              <label className="canvas-field">
                <span>Notice file (.eml, .pdf with text, .txt)</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".eml,.pdf,.txt"
                  disabled={busy}
                  onChange={(event) => void onFile(event.target.files?.[0])}
                />
              </label>
              <label className="canvas-field">
                <span>Or paste the notice text</span>
                <textarea
                  rows={4}
                  value={pasted}
                  onChange={(event) => setPasted(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="canvas-drawer-btn"
                disabled={busy || pasted.trim().length === 0}
                onClick={() => void run({ format: 'TEXT', content: pasted })}
              >
                {busy ? 'Reading…' : 'Read pasted text'}
              </button>
            </>
          ) : (
            <p className="canvas-hint">Your role cannot import notices.</p>
          )}

          {error ? (
            <div className="canvas-banner canvas-banner-bad" role="alert">
              {error}
            </div>
          ) : null}
          {message ? (
            <p className="canvas-banner" role="status">
              {message}
            </p>
          ) : null}

          {result && proposal ? (
            <div>
              <h4>Proposal (unconfirmed)</h4>
              <table className="canvas-table" aria-label="Extracted notice fields">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Value</th>
                    <th>Confidence</th>
                    <th>Source line</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map(([label, f]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{f.value ?? '—'}</td>
                      <td>{f.value === null ? '' : confidenceLabel(f.confidence)}</td>
                      <td className="canvas-faint canvas-small">{f.snippet ?? ''}</td>
                    </tr>
                  ))}
                  {proposal.outcome ? (
                    <tr>
                      <td>{proposal.outcome.kind === 'REFUND' ? 'Refund' : 'Demand'}</td>
                      <td>{proposal.outcome.amount}</td>
                      <td>{confidenceLabel(proposal.outcome.confidence)}</td>
                      <td className="canvas-faint canvas-small">{proposal.outcome.snippet}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              {proposal.unreadable.length > 0 ? (
                <p className="canvas-hint" role="status">
                  Not read (left empty, nothing guessed): {proposal.unreadable.join('; ')}
                </p>
              ) : null}
              {proposal.warnings.map((warning) => (
                <p key={warning} className="canvas-banner canvas-banner-bad" role="status">
                  {warning}
                </p>
              ))}

              <h4>Case link</h4>
              <p className="canvas-hint" role="status">
                {result.link.message}
              </p>
              {linkedElsewhere ? (
                <p className="canvas-banner canvas-banner-bad" role="status">
                  This notice matches a different case. Open that case to record it.
                </p>
              ) : null}
              {result.link.status === 'UNLINKED' && request && canWrite ? (
                <button
                  type="button"
                  className="canvas-drawer-btn"
                  disabled={busy}
                  onClick={() => void run({ ...request, caseId })}
                >
                  Link to this case
                </button>
              ) : null}

              {linkedHere ? (
                <>
                  <h4>Comparison with the frozen return package</h4>
                  {result.frozen ? (
                    <p className="canvas-faint canvas-small">
                      Package version {result.frozen.packageVersion}, payload sha256{' '}
                      {result.frozen.payloadSha256.slice(0, 16)}…
                    </p>
                  ) : null}
                  {!result.diff.comparable ? (
                    <p className="canvas-hint">{result.diff.reason}</p>
                  ) : (
                    <>
                      <p
                        className={
                          result.diff.cleanMatch
                            ? 'canvas-banner'
                            : 'canvas-banner canvas-banner-bad'
                        }
                        role="status"
                      >
                        {result.diff.cleanMatch
                          ? 'Clean match: every compared figure agrees with the frozen package.'
                          : `${result.diff.mismatchCount} figure(s) differ; ${result.diff.notComparableCount} could not be compared.`}
                      </p>
                      <table className="canvas-table" aria-label="Intimation versus frozen package">
                        <thead>
                          <tr>
                            <th>Line</th>
                            <th>As per return</th>
                            <th>Department</th>
                            <th>Frozen package</th>
                            <th>Difference</th>
                            <th>Result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.diff.lines.map((line) => (
                            <tr key={line.code} title={line.note ?? undefined}>
                              <td>{line.label}</td>
                              <td>{line.intimationFiled ?? '—'}</td>
                              <td>{line.intimationComputed ?? '—'}</td>
                              <td>{line.frozen ?? '—'}</td>
                              <td>{line.delta ?? ''}</td>
                              <td>
                                {diffStatusLabel(line.status)}
                                {line.returnFigureDiffers ? ' (return column differs)' : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                  {result.rectificationNote ? (
                    <label className="canvas-field">
                      <span>Draft section 154 working note (edit; never sent from here)</span>
                      <textarea
                        rows={14}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                    </label>
                  ) : null}
                  {canWrite && result.registerDraft ? (
                    <button
                      type="button"
                      className="canvas-drawer-btn canvas-primary"
                      disabled={busy}
                      onClick={() => void record()}
                    >
                      Add to notices register
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

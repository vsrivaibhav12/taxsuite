'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { postKind, postToSchedule } from '../lib/accept-and-post';
import { apiFetch } from '../lib/api';
import {
  AIS_FEEDBACK_TAG,
  DECISION_HELP,
  clusterOf,
  isAisFeedbackMarked,
  IMPORT_KINDS,
  RESOLUTION_LABELS,
  STATUS_LABELS,
  correctableField,
  correctedValueError,
  fileProblem,
  groupQueue,
  importKind,
  isDecidable,
  isImportDocument,
  linkedCounts,
  noteError,
  queueTotals,
  sha256Hex,
  subjectOf,
  type ImportKind,
} from '../lib/imports';
import { problemText, utcTimestamp } from '../lib/workbench';
import { PortalFetch } from './portal-fetch';
import { ReconciliationMatrixView } from './reconciliation-matrix-view';

type SourceDocument = components['schemas']['SourceDocument'];
type ReconciliationItem = components['schemas']['ReconciliationItem'];
type Reconciliation = components['schemas']['ReconciliationDetail'];
type ExtractionBundle = {
  runs: Array<{
    id: string;
    extractorName: string;
    extractorVersion: string;
    status: string;
    startedAt: string | null;
    facts: Array<{ factCode: string; extractedValue: unknown; reviewState: string }>;
  }>;
};

const API = '/api/v1';
const IMPORTS_TYPE = 'IMPORTS_VS_ENTERED';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** The import's source fact: contract, version, retrieval metadata and what was not read. */
function ImportDetails({ document }: { document: SourceDocument }) {
  const [bundle, setBundle] = useState<ExtractionBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch(`${API}/documents/${document.id}/extraction`);
        if (!response.ok) throw new Error(await problemText(response));
        const body = (await response.json()) as ExtractionBundle;
        if (!cancelled) setBundle(body);
      } catch (failure) {
        if (!cancelled) setError(textOf(failure));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [document.id]);

  if (error) {
    return (
      <p className="problem" role="alert">
        Import details are unavailable: {error}
      </p>
    );
  }
  if (!bundle) return <p className="small muted">Loading import details…</p>;
  if (bundle.runs.length === 0)
    return <p className="small muted">No import run is recorded yet.</p>;
  return (
    <div className="import-details">
      <p className="small">Import runs (append-only history)</p>
      <ul className="small">
        {bundle.runs.map((run) => {
          const source = run.facts.find((fact) => fact.factCode.startsWith('IMPORT.SOURCE'));
          const meta = asRecord(source?.extractedValue);
          const records = run.facts.filter((fact) => !fact.factCode.startsWith('IMPORT.SOURCE'));
          const pending = records.filter((fact) => fact.reviewState === 'PENDING').length;
          return (
            <li key={run.id}>
              <strong>
                {run.extractorName} {run.extractorVersion}
              </strong>{' '}
              · {run.status} · {utcTimestamp(run.startedAt)} · {records.length} proposed record
              {records.length === 1 ? '' : 's'} ({pending} awaiting review)
              {source ? (
                <dl className="detail">
                  <dt>Format</dt>
                  <dd>
                    <code>{String(meta['contract'] ?? '')}</code> · version{' '}
                    {String(meta['formatVersion'] ?? '')}
                  </dd>
                  <dt>Layout status</dt>
                  <dd>
                    {String(meta['specStatus'] ?? '') === 'TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT'
                      ? 'TaxSuite import contract; not an official portal layout'
                      : String(meta['specStatus'] ?? '')}
                  </dd>
                  <dt>Retrieved</dt>
                  <dd>
                    {String(meta['retrievedOn'] ?? '')} · {String(meta['origin'] ?? '')}
                  </dd>
                  <dt>File SHA-256</dt>
                  <dd>
                    <code>{String(meta['sha256'] ?? document.sha256 ?? '')}</code>
                  </dd>
                  <dt>Fields not read</dt>
                  <dd>
                    {Number(meta['unknownFieldCount'] ?? 0) === 0
                      ? 'None'
                      : `${String(meta['unknownFieldCount'])} (kept in the original file only)`}
                  </dd>
                </dl>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ImportForm({
  caseId,
  locked,
  onImported,
}: {
  caseId: string;
  locked: boolean;
  onImported: () => void;
}) {
  const [kind, setKind] = useState<ImportKind>(IMPORT_KINDS[0]);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(): Promise<void> {
    const issue = fileProblem(kind, file);
    if (issue || !file) {
      setProblem(issue);
      return;
    }
    setProblem(null);
    setOutcome(null);
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const sha256 = await sha256Hex(bytes);
      const intent = await apiFetch(`${API}/tax-cases/${caseId}/documents/upload-intents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: kind.mimeType,
          sizeBytes: file.size,
          documentType: kind.documentType,
        }),
      });
      if (!intent.ok) throw new Error(await problemText(intent));
      const { uploadToken } = (await intent.json()) as { uploadToken: string };
      const stored = await apiFetch(`${API}/document-uploads/${uploadToken}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes,
      });
      if (!stored.ok) throw new Error(await problemText(stored));
      const registered = await apiFetch(`${API}/tax-cases/${caseId}/documents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          documentType: kind.documentType,
          filename: file.name,
          mimeType: kind.mimeType,
          sizeBytes: file.size,
          uploadToken,
          sha256,
        }),
      });
      if (!registered.ok) throw new Error(await problemText(registered));
      const body = (await registered.json()) as {
        job: {
          status: string;
          errorMessage?: string | null;
          result?: { status?: string; warnings?: string[] } | null;
        };
      };
      const result = body.job.result;
      if (body.job.status === 'SUCCEEDED' && result?.status !== 'FAILED') {
        setOutcome({
          ok: true,
          message: `${file.name} was stored with its SHA-256 and read as ${kind.contract}. Its records are proposals until reviewed.`,
        });
      } else {
        setOutcome({
          ok: false,
          message: `${file.name} was stored but could not be read as ${kind.contract}${
            result?.warnings?.length
              ? `: ${result.warnings.join(' ')}`
              : body.job.errorMessage
                ? `: ${body.job.errorMessage}`
                : '. Check that the file follows the contract, then upload it again.'
          } No records were proposed.`,
        });
      }
      setFile(null);
      onImported();
    } catch (failure) {
      setOutcome({ ok: false, message: textOf(failure) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="wizard-form"
      aria-label="Import a file"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <div className="income-form-grid">
        <label className="field" htmlFor="import-kind">
          Source
          <select
            id="import-kind"
            value={kind.documentType}
            onChange={(event) => {
              setKind(importKind(event.target.value) ?? IMPORT_KINDS[0]);
              setProblem(null);
            }}
          >
            {IMPORT_KINDS.map((entry) => (
              <option key={entry.documentType} value={entry.documentType}>
                {entry.label}
              </option>
            ))}
          </select>
          <span className="small muted">
            Reads <code>{kind.contract}</code> ({kind.extension}). A raw portal download is not
            read.
          </span>
        </label>
        <label className="field" htmlFor="import-file">
          File
          <input
            id="import-file"
            type="file"
            accept={kind.extension}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setProblem(null);
            }}
          />
          {problem ? (
            <span className="field-error" role="alert">
              {problem}
            </span>
          ) : null}
        </label>
      </div>
      <p className="small muted">
        The original file is stored unmodified with its SHA-256. Each record becomes a proposal with
        its position in the file as provenance; nothing imported changes an entered value or becomes
        a confirmed fact until a reviewer decides.
      </p>
      {outcome ? (
        <p
          className={outcome.ok ? 'state state-accepted' : 'problem'}
          role={outcome.ok ? 'status' : 'alert'}
        >
          {outcome.message}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={busy || locked}>
          {busy ? 'Importing…' : 'Import file'}
        </button>
      </div>
    </form>
  );
}

function DecisionForm({
  caseId,
  run,
  item,
  onDone,
  onCancel,
}: {
  caseId: string;
  run: Reconciliation;
  item: ReconciliationItem;
  onDone: () => void;
  onCancel: () => void;
}) {
  const correctable = correctableField(item);
  const postable = postKind(item) !== null;
  const cluster = clusterOf(item);
  const [decision, setDecision] = useState<
    'ACCEPT' | 'ACCEPT_POST' | 'CORRECT' | 'REJECT' | 'ESCALATE' | 'MARK_AIS_FEEDBACK'
  >(postable ? 'ACCEPT_POST' : 'ACCEPT');
  const [note, setNote] = useState('');
  const [corrected, setCorrected] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    const noteIssue = noteError(note);
    const valueIssue = decision === 'CORRECT' ? correctedValueError(corrected) : null;
    if (noteIssue || valueIssue) {
      setError(noteIssue ?? valueIssue);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API}/tax-cases/${caseId}/reconciliations/${run.id}/items/${item.id}/decision`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'if-match': `"${item.version}"` },
          body: JSON.stringify({
            decision: decision === 'ACCEPT_POST' ? 'ACCEPT' : decision,
            note: note.trim(),
            ...(decision === 'CORRECT' ? { correctedValue: corrected.trim() } : {}),
          }),
        },
      );
      if (!response.ok) {
        if (response.status === 412) {
          setError(
            'This item changed since you opened it. The list has been refreshed; review it again.',
          );
          onDone();
        } else if (response.status === 403) {
          setError('You do not have permission to decide on reconciliation items.');
        } else {
          setError(await problemText(response));
        }
        return;
      }
      if (decision === 'ACCEPT_POST') {
        // The facts are confirmed above through the audited decision; now the schedule row.
        const posting = await postToSchedule(caseId, item);
        if (posting) {
          setError(
            `The record was accepted, but it was not posted to the schedule: ${posting} Enter it in the schedule yourself.`,
          );
          onDone();
          return;
        }
      }
      onDone();
    } catch (failure) {
      setError(textOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const choices: Array<[typeof decision, string]> = [
    ...(postable
      ? ([
          ['ACCEPT_POST', cluster ? 'Merge & post to schedule' : 'Accept & post to schedule'],
        ] as Array<[typeof decision, string]>)
      : []),
    ['ACCEPT', cluster ? 'Merge duplicate (count once)' : 'Accept'],
    ...(correctable ? ([['CORRECT', 'Correct']] as Array<[typeof decision, string]>) : []),
    ['REJECT', 'Reject'],
    ['ESCALATE', 'Escalate'],
    ...(cluster
      ? ([['MARK_AIS_FEEDBACK', 'Mark for AIS portal feedback']] as Array<
          [typeof decision, string]
        >)
      : []),
  ];

  return (
    <form
      className="wizard-form decision-form"
      aria-label={`Decide: ${subjectOf(item)}`}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset>
        <legend>Decision</legend>
        {choices.map(([value, label]) => (
          <label key={value} className="inline-choice">
            <input
              type="radio"
              name={`decision-${item.id}`}
              value={value}
              checked={decision === value}
              onChange={() => setDecision(value)}
            />{' '}
            {label}
          </label>
        ))}
      </fieldset>
      <p className="small muted">
        {
          DECISION_HELP[
            cluster && decision === 'ACCEPT'
              ? 'MERGE'
              : cluster && decision === 'ACCEPT_POST'
                ? 'MERGE_POST'
                : decision
          ]
        }
      </p>
      {decision === 'CORRECT' ? (
        <label className="field" htmlFor={`corrected-${item.id}`}>
          Corrected amount ({correctable?.field})
          <input
            id={`corrected-${item.id}`}
            inputMode="decimal"
            value={corrected}
            onChange={(event) => setCorrected(event.target.value)}
          />
        </label>
      ) : null}
      <label className="field field-wide" htmlFor={`note-${item.id}`}>
        Reason (recorded with the decision)
        <textarea
          id={`note-${item.id}`}
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Record decision'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function DiscrepancyQueue({
  caseId,
  reloadKey,
  onDecided,
}: {
  caseId: string;
  reloadKey: number;
  onDecided: () => void;
}) {
  const [run, setRun] = useState<Reconciliation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openOnly, setOpenOnly] = useState(true);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const list = await apiFetch(`${API}/tax-cases/${caseId}/reconciliations?limit=20`);
        if (!list.ok) throw new Error(await problemText(list));
        const { items } = (await list.json()) as {
          items: Array<{ id: string; reconciliationType: string }>;
        };
        const latest = items.find((entry) => entry.reconciliationType === IMPORTS_TYPE);
        if (!latest) {
          if (!cancelled) setRun(null);
          return;
        }
        const detail = await apiFetch(`${API}/tax-cases/${caseId}/reconciliations/${latest.id}`);
        if (!detail.ok) throw new Error(await problemText(detail));
        if (!cancelled) setRun((await detail.json()) as Reconciliation);
      } catch (failure) {
        if (!cancelled) setError(textOf(failure));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [caseId, reloadKey, refresh]);

  if (loading) return <p className="small muted">Loading the discrepancy queue…</p>;
  if (error) {
    return (
      <p className="problem" role="alert">
        The discrepancy queue is unavailable: {error}
      </p>
    );
  }
  if (!run) {
    return (
      <p className="muted">
        No imports reconciliation has been run yet. Import a file, then compare it with the entered
        schedules.
      </p>
    );
  }

  const totals = queueTotals(run.items);
  const groups = groupQueue(run.items, openOnly);
  return (
    <div className="discrepancy-queue">
      <p role="status" className="small">
        Run of {utcTimestamp(run.createdAt)} · {totals.total} comparison
        {totals.total === 1 ? '' : 's'}: {totals.matched} matched, {totals.open} open,{' '}
        {totals.decided} decided.
      </p>
      <ReconciliationMatrixView summary={run.summary} />
      <label className="inline-choice">
        <input
          type="checkbox"
          checked={openOnly}
          onChange={(event) => setOpenOnly(event.target.checked)}
        />{' '}
        Show open items only
      </label>
      {groups.length === 0 ? (
        <p className="muted">
          {openOnly
            ? 'Nothing is open: every comparison matched or has been decided.'
            : 'This run has no comparisons.'}
        </p>
      ) : null}
      {groups.map((group) => (
        <div key={group.category} className="queue-group">
          <h4>
            {group.label} <span className="small muted">({group.open} open)</span>
          </h4>
          <div className="table-scroll">
            <table className="trace-table" aria-label={`Discrepancies: ${group.label}`}>
              <thead>
                <tr>
                  <th scope="col">Comparison</th>
                  <th scope="col">Result</th>
                  <th scope="col">Entered / first source</th>
                  <th scope="col">Imported / second source</th>
                  <th scope="col">Difference</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {group.items.map((item) => {
                  const counts = linkedCounts(item);
                  return (
                    <tr key={item.id}>
                      <td>
                        {subjectOf(item)}
                        <div className="small muted">
                          {item.explanation}
                          {counts.imported + counts.entered > 0
                            ? ` · ${counts.imported} imported record${counts.imported === 1 ? '' : 's'}, ${counts.entered} entered`
                            : ''}
                        </div>
                      </td>
                      <td>{STATUS_LABELS[item.matchStatus] ?? item.matchStatus}</td>
                      <td className="numeric">{item.amountA ?? '—'}</td>
                      <td className="numeric">{item.amountB ?? '—'}</td>
                      <td className="numeric">{item.differenceAmount ?? '—'}</td>
                      <td>
                        {isAisFeedbackMarked(item)
                          ? `Marked for AIS portal feedback (not sent) — ${(item.resolutionNote ?? '').replace(AIS_FEEDBACK_TAG, '')}`
                          : item.resolutionCode
                            ? `${RESOLUTION_LABELS[item.resolutionCode] ?? item.resolutionCode}${
                                item.resolutionNote ? ` — ${item.resolutionNote}` : ''
                              }`
                            : item.matchStatus === 'MATCHED'
                              ? 'No decision needed'
                              : 'Open'}
                      </td>
                      <td>
                        {isDecidable(item) ? (
                          <button
                            type="button"
                            className="link"
                            onClick={() => setDeciding(deciding === item.id ? null : item.id)}
                            aria-expanded={deciding === item.id}
                          >
                            Decide
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {group.items
            .filter((item) => item.id === deciding)
            .map((item) => (
              <DecisionForm
                key={item.id}
                caseId={caseId}
                run={run}
                item={item}
                onCancel={() => setDeciding(null)}
                onDone={() => {
                  setDeciding(null);
                  setRefresh((value) => value + 1);
                  onDecided();
                }}
              />
            ))}
        </div>
      ))}
      <p className="small muted">
        Decisions review the imported records only. Entered income items, deductions and tax credits
        are never changed here; correct them in their own schedules. Every decision is written to
        the revision and audit history.
      </p>
    </div>
  );
}

export function ImportsReconciliation({
  caseId,
  documents,
  locked,
  onChanged,
}: {
  caseId: string;
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [reloadKey, setReloadKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const imports = documents.filter((document) => isImportDocument(document.documentType));

  const reconcile = useCallback(
    async (sourceDocumentIds?: string[]) => {
      setRunning(true);
      setRunError(null);
      try {
        const response = await apiFetch(`${API}/tax-cases/${caseId}/reconciliations`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            reconciliationType: IMPORTS_TYPE,
            sourceA: 'ENTERED',
            sourceB: 'IMPORTS',
            ...(sourceDocumentIds ? { sourceDocumentIds } : {}),
          }),
        });
        if (!response.ok) {
          setRunError(
            response.status === 403
              ? 'You do not have permission to run a reconciliation.'
              : await problemText(response),
          );
          return;
        }
        setReloadKey((value) => value + 1);
        onChanged();
      } catch (failure) {
        setRunError(textOf(failure));
      } finally {
        setRunning(false);
      }
    },
    [caseId, onChanged],
  );

  return (
    <div className="income-editor">
      <div className="wizard-subsection">
        <PortalFetch caseId={caseId} locked={locked} onChanged={onChanged} onCompare={reconcile} />
        <h3>Import taxpayer data manually</h3>
        <p className="small muted">
          Import AIS, Form 26AS or taxpayer prefill data as proposals. Manual contract uploads and
          candidate raw portal layouts stay distinct; raw layouts remain owner-unverified.
        </p>
        <ImportForm caseId={caseId} locked={locked} onImported={() => onChanged()} />
        {imports.length === 0 ? (
          <p className="muted">
            No imports yet. An empty import list is not evidence that nothing was reported.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="trace-table" aria-label="Imported files">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">File</th>
                  <th scope="col">Status</th>
                  <th scope="col">SHA-256</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {imports.map((document) => (
                  <tr key={document.id}>
                    <td>{importKind(document.documentType)?.label ?? document.documentType}</td>
                    <td>{document.filename}</td>
                    <td>{document.status}</td>
                    <td>
                      <code title={document.sha256 ?? ''}>
                        {(document.sha256 ?? '').slice(0, 12)}…
                      </code>
                    </td>
                    <td>
                      <a href={`/review/${document.id}`}>Review proposals</a>{' '}
                      <button
                        type="button"
                        className="link"
                        onClick={() => setDetails(details === document.id ? null : document.id)}
                        aria-expanded={details === document.id}
                      >
                        Import details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {details
          ? (() => {
              const document = imports.find((entry) => entry.id === details);
              return document ? <ImportDetails document={document} /> : null;
            })()
          : null}
      </div>

      <div className="wizard-subsection">
        <h3>Reconcile imports with entered data</h3>
        <p className="small muted">
          Compares salary (entered, Form 16, AIS), savings and fixed deposit interest with AIS, TDS
          (entered, Form 16, AIS, Form 26AS, each credit counted once) and prefill with the client
          and case. Amounts must agree to the paisa; no tolerance is applied and nothing is
          overwritten.
        </p>
        <div className="wizard-inline-actions">
          <button
            type="button"
            className="primary"
            onClick={() => void reconcile(undefined)}
            disabled={running || locked || imports.length === 0}
          >
            {running ? 'Comparing…' : 'Compare imports with entered data'}
          </button>
        </div>
        {runError ? (
          <p className="problem" role="alert">
            {runError}
          </p>
        ) : null}
        <h3>Reviewer discrepancy queue</h3>
        <DiscrepancyQueue caseId={caseId} reloadKey={reloadKey} onDecided={() => onChanged()} />
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { describeInterest } from '../../../../../lib/interest-summary';
import { apiFetch } from '../../../../../lib/api';
import { InputsTable } from '../../../../../components/preview-panel';
import { loadSnapshotInputs } from '../../../../../lib/preview';
import { provenanceRows, type InputsPayload } from '../../../../../lib/preview-summary';
import { formatDateTime } from '../../../../../lib/format-date';

type CalculationRun = components['schemas']['CalculationRun'];
type CalculationIssue = components['schemas']['CalculationIssue'];
type ComputationWarning = components['schemas']['ComputationWarning'];

type Decision = 'APPROVED' | 'REJECTED';

const API = '/api/v1';

function isComputationWarning(
  issue: CalculationIssue | ComputationWarning,
): issue is ComputationWarning {
  return 'factCodes' in issue;
}

function issuePath(issue: CalculationIssue | ComputationWarning): string | undefined {
  return isComputationWarning(issue) ? issue.factCodes?.join(', ') : issue.path;
}

async function readProblem(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string; code?: string };
    return body.detail ?? body.code ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}

function money(value: string | null | undefined): string {
  return value === null || value === undefined ? '—' : value;
}

function SourceProvenance({ payload }: { payload: InputsPayload }) {
  const rows = provenanceRows(payload);
  if (rows.length === 0) return <p className="muted">The snapshot holds no entries.</p>;
  return (
    <div className="table-scroll">
      <table className="trace-table" aria-label="Source provenance of submitted entries">
        <thead>
          <tr>
            <th scope="col">Entry</th>
            <th scope="col">Kind</th>
            <th scope="col">Origin</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.section}-${index}`}>
              <th scope="row">{row.label}</th>
              <td>{row.section}</td>
              <td>{row.origin === 'DOCUMENT' ? 'Source document' : 'Entered manually'}</td>
              <td className="small">
                {row.sourceDocumentId ? (
                  <a href={`/review/${row.sourceDocumentId}`}>Open document</a>
                ) : (
                  '—'
                )}
                {row.sourceReference ? ` · ${row.sourceReference}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ComputationReview({ caseId, runId }: { caseId: string; runId: string }) {
  const [run, setRun] = useState<CalculationRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision>('APPROVED');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<InputsPayload | null>(null);
  const [submittedError, setSubmittedError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await apiFetch(`${API}/tax-cases/${caseId}/calculations/${runId}`);
    if (!response.ok) {
      setLoadError(await readProblem(response));
      return;
    }
    setRun((await response.json()) as CalculationRun);
  }, [caseId, runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const snapshotId = run?.snapshotId ?? null;
  useEffect(() => {
    if (!snapshotId) return;
    let cancelled = false;
    loadSnapshotInputs(caseId, snapshotId)
      .then((payload) => {
        if (!cancelled) setSubmitted(payload);
      })
      .catch((failure: unknown) => {
        if (!cancelled)
          setSubmittedError(failure instanceof Error ? failure.message : String(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, snapshotId]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API}/tax-cases/${caseId}/calculations/${runId}/approvals`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision, note: note.trim() }),
        },
      );
      if (!response.ok) {
        setError(await readProblem(response));
        return;
      }
      setNote('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loadError && !run) {
    return (
      <main id="main-content" className="review-shell">
        <h1>Computation review</h1>
        <p className="problem" role="alert">
          {loadError}
        </p>
      </main>
    );
  }

  if (!run) {
    return (
      <main id="main-content" className="review-shell">
        <p>Loading computation run…</p>
      </main>
    );
  }

  const engineering = run.resultStatus !== 'STATUTORY';
  const superseded = run.supersededByRunId !== null;
  const output = run.output;
  const interest = output ? describeInterest(output.interest) : null;
  const canDecide = run.status === 'SUCCEEDED' && !superseded;

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">Computation review</p>
          <h1>
            Run {run.runSequence} · {run.ruleReleaseCode}
          </h1>
          <p className="lede">
            {run.computationMode} · engine {run.engineVersion} · {run.status.toLowerCase()} ·{' '}
            {formatDateTime(run.computedAt)}
          </p>
        </div>
        <span className={engineering ? 'badge badge-danger' : 'badge badge-ok'}>
          {engineering ? 'NOT A TAX RESULT' : 'STATUTORY RESULT'}
        </span>
      </header>

      {engineering && (
        <p className="notice notice-danger" role="alert">
          {run.disclaimer ??
            'NOT A TAX RESULT — ENGINEERING TEST ONLY. No statutory release or CA-approved golden case exists.'}
        </p>
      )}

      {superseded && (
        <p className="notice" role="status">
          This run was superseded by run <code>{run.supersededByRunId}</code>. It can no longer be
          approved.
        </p>
      )}

      <section className="panel" aria-label="Pinned provenance">
        <h2>Pinned provenance</h2>
        <dl className="hash-grid">
          <dt>Snapshot</dt>
          <dd>
            <code>{run.snapshotId}</code>
            <br />
            sha256 {run.snapshotSha256}
          </dd>
          <dt>Release</dt>
          <dd>
            {run.ruleReleaseCode} ({run.releaseKind})
            <br />
            sha256 {run.releaseSha256}
          </dd>
          <dt>Input</dt>
          <dd>sha256 {run.inputSha256}</dd>
          <dt>Result</dt>
          <dd>sha256 {run.outputSha256}</dd>
        </dl>
      </section>

      {run.status === 'SUCCEEDED' && (
        <p>
          <a href={`/cases/${caseId}/calculations/${runId}/return-draft`}>
            View the ITR-1 review draft
          </a>{' '}
          <span className="muted small">(read-only, not for filing)</span>
          <br />
          <a href={`/cases/${caseId}/calculations/${runId}/filing-pack`}>
            View the filing pack, regime comparison and advance tax
          </a>
        </p>
      )}

      <section className="panel" aria-label="Submitted inputs">
        <h2>Submitted inputs</h2>
        <p className="lede">
          Read from the immutable snapshot this run used, not from the live case. Later edits do not
          change what is shown here. <a href={`/cases/${caseId}`}>Open the case workspace</a>
        </p>
        {submittedError ? (
          <p className="problem" role="alert">
            The submitted snapshot could not be read: {submittedError}
          </p>
        ) : !submitted ? (
          <p className="muted">Loading the submitted snapshot…</p>
        ) : (
          <>
            <InputsTable
              title="Inputs in the submitted snapshot"
              payload={submitted}
              caseId={caseId}
            />
            <SourceProvenance payload={submitted} />
          </>
        )}
      </section>

      {output ? (
        <>
          <section className="panel" aria-label="Computation totals">
            <h2>Totals</h2>
            <div className="metric-grid">
              <div className="metric">
                <span>Gross total income</span>
                <strong>{money(output.grossTotalIncome)}</strong>
              </div>
              <div className="metric">
                <span>Deductions allowed</span>
                <strong>{money(output.deductionsAllowed)}</strong>
              </div>
              <div className="metric">
                <span>Total income</span>
                <strong>{money(output.totalIncome)}</strong>
              </div>
              <div className="metric">
                <span>Gross tax liability</span>
                <strong>
                  {output.grossTaxLiability !== undefined
                    ? money(output.grossTaxLiability)
                    : 'Not asserted: interest unverified'}
                </strong>
              </div>
              <div className="metric">
                <span>Credits allowed</span>
                <strong>
                  {output.taxCreditsAllowed !== undefined
                    ? money(output.taxCreditsAllowed)
                    : 'Not asserted: interest unverified'}
                </strong>
              </div>
              <div className="metric">
                <span>Net payable / (refund)</span>
                <strong>
                  {output.netPayableOrRefund !== undefined
                    ? money(output.netPayableOrRefund)
                    : 'Not asserted: interest unverified'}
                </strong>
              </div>
            </div>
            {output.interest.status !== 'COMPUTED' && (
              <p className="notice notice-danger" role="status">
                Interest is {output.interest.status.toLowerCase().replace(/_/g, ' ')}. No interest
                amount is treated as zero; the gross liability, credits and payable/refund are not
                asserted until interest can be computed from an approved rule.
              </p>
            )}
            <dl className="detail">
              <dt>Regime</dt>
              <dd>{output.selectedRegimeCode}</dd>
              <dt>Normal-rate tax</dt>
              <dd>{money(output.normalRateTax)}</dd>
              <dt>Special-rate tax</dt>
              <dd>{money(output.specialRateTax)}</dd>
              <dt>Rebate</dt>
              <dd>{money(output.rebate)}</dd>
              <dt>Surcharge</dt>
              <dd>{money(output.surcharge)}</dd>
              <dt>Cess</dt>
              <dd>{money(output.cess)}</dd>
              <dt>Interest</dt>
              <dd>
                <span>{interest?.totalLabel}</span>
                {interest && interest.components.length > 0 && (
                  <ul className="interest-components">
                    {interest.components.map((component) => (
                      <li key={component.code}>
                        <span>{component.label}</span> <strong>{component.amount ?? '—'}</strong>{' '}
                        <span className="interest-status">{component.detail}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </dl>
          </section>

          <section className="panel" aria-label="Computation steps">
            <h2>Computation steps</h2>
            <p className="lede">
              Every line records its amount, method, legal provision, released parameter and source
              facts. Amounts are exact decimal strings, never floating point.
            </p>
            <div className="table-scroll">
              <table className="trace-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Line</th>
                    <th>Amount</th>
                    <th>Method</th>
                    <th>Legal provision</th>
                    <th>Parameter</th>
                    <th>Source facts</th>
                    <th>Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {output.trace.map((line) => (
                    <tr key={`${line.sequence}-${line.lineCode}`}>
                      <td>{line.sequence}</td>
                      <td>
                        <strong>{line.label}</strong>
                        <br />
                        <code>{line.lineCode}</code>
                      </td>
                      <td className="numeric">{money(line.amount)}</td>
                      <td>{line.method ?? '—'}</td>
                      <td>{line.legalProvision ?? '—'}</td>
                      <td>{line.ruleParameterCode ?? '—'}</td>
                      <td>
                        {line.sourceFactIds.length === 0
                          ? '—'
                          : line.sourceFactIds.map((id) => <code key={id}>{id}</code>)}
                      </td>
                      <td>{line.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="panel" aria-label="Blocked computation">
          <h2>Computation did not produce a result</h2>
          {run.error && (
            <p className="problem">
              {run.error.code}: {run.error.message}
            </p>
          )}
          {run.blockers.length > 0 && (
            <ul className="issue-list">
              {run.blockers.map((issue) => (
                <li key={`${issue.code}-${issue.path ?? ''}`}>
                  <strong>{issue.code}</strong> {issue.message}
                  {issue.path ? ` (${issue.path})` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(run.blockers.length > 0 || run.warnings.length > 0) && output && (
        <section className="panel" aria-label="Warnings and blockers">
          <h2>Warnings and blockers</h2>
          <ul className="issue-list">
            {[...run.blockers, ...run.warnings].map((issue) => (
              <li key={`${issue.severity}-${issue.code}-${issuePath(issue) ?? ''}`}>
                <span className={`state state-${issue.severity.toLowerCase()}`}>
                  {issue.severity}
                </span>{' '}
                <strong>{issue.code}</strong> {issue.message}
                {issuePath(issue) ? ` (${issuePath(issue)})` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel" aria-label="Approval">
        <h2>Maker-checker decision</h2>
        <p className="lede">
          A decision is bound to the run, snapshot hash, release hash and result hash above. Any new
          run invalidates it. The maker cannot decide on their own run.
        </p>

        {run.approvals.length === 0 ? (
          <p>No decision has been recorded for this run.</p>
        ) : (
          <ol className="approval-list">
            {run.approvals.map((approval) => (
              <li key={approval.id}>
                <strong>{approval.decision}</strong> · {approval.approvalKind}
                <br />
                by <code>{approval.approverId}</code> at {formatDateTime(approval.decidedAt)}
                <br />
                {approval.decisionNote}
                {approval.invalidatedAt && (
                  <p className="problem">
                    Invalidated {formatDateTime(approval.invalidatedAt)}:{' '}
                    {approval.invalidationReason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}

        {run.activeApproval && (
          <p className="notice" role="status">
            Active decision: {run.activeApproval.decision} ({run.activeApproval.approvalKind}).
          </p>
        )}

        {canDecide && !run.activeApproval && (
          <div className="approval-form">
            <div className="decision-group" role="group" aria-label="Decision">
              {(['APPROVED', 'REJECTED'] as Decision[]).map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="decision"
                    value={value}
                    checked={decision === value}
                    onChange={() => setDecision(value)}
                  />
                  {value}
                </label>
              ))}
            </div>
            <label className="field">
              Decision note (at least 5 characters)
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                placeholder="Record what was reviewed and why this decision is justified"
              />
            </label>
            {error && (
              <p className="problem" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="primary"
              disabled={busy || note.trim().length < 5}
              onClick={() => void submit()}
            >
              {busy ? 'Recording…' : `Record ${decision.toLowerCase()}`}
            </button>
            {engineering && (
              <p className="lede">
                This run is an engineering test. The decision is recorded as an engineering
                acknowledgement, not a statutory CA approval.
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

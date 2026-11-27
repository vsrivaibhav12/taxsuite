'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import {
  freezeSnapshot,
  loadReleases,
  loadSnapshotInputs,
  loadRequirements,
  overrideReasonError,
  runPreview,
} from '../lib/preview';
import { utcTimestamp } from '../lib/workbench';
import {
  GAP_LABELS,
  groupIssues,
  linkForIssue,
  type GapKind,
  type PreviewIssue,
} from '../lib/preview-links';
import { summariseInputs, type InputsPayload } from '../lib/preview-summary';

type CalculationRun = components['schemas']['CalculationRun'];
type RuleReleaseSummary = components['schemas']['RuleReleaseSummary'];
type SnapshotCompleteness = components['schemas']['SnapshotCompleteness'];

type Phase =
  | { step: 'idle' }
  | { step: 'ready'; releases: RuleReleaseSummary[]; requirements: SnapshotCompleteness }
  | {
      step: 'done';
      run: CalculationRun;
      snapshotSha256: string;
      overrideReason: string | null;
      used: InputsPayload | null;
    }
  | { step: 'error'; message: string };

/** The statutory-parameter release wins; the engineering release is the fallback. */
function pickRelease(releases: RuleReleaseSummary[]): RuleReleaseSummary | null {
  return releases.find((item) => item.statutory) ?? releases[0] ?? null;
}

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `caseId` makes the section links point at the canvas so the table also works outside the workspace. */
export function InputsTable({
  title,
  payload,
  caseId,
}: {
  title: string;
  payload: InputsPayload;
  caseId?: string;
}) {
  const sections = summariseInputs(payload);
  return (
    <div className="preview-inputs">
      <p className="small">{title}</p>
      <div className="table-scroll">
        <table className="trace-table" aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Section</th>
              <th scope="col">Entries</th>
              <th scope="col">Recorded total</th>
              <th scope="col">Detail</th>
              <th scope="col">Without support</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((section) => (
              <tr key={section.id}>
                <th scope="row">
                  {section.link ? (
                    <a href={`${caseId ? `/cases/${caseId}/canvas` : ''}#${section.link.anchor}`}>
                      {section.title}
                    </a>
                  ) : (
                    section.title
                  )}
                </th>
                <td className="numeric">{section.count}</td>
                <td className="numeric">{section.recordedTotal ?? '—'}</td>
                <td className="small">
                  {section.lines.length === 0
                    ? '—'
                    : section.lines.map((line) => `${line.label}: ${line.value}`).join(' · ')}
                </td>
                <td className="numeric">{section.count === 0 ? '—' : section.unconfirmed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sections.some((section) => section.count === 0) ? (
        <p className="small muted">
          Sections with no entries are reported as empty, never as nil: the preview assumes nothing
          for them.
        </p>
      ) : null}
    </div>
  );
}

function IssueGroups({ issues }: { issues: readonly PreviewIssue[] }) {
  const grouped = groupIssues(issues);
  const order: GapKind[] = ['MISSING', 'UNCONFIRMED', 'OTHER', 'RULE'];
  return (
    <div className="preview-gaps">
      {order.map((kind) =>
        grouped[kind].length === 0 ? null : (
          <div key={kind}>
            <p className="small">{GAP_LABELS[kind]}</p>
            <ul className="preview-requirements" data-gap={kind}>
              {grouped[kind].map((issue, index) => {
                const link = linkForIssue(issue.code, issue.path);
                return (
                  <li key={`${issue.code}-${index}`}>
                    {issue.message}
                    {link ? (
                      <>
                        {' '}
                        <a href={`#${link.anchor}`}>Resolve in {link.label}</a>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ),
      )}
    </div>
  );
}

export function PreviewPanel({
  caseId,
  framework,
  inputs,
  onRan,
}: {
  caseId: string;
  framework: string;
  /** The records the next preview would freeze, as currently held by the workspace. */
  inputs: InputsPayload;
  onRan: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ step: 'idle' });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function check(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setPhase({ step: 'idle' });
    try {
      const [releases, requirements] = await Promise.all([
        loadReleases(framework),
        loadRequirements(caseId),
      ]);
      setPhase({ step: 'ready', releases, requirements });
    } catch (error) {
      setPhase({ step: 'error', message: textOf(error) });
    } finally {
      setBusy(false);
    }
  }

  async function create(): Promise<void> {
    if (busy || phase.step !== 'ready') return;
    const release = pickRelease(phase.releases);
    if (!release) return;
    let override: { reason: string; token: string } | null = null;
    if (phase.requirements.blockers.length > 0) {
      if (!phase.requirements.overrideToken) {
        setPhase({
          step: 'error',
          message: 'The requirements check returned no override token. Run the check again.',
        });
        return;
      }
      const invalid = overrideReasonError(reason);
      if (invalid) {
        setPhase({ step: 'error', message: invalid });
        return;
      }
      override = { reason: reason.trim(), token: phase.requirements.overrideToken };
    }
    setBusy(true);
    try {
      const snapshot = await freezeSnapshot(caseId, override);
      const run = await runPreview(caseId, snapshot.id, release.code);
      const used = await loadSnapshotInputs(caseId, snapshot.id).catch(() => null);
      setPhase({
        step: 'done',
        run,
        snapshotSha256: snapshot.sha256,
        overrideReason: override?.reason ?? null,
        used,
      });
      onRan();
    } catch (error) {
      setPhase({ step: 'error', message: textOf(error) });
    } finally {
      setBusy(false);
    }
  }

  const release = phase.step === 'ready' ? pickRelease(phase.releases) : null;
  const requirements = phase.step === 'ready' ? phase.requirements : null;
  const blocked = (requirements?.blockers.length ?? 0) > 0;

  return (
    <div className="wizard-subsection preview-panel">
      <h3>Preview computation</h3>
      <p className="small muted">
        A preview freezes the current inputs into a new immutable snapshot and runs the AY 2026-27
        rule release when the framework has one, otherwise the engineering release. It is never a
        tax result, cannot be approved, and a new run supersedes earlier runs and invalidates any
        decision bound to them.
      </p>

      {phase.step === 'idle' ? (
        framework ? (
          <div className="wizard-inline-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void check()}
              disabled={busy}
            >
              {busy ? 'Checking…' : 'Prepare preview'}
            </button>
          </div>
        ) : (
          <p className="notice">
            This case has no recorded framework, so no release can be resolved and preview is
            disabled.
          </p>
        )
      ) : null}

      {phase.step === 'ready' && requirements ? (
        <>
          {release ? (
            <dl className="detail">
              <dt>Release</dt>
              <dd>
                {release.label} · <code>{release.code}</code>
              </dd>
              <dt>Coverage</dt>
              <dd>
                {release.framework} · {release.effectiveFrom} to{' '}
                {release.effectiveTo ?? 'not stated'} ·{' '}
                {release.statutory
                  ? 'statutory parameters, owner-unverified'
                  : 'engineering, not statutory'}
              </dd>
            </dl>
          ) : (
            <p className="notice">
              No rule release is available for {framework}. Preview stays disabled rather than
              guessing a release or a statutory result.
            </p>
          )}

          <p className="small">
            {requirements.status === 'COMPLETE'
              ? 'The inputs are complete for a snapshot.'
              : 'The inputs are incomplete for a snapshot.'}
          </p>
          <InputsTable title="Inputs the next preview will use" payload={inputs} />
          {requirements.blockers.length > 0 ? (
            <>
              <p className="small">Outstanding blockers</p>
              <IssueGroups issues={requirements.blockers} />
            </>
          ) : null}
          {requirements.warnings.length > 0 ? (
            <>
              <p className="small">Warnings</p>
              <IssueGroups issues={requirements.warnings} />
            </>
          ) : null}

          {release && blocked ? (
            <label className="field field-wide" htmlFor="preview-reason">
              Reason for previewing incomplete data
              <textarea
                id="preview-reason"
                rows={2}
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <span className="small muted">
                At least 10 characters. The reason is recorded with the snapshot.
              </span>
            </label>
          ) : null}

          <div className="wizard-inline-actions">
            {release ? (
              <button
                type="button"
                className="primary"
                onClick={() => void create()}
                disabled={busy || (blocked && overrideReasonError(reason) !== null)}
              >
                {busy ? 'Running…' : blocked ? 'Create preview with override' : 'Create preview'}
              </button>
            ) : null}
            <button
              type="button"
              className="secondary"
              onClick={() => void check()}
              disabled={busy}
            >
              Check again
            </button>
          </div>
        </>
      ) : null}

      {phase.step === 'done' ? (
        <>
          <p
            className={`state ${phase.run.status === 'SUCCEEDED' ? 'state-accepted' : 'state-warning'}`}
            role="status"
          >
            {phase.run.status === 'SUCCEEDED'
              ? `Preview run #${phase.run.runSequence} saved.`
              : `Preview run #${phase.run.runSequence} was recorded as failed.`}{' '}
            It is not a tax result.
          </p>
          <dl className="detail">
            <dt>Mode</dt>
            <dd>
              PREVIEW ·{' '}
              {phase.run.resultStatus === 'NOT_A_TAX_RESULT'
                ? 'Not a tax result'
                : phase.run.resultStatus}
            </dd>
            <dt>Release</dt>
            <dd>
              <code>{phase.run.ruleReleaseCode}</code>
            </dd>
            <dt>Snapshot</dt>
            <dd>
              <code title={phase.snapshotSha256}>{phase.snapshotSha256.slice(0, 16)}…</code>
            </dd>
            {phase.overrideReason ? (
              <>
                <dt>Override reason</dt>
                <dd>{phase.overrideReason}</dd>
              </>
            ) : null}
            <dt>Computed</dt>
            <dd>{utcTimestamp(phase.run.computedAt)}</dd>
          </dl>
          {phase.run.status === 'FAILED' ? (
            <p className="notice notice-danger" role="status">
              {phase.run.error?.message ??
                'The release blocked this computation; see the run for the individual issues.'}
            </p>
          ) : null}
          {phase.used ? <InputsTable title="Inputs used by this run" payload={phase.used} /> : null}
          {phase.run.blockers.length + phase.run.warnings.length > 0 ? (
            <>
              <p className="small">Issues raised by this run</p>
              <IssueGroups issues={[...phase.run.blockers, ...phase.run.warnings]} />
            </>
          ) : null}
          <p className="small muted">
            Earlier runs are preserved. This run supersedes them in the list below; none is edited
            or deleted, and any decision bound to an earlier run is invalidated.
          </p>
          <p>
            <a href={`/cases/${caseId}/calculations/${phase.run.id}`}>Open preview run</a>
          </p>
          <p className="small muted">
            The run shows interest only as the release computes it; interest the release cannot
            verify is never shown as zero, and no payable or refund is implied.
          </p>
          <div className="wizard-inline-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void check()}
              disabled={busy}
            >
              Check again
            </button>
          </div>
        </>
      ) : null}

      {phase.step === 'error' ? (
        <>
          <p className="problem" role="alert">
            {phase.message}
          </p>
          <div className="wizard-inline-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void check()}
              disabled={busy}
            >
              Check again
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

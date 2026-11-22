'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import {
  freezeSnapshot,
  loadReleases,
  loadRequirements,
  overrideReasonError,
  runPreview,
} from '../lib/preview';
import { utcTimestamp } from '../lib/workbench';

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
    }
  | { step: 'error'; message: string };

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function PreviewPanel({
  caseId,
  framework,
  onRan,
}: {
  caseId: string;
  framework: string;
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
    const release = phase.releases[0];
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
      setPhase({
        step: 'done',
        run,
        snapshotSha256: snapshot.sha256,
        overrideReason: override?.reason ?? null,
      });
      onRan();
    } catch (error) {
      setPhase({ step: 'error', message: textOf(error) });
    } finally {
      setBusy(false);
    }
  }

  const release = phase.step === 'ready' ? (phase.releases[0] ?? null) : null;
  const requirements = phase.step === 'ready' ? phase.requirements : null;
  const blocked = (requirements?.blockers.length ?? 0) > 0;

  return (
    <div className="wizard-subsection preview-panel">
      <h3>Preview computation</h3>
      <p className="small muted">
        A preview freezes the current inputs into a new immutable snapshot and runs the only release
        the server can resolve for this framework. It is never a tax result, cannot be approved, and
        a new run supersedes earlier runs and invalidates any decision bound to them.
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
                {release.statutory ? 'statutory' : 'engineering, not statutory'}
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
          {requirements.blockers.length > 0 ? (
            <>
              <p className="small">Outstanding blockers</p>
              <ul className="preview-requirements" data-severity="BLOCKER">
                {requirements.blockers.map((blocker) => (
                  <li key={blocker.code}>{blocker.message}</li>
                ))}
              </ul>
            </>
          ) : null}
          {requirements.warnings.length > 0 ? (
            <>
              <p className="small">Warnings</p>
              <ul className="preview-requirements" data-severity="WARNING">
                {requirements.warnings.map((warning) => (
                  <li key={warning.code}>{warning.message}</li>
                ))}
              </ul>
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

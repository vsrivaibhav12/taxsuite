'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  PORTAL_ARTIFACT_OPTIONS,
  PORTAL_INGESTION_LABELS,
  PORTAL_RUN_LABELS,
  USER_ACTION_LABELS,
  isActivePortalRun,
  portalArtifactLabel,
  type PortalArtifactKind,
  type PortalFetchRun,
} from '../lib/portal-fetch';
import { problemText, utcTimestamp } from '../lib/workbench';

const API = '/api/v1';
const DEFAULT_KINDS: PortalArtifactKind[] = ['PREFILL_JSON', 'AIS_JSON', 'FORM_26AS_TXT'];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function PortalFetch({
  caseId,
  locked,
  onChanged,
  onCompare,
}: {
  caseId: string;
  locked: boolean;
  onChanged: () => void;
  onCompare?: (sourceDocumentIds: string[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<PortalArtifactKind[]>(DEFAULT_KINDS);
  const [authorisationReference, setAuthorisationReference] = useState('');
  const [connectorEnabled, setConnectorEnabled] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<PortalFetchRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const response = await apiFetch(`${API}/tax-cases/${caseId}/portal-fetch-runs`);
    if (!response.ok) throw new Error(await problemText(response));
    const body = (await response.json()) as { items: PortalFetchRun[] };
    setRuns(body.items);
    return body.items;
  }, [caseId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch(`${API}/portal-fetch-connector/status`);
        if (!response.ok) throw new Error(await problemText(response));
        const body = (await response.json()) as { enabled: boolean };
        if (!cancelled) setConnectorEnabled(body.enabled);
        await refresh();
      } catch (error) {
        if (!cancelled) setProblem(errorText(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const active = runs.some(isActivePortalRun);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      void refresh().catch((error: unknown) => setProblem(errorText(error)));
    }, 3000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  async function request(path: string, method = 'POST', body?: unknown): Promise<PortalFetchRun> {
    const response = await apiFetch(`${API}${path}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(method === 'POST' && body ? { 'idempotency-key': crypto.randomUUID() } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(await problemText(response));
    return (await response.json()) as PortalFetchRun;
  }

  async function createAndLaunch(): Promise<void> {
    if (selected.length === 0 || authorisationReference.trim().length < 3) return;
    setBusy(true);
    setProblem(null);
    try {
      const run = await request(`/tax-cases/${caseId}/portal-fetch-runs`, 'POST', {
        authenticationMode: 'TAXPAYER',
        artifactKinds: selected,
        authorisationReference: authorisationReference.trim(),
      });
      await request(`/portal-fetch-runs/${run.id}/launch`);
      await refresh();
      onChanged();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function action(path: string): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await request(path);
      await refresh();
      onChanged();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const latest = runs[0];
  return (
    <div className="wizard-subsection">
      <h3>Fetch official data</h3>
      <p className="small muted">
        Downloads prefill, AIS/TIS and Form 26AS through a visible browser on this machine. You
        complete login, OTP and CAPTCHA on the official portal; TaxSuite does not receive or store
        those credentials. Original files are hashed and retained, and parsed values remain
        proposals until reviewed.
      </p>
      {connectorEnabled === false ? (
        <p className="problem" role="alert">
          Local portal acquisition is disabled. Enable it on the preparer machine or use manual
          import below.
        </p>
      ) : null}
      <fieldset className="wizard-form" disabled={busy || locked || connectorEnabled === false}>
        <legend className="small">Artifacts</legend>
        <div className="income-form-grid">
          {PORTAL_ARTIFACT_OPTIONS.map((option) => (
            <label key={option.kind} className="field">
              <span>
                <input
                  type="checkbox"
                  checked={selected.includes(option.kind)}
                  onChange={(event) => {
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, option.kind]
                        : current.filter((kind) => kind !== option.kind),
                    );
                  }}
                />{' '}
                {option.label}
              </span>
              <span className="small muted">{option.detail}</span>
            </label>
          ))}
        </div>
        <label className="field" htmlFor="portal-authorisation">
          Authorisation / firm consent reference
          <input
            id="portal-authorisation"
            value={authorisationReference}
            onChange={(event) => setAuthorisationReference(event.target.value)}
            placeholder="For example: client consent register reference"
            maxLength={200}
            required
          />
          <span className="small muted">
            Confirms that you may retrieve these records for this client and period.
          </span>
        </label>
        <div className="wizard-inline-actions">
          <button
            type="button"
            className="primary"
            disabled={
              busy ||
              locked ||
              connectorEnabled === false ||
              selected.length === 0 ||
              authorisationReference.trim().length < 3
            }
            onClick={() => void createAndLaunch()}
          >
            {busy ? 'Working…' : 'Fetch in visible browser'}
          </button>
        </div>
      </fieldset>
      {problem ? (
        <p className="problem" role="alert">
          {problem}
        </p>
      ) : null}
      {latest ? (
        <section aria-label={`Latest official-data fetch: ${PORTAL_RUN_LABELS[latest.state]}`}>
          <h4>
            Latest fetch · {PORTAL_RUN_LABELS[latest.state]} · AY {latest.assessmentYear}
          </h4>
          <p className="small muted">
            Started {utcTimestamp(latest.startedAt ?? latest.createdAt)}. Download and extraction
            states are shown separately.
          </p>
          <div className="table-scroll">
            <table className="trace-table" aria-label="Official-data artifacts">
              <thead>
                <tr>
                  <th scope="col">Artifact</th>
                  <th scope="col">Portal</th>
                  <th scope="col">Document / extraction</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {latest.artifacts.map((artifact) => (
                  <tr key={artifact.id}>
                    <td>{portalArtifactLabel(artifact.kind)}</td>
                    <td>
                      {artifact.fetchStatus.replaceAll('_', ' ')}
                      {artifact.userActionCode ? (
                        <div className="small muted">
                          {USER_ACTION_LABELS[artifact.userActionCode] ?? artifact.userActionCode}
                        </div>
                      ) : null}
                      {artifact.errorCode ? (
                        <div className="small problem">
                          {artifact.errorCode.replaceAll('_', ' ')}
                        </div>
                      ) : null}
                    </td>
                    <td>{PORTAL_INGESTION_LABELS[artifact.ingestionStatus]}</td>
                    <td>
                      {artifact.derivativeDocumentId ? (
                        <a href={`/review/${artifact.derivativeDocumentId}`}>Review source</a>
                      ) : null}
                      {['FAILED', 'RETRYABLE_FAILURE', 'GENERATING'].includes(
                        artifact.fetchStatus,
                      ) ? (
                        <button
                          type="button"
                          className="link"
                          disabled={busy || locked}
                          onClick={() =>
                            void action(`/portal-fetch-artifacts/${artifact.id}/retry`)
                          }
                        >
                          {artifact.fetchStatus === 'GENERATING' ? 'Check again' : 'Retry'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="wizard-inline-actions">
            {latest.state === 'COMPLETED' && onCompare ? (
              <button
                type="button"
                className="primary"
                disabled={busy || locked}
                onClick={() => {
                  const ids = latest.artifacts
                    .map((artifact) => artifact.derivativeDocumentId)
                    .filter((id): id is string => typeof id === 'string');
                  if (ids.length > 0) void onCompare(ids);
                }}
              >
                Compare this fetch
              </button>
            ) : null}
            {['NEEDS_USER_ACTION', 'GENERATING', 'RUNNING', 'AUTH_REQUIRED'].includes(
              latest.state,
            ) ? (
              <button
                type="button"
                disabled={busy || locked}
                onClick={() => void action(`/portal-fetch-runs/${latest.id}/resume`)}
              >
                Resume / check progress
              </button>
            ) : null}
            {isActivePortalRun(latest) ? (
              <button
                type="button"
                className="secondary"
                disabled={busy || locked}
                onClick={() => void action(`/portal-fetch-runs/${latest.id}/cancel`)}
              >
                Cancel fetch
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <p className="small muted">No official-data fetch has been created for this case.</p>
      )}
    </div>
  );
}

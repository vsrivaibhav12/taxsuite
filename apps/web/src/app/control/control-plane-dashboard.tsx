'use client';

import { useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch, type ApiFetchOptions } from '../../lib/api';
import { problemText } from '../../lib/workbench';
import {
  CaDecisionsSection,
  GoldenCasesSection,
  RecoveryControlsSection,
  SourcesSection,
} from './control-plane-sections';

type SourceArtifact = components['schemas']['SourceArtifact'];
type CaDecision = components['schemas']['CaDecision'];
type GoldenCaseIntake = components['schemas']['GoldenCaseIntake'];
type RecoveryControl = components['schemas']['RecoveryControl'];
type ControlPlaneReadiness = components['schemas']['ControlPlaneReadiness'];

interface SessionInfo {
  userId: string;
  roles: string[];
}

interface ControlPlaneData {
  readiness: ControlPlaneReadiness;
  sources: SourceArtifact[];
  decisions: CaDecision[];
  goldenCases: GoldenCaseIntake[];
  recoveryControls: RecoveryControl[];
  session: SessionInfo;
}

const API = '/api/v1/control-plane';

async function loadJson<T>(url: string, init: ApiFetchOptions = {}): Promise<T> {
  const response = await apiFetch(url, init);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

async function sendJson<T>(url: string, method: string, body: unknown): Promise<T> {
  const response = await apiFetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasRole(session: SessionInfo | null, roles: string[]): boolean {
  return session !== null && session.roles.some((role) => roles.includes(role));
}

/**
 * Stage 0B control plane. Every number and status comes from the API; the
 * browser never infers readiness or edits evidence outside the server workflow.
 */
export function ControlPlaneDashboard() {
  const [data, setData] = useState<ControlPlaneData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload(): Promise<void> {
    const [readiness, sources, decisions, goldenCases, recoveryControls, session] =
      await Promise.all([
        loadJson<ControlPlaneReadiness>(`${API}/readiness`),
        loadJson<{ items: SourceArtifact[] }>(`${API}/source-artifacts`),
        loadJson<{ items: CaDecision[] }>(`${API}/ca-decisions`),
        loadJson<{ items: GoldenCaseIntake[] }>(`${API}/golden-cases`),
        loadJson<{ items: RecoveryControl[] }>(`${API}/recovery-controls`),
        loadJson<SessionInfo>('/api/v1/auth/me', { redirectOnUnauthorized: false }),
      ]);
    setData({
      readiness,
      sources: sources.items,
      decisions: decisions.items,
      goldenCases: goldenCases.items,
      recoveryControls: recoveryControls.items,
      session,
    });
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        await reload();
        if (!cancelled) setLoading(false);
      } catch (cause) {
        if (!cancelled) {
          setError(messageOf(cause));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function run<T>(label: string, action: () => Promise<T>): Promise<T | null> {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      await reload();
      setNotice(`${label} saved.`);
      return result;
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    } finally {
      setBusy(null);
    }
  }

  const session = data?.session ?? null;
  const canManageEvidence = hasRole(session, ['ADMIN', 'PARTNER']);
  const canConfirmEvidence = hasRole(session, ['REVIEWER', 'PARTNER']);
  const canRequestReview = hasRole(session, ['ADMIN', 'PARTNER', 'TAX_PREPARER']);
  const canDecideReview = hasRole(session, ['REVIEWER', 'PARTNER']);
  const canUpdateRecovery = hasRole(session, ['ADMIN', 'PARTNER']);

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">Stage 0B · Evidence and release control</p>
          <h1>Control plane</h1>
          <p className="lede">
            Legal-source evidence, CA decisions, golden-case approvals and recovery controls. This
            screen contains no statutory tax logic.
          </p>
        </div>
        <div className="header-actions">
          <a className="button-link" href="/">
            Work dashboard
          </a>
        </div>
      </header>

      {loading ? <p className="muted">Loading control-plane evidence…</p> : null}
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className="notice">{notice}</p> : null}
      {busy ? <p className="muted">{busy}…</p> : null}

      {data ? (
        <>
          <section className="metric-grid" aria-label="Stage 0B readiness summary">
            <div className="metric">
              <span>Stage 0B status</span>
              <strong>{data.readiness.stage0bStatus}</strong>
            </div>
            <div className="metric">
              <span>CA-confirmed sources</span>
              <strong>
                {data.readiness.sources.caConfirmed}/{data.readiness.sources.total}
              </strong>
            </div>
            <div className="metric">
              <span>Open CA decisions</span>
              <strong>{data.readiness.decisions.open + data.readiness.decisions.disputed}</strong>
            </div>
            <div className="metric">
              <span>Approved golden cases</span>
              <strong>{data.readiness.goldenCases.caApproved}</strong>
            </div>
            <div className="metric">
              <span>Recovery controls passed</span>
              <strong>
                {data.readiness.recovery.passed}/{data.readiness.recovery.total}
              </strong>
            </div>
          </section>

          {data.readiness.blockers.length > 0 ? (
            <section className="panel notice-danger" aria-labelledby="stage0b-blockers">
              <h2 id="stage0b-blockers">Stage 0B blockers</h2>
              <ul>
                {data.readiness.blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <SourcesSection
            sources={data.sources}
            canManage={canManageEvidence}
            canConfirmCa={canConfirmEvidence}
            disabled={busy !== null}
            onCreate={(input) =>
              run('Source evidence', () => sendJson(`${API}/source-artifacts`, 'POST', input))
            }
            onTransition={(id, version, action) =>
              run('Source evidence state', () =>
                sendJson(`${API}/source-artifacts/${id}/${action}`, 'POST', { version }),
              )
            }
          />

          <CaDecisionsSection
            decisions={data.decisions}
            sources={data.sources}
            canCreate={canRequestReview}
            canDecide={canDecideReview}
            disabled={busy !== null}
            onCreate={(input) =>
              run('CA decision request', () => sendJson(`${API}/ca-decisions`, 'POST', input))
            }
            onDecide={(id, version, status, rationale) =>
              run('CA decision', () =>
                sendJson(`${API}/ca-decisions/${id}`, 'POST', { version, status, rationale }),
              )
            }
          />

          <GoldenCasesSection
            cases={data.goldenCases}
            canCreate={canRequestReview}
            canDecide={canDecideReview}
            disabled={busy !== null}
            onCreate={(input) =>
              run('Golden-case intake', () => sendJson(`${API}/golden-cases`, 'POST', input))
            }
            onExpected={(id, version, expectedValues) =>
              run('Expected results', () =>
                sendJson(`${API}/golden-cases/${id}/expected-results`, 'POST', {
                  version,
                  expectedValues,
                }),
              )
            }
            onDecide={(id, version, status, note) =>
              run('Golden-case decision', () =>
                sendJson(`${API}/golden-cases/${id}/ca-decision`, 'POST', {
                  version,
                  status,
                  note,
                }),
              )
            }
          />

          <RecoveryControlsSection
            controls={data.recoveryControls}
            canUpdate={canUpdateRecovery}
            disabled={busy !== null}
            onUpdate={(id, version, requiredStatus, evidenceReference) =>
              run('Recovery control', () =>
                sendJson(`${API}/recovery-controls/${id}`, 'PATCH', {
                  version,
                  requiredStatus,
                  evidenceReference,
                }),
              )
            }
          />
        </>
      ) : null}
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch, type ApiFetchOptions } from '../lib/api';
import {
  assignmentRoleLabel,
  caseLabel,
  caseStatusClass,
  caseStatusLabel,
  dueDateLabel,
  frameworkLabel,
  periodLabel,
  problemText,
  shortId,
} from '../lib/workbench';
import { TRIAGE_LANE_LABELS, TRIAGE_LANE_ORDER, triage } from '../lib/triage';

type TaxCase = components['schemas']['TaxCase'];
type TaxPeriod = components['schemas']['TaxPeriod'];
type Client = components['schemas']['Client'];
type BulkReport = components['schemas']['BulkReadinessReport'];

interface SessionInfo {
  userId: string;
  roles: string[];
  mfaRequired: boolean;
}

type Scope = 'either' | 'preparer' | 'reviewer';

interface DashboardData {
  cases: TaxCase[];
  periods: TaxPeriod[];
  clientNames: Map<string, Client>;
  userId: string | null;
  roles: string[];
  periodsError: string | null;
  clientsError: string | null;
}

const API = '/api/v1';

const PREPARATION_STATUSES = new Set(['DRAFT', 'COLLECTING', 'PROCESSING', 'CLARIFICATION']);
const REVIEW_STATUSES = new Set(['READY_FOR_REVIEW', 'UNDER_REVIEW']);

/** The dashboard shows a bounded slice; the registry API remains the full list. */
const MAX_VISIBLE_PERIODS = 10;

async function loadJson<T>(url: string, init: ApiFetchOptions = {}): Promise<T> {
  const response = await apiFetch(url, init);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Landing dashboard for every signed-in role. It reads the caller's own
 * assignment-filtered cases and the open tax-period registry; it never writes.
 */
export function Dashboard() {
  const [scope, setScope] = useState<Scope>('either');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);

    void (async () => {
      const [casesResult, periodsResult, clientsResult, meResult] = await Promise.allSettled([
        loadJson<{ items: TaxCase[] }>(
          `${API}/tax-cases?assignedTo=me&assignedRole=${scope}&limit=100`,
        ),
        loadJson<{ items: TaxPeriod[] }>(`${API}/tax-periods?openForNewCases=true`),
        loadJson<{ items: Client[] }>(`${API}/clients?limit=100`),
        loadJson<SessionInfo>(`${API}/auth/me`, { redirectOnUnauthorized: false }),
      ]);
      if (cancelled) return;

      const clientNames = new Map<string, Client>();
      if (clientsResult.status === 'fulfilled') {
        for (const client of clientsResult.value.items) clientNames.set(client.id, client);
      }
      setData({
        cases: casesResult.status === 'fulfilled' ? casesResult.value.items : [],
        periods: periodsResult.status === 'fulfilled' ? periodsResult.value.items : [],
        clientNames,
        userId: meResult.status === 'fulfilled' ? meResult.value.userId : null,
        roles: meResult.status === 'fulfilled' ? meResult.value.roles : [],
        periodsError: periodsResult.status === 'rejected' ? messageOf(periodsResult.reason) : null,
        clientsError: clientsResult.status === 'rejected' ? messageOf(clientsResult.reason) : null,
      });
      setError(casesResult.status === 'rejected' ? messageOf(casesResult.reason) : null);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [scope]);

  const cases = data?.cases ?? [];
  const inPreparation = cases.filter((item) => PREPARATION_STATUSES.has(item.status)).length;
  const awaitingReview = cases.filter((item) => REVIEW_STATUSES.has(item.status)).length;
  const [bulk, setBulk] = useState<BulkReport | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  /** Read-only readiness check of every case listed here; it approves and files nothing. */
  async function runBulkReadiness() {
    setBulkBusy(true);
    setBulkError(null);
    try {
      const ids = (data?.cases ?? []).slice(0, 200).map((item) => item.id);
      const response = await apiFetch(`${API}/tax-cases/bulk-readiness`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ caseIds: ids }),
      });
      if (!response.ok) throw new Error(await problemText(response));
      setBulk((await response.json()) as BulkReport);
    } catch (caught) {
      setBulkError(messageOf(caught));
    } finally {
      setBulkBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const lanes = triage(cases, today);
  const visiblePeriods = data?.periods.slice(0, MAX_VISIBLE_PERIODS) ?? [];

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">SVMD &amp; Associates</p>
          <h1>Work dashboard</h1>
          <p className="lede">
            The cases assigned to you and the tax periods currently open for new work.
          </p>
        </div>
        <div className="header-actions">
          <label className="page-control" htmlFor="assignment-scope">
            Assignment role
            <select
              id="assignment-scope"
              value={scope}
              onChange={(event) => setScope(event.target.value as Scope)}
            >
              <option value="either">Preparer or reviewer</option>
              <option value="preparer">Preparer</option>
              <option value="reviewer">Reviewer</option>
            </select>
          </label>
        </div>
      </header>

      {loading ? (
        <p className="muted" role="status">
          Loading your dashboard…
        </p>
      ) : null}

      {error ? (
        <p className="problem" role="alert">
          Unable to load your assigned cases: {error}
        </p>
      ) : null}

      <section className="metric-grid" aria-label="Workload summary">
        <div className="metric">
          <span>Assigned to you</span>
          <strong>{cases.length}</strong>
        </div>
        <div className="metric">
          <span>In preparation</span>
          <strong>{inPreparation}</strong>
        </div>
        <div className="metric">
          <span>Awaiting review</span>
          <strong>{awaitingReview}</strong>
        </div>
        <div className="metric">
          <span>Open tax periods</span>
          <strong>{data?.periods.length ?? 0}</strong>
        </div>
      </section>

      {cases.length > 0 ? (
        <section className="panel" aria-labelledby="needs-action-heading">
          <h2 id="needs-action-heading">What needs action next</h2>
          <p className="muted small">
            Grouped by status and due date. Missing documents and open mismatches are listed in each
            case workspace.
          </p>
          {TRIAGE_LANE_ORDER.filter((lane) => lanes[lane].length > 0).map((lane) => (
            <div key={lane}>
              <h3>
                {TRIAGE_LANE_LABELS[lane]} ({lanes[lane].length})
              </h3>
              <ul>
                {lanes[lane].map((item) => (
                  <li key={item.id}>
                    <a href={`/cases/${item.id}/canvas`}>
                      {caseLabel(item.caseReference, item.id)}
                    </a>{' '}
                    <span className="muted small">
                      {data?.clientNames.get(item.clientId)?.displayName ?? shortId(item.clientId)}
                      {item.dueDate ? `, due ${dueDateLabel(item.dueDate)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : null}

      {cases.length > 0 ? (
        <section className="panel" aria-labelledby="bulk-heading">
          <h2 id="bulk-heading">Check all my cases</h2>
          <p className="muted small">
            Reads readiness for every case above, one result each. It never approves, files or
            changes a case; a blocked case does not stop the others.
          </p>
          <button type="button" onClick={() => void runBulkReadiness()} disabled={bulkBusy}>
            {bulkBusy ? 'Checking…' : 'Check readiness'}
          </button>
          {bulkError ? (
            <p className="problem" role="alert">
              Bulk check failed: {bulkError}
            </p>
          ) : null}
          {bulk ? (
            <div role="status">
              {(
                [
                  ['Completed', bulk.completed],
                  ['Review required', bulk.reviewRequired],
                  ['Blocked', bulk.blocked],
                ] as const
              ).map(([label, items]) => (
                <div key={label}>
                  <h3>
                    {label} ({items.length})
                  </h3>
                  <ul>
                    {items.map((entry) => (
                      <li key={entry.caseId}>
                        <a href={`/cases/${entry.caseId}/canvas`}>{shortId(entry.caseId)}</a>
                        {entry.reasons.length > 0 ? (
                          <span className="muted small"> — {entry.reasons[0]}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="panel" aria-labelledby="assigned-cases-heading">
        <h2 id="assigned-cases-heading">My assigned cases</h2>
        {data?.clientsError ? (
          <p className="problem" role="alert">
            Client names are unavailable: {data.clientsError}
          </p>
        ) : null}
        {cases.length === 0 && !error && !loading ? (
          <p className="muted">
            No cases are assigned to you in this role. Cases appear here once a partner or
            administrator assigns you as preparer or reviewer.
          </p>
        ) : null}
        {cases.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Case</th>
                  <th scope="col">Tax period</th>
                  <th scope="col">Status</th>
                  <th scope="col">Due</th>
                  <th scope="col">My role</th>
                  <th scope="col">Open</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((item) => {
                  const client = data?.clientNames.get(item.clientId);
                  return (
                    <tr key={item.id}>
                      <td>
                        {client ? (
                          client.displayName
                        ) : (
                          <span title={item.clientId}>{shortId(item.clientId)}</span>
                        )}
                      </td>
                      <td>
                        <a href={`/cases/${item.id}/canvas`}>
                          {caseLabel(item.caseReference, item.id)}
                        </a>
                      </td>
                      <td>
                        <div>{item.periodCode}</div>
                        <div className="muted small">{frameworkLabel(item.framework)}</div>
                      </td>
                      <td>
                        <span className={`state ${caseStatusClass(item.status)}`}>
                          {caseStatusLabel(item.status)}
                        </span>
                      </td>
                      <td>{dueDateLabel(item.dueDate)}</td>
                      <td>
                        {assignmentRoleLabel(data?.userId ?? null, {
                          assignedPreparerId: item.assignedPreparerId ?? null,
                          assignedReviewerId: item.assignedReviewerId ?? null,
                        })}
                      </td>
                      <td>
                        <a href={`/cases/${item.id}/canvas`}>Workspace</a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="open-periods-heading">
        <h2 id="open-periods-heading">Open tax periods</h2>
        {data?.periodsError ? (
          <p className="problem" role="alert">
            Open tax periods are unavailable: {data.periodsError}
          </p>
        ) : null}
        {data && data.periods.length === 0 && !data.periodsError ? (
          <p className="muted">No tax period is open for new cases.</p>
        ) : null}
        {data && data.periods.length > visiblePeriods.length ? (
          <p className="muted">
            Showing {visiblePeriods.length} of {data.periods.length} open periods.
          </p>
        ) : null}
        {data && data.periods.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col">Framework</th>
                  <th scope="col">Covers</th>
                </tr>
              </thead>
              <tbody>
                {visiblePeriods.map((period) => (
                  <tr key={period.id}>
                    <td>{periodLabel(period)}</td>
                    <td>{frameworkLabel(period.framework)}</td>
                    <td>
                      {period.periodStart} to {period.periodEnd}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="build-scope-heading">
        <h2 id="build-scope-heading">Build scope</h2>
        <p className="muted">
          This dashboard and the case workspace are read-only workflow navigation. No statutory tax
          computation, official JSON export or filing is enabled; computation screens display
          engineering outputs explicitly marked NOT A TAX RESULT.
        </p>
      </section>
    </main>
  );
}

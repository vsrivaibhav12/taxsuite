'use client';

import { useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../lib/api';
import {
  caseLabel,
  caseStatusClass,
  caseStatusLabel,
  dueDateLabel,
  factValueText,
  frameworkLabel,
  periodLabel,
  problemText,
  purposeLabel,
  reconciliationSummaryText,
  shortId,
  utcTimestamp,
} from '../../../lib/workbench';

type TaxCase = components['schemas']['TaxCase'];
type TaxPeriod = components['schemas']['TaxPeriod'];
type Client = components['schemas']['Client'];
type SourceDocument = components['schemas']['SourceDocument'];
type TaxFact = components['schemas']['TaxFact'];
type ReconciliationSummary = components['schemas']['ReconciliationSummary'];
type CalculationRun = components['schemas']['CalculationRun'];

interface Section<T> {
  items: T[];
  error: string | null;
}

interface WorkspaceData {
  taxCase: TaxCase;
  client: Client | null;
  clientError: string | null;
  period: TaxPeriod | null;
  documents: Section<SourceDocument>;
  facts: Section<TaxFact>;
  reconciliations: Section<ReconciliationSummary>;
  runs: Section<CalculationRun>;
}

const API = '/api/v1';

async function loadJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sectionOf<T>(result: PromiseSettledResult<{ items: T[] }>): Section<T> {
  return result.status === 'fulfilled'
    ? { items: result.value.items, error: null }
    : { items: [], error: messageOf(result.reason) };
}

function SectionProblem({ label, error }: { label: string; error: string | null }) {
  if (!error) return null;
  return (
    <p className="problem" role="alert">
      {label} are unavailable: {error}
    </p>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="muted">{children}</p>;
}

/**
 * Read-only case workspace. It assembles the existing read APIs; confirmation,
 * computation, approval and filing stay in their own audited screens.
 */
export function CaseWorkspace({ caseId }: { caseId: string }) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      const [
        caseResult,
        documentsResult,
        factsResult,
        reconciliationsResult,
        runsResult,
        periodsResult,
      ] = await Promise.allSettled([
        loadJson<TaxCase>(`${API}/tax-cases/${caseId}`),
        loadJson<{ items: SourceDocument[] }>(`${API}/tax-cases/${caseId}/documents`),
        loadJson<{ items: TaxFact[] }>(`${API}/tax-cases/${caseId}/facts`),
        loadJson<{ items: ReconciliationSummary[] }>(
          `${API}/tax-cases/${caseId}/reconciliations?limit=25`,
        ),
        loadJson<{ items: CalculationRun[] }>(`${API}/tax-cases/${caseId}/calculations?limit=25`),
        loadJson<{ items: TaxPeriod[] }>(`${API}/tax-periods`),
      ]);
      if (cancelled) return;

      if (caseResult.status === 'rejected') {
        setError(messageOf(caseResult.reason));
        setLoading(false);
        return;
      }

      const taxCase = caseResult.value;
      const periods = periodsResult.status === 'fulfilled' ? periodsResult.value.items : [];
      const period = periods.find((item) => item.periodCode === taxCase.periodCode) ?? null;

      let client: Client | null = null;
      let clientError: string | null = null;
      try {
        client = await loadJson<Client>(`${API}/clients/${taxCase.clientId}`);
      } catch (clientFailure) {
        clientError = messageOf(clientFailure);
      }
      if (cancelled) return;

      setData({
        taxCase,
        client,
        clientError,
        period,
        documents: sectionOf(documentsResult),
        facts: sectionOf(factsResult),
        reconciliations: sectionOf(reconciliationsResult),
        runs: sectionOf(runsResult),
      });
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [caseId]);

  if (loading) {
    return (
      <main className="review-shell">
        <p className="muted" role="status">
          Loading the case workspace…
        </p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="review-shell">
        <p className="eyebrow">Case workspace</p>
        <h1>Case unavailable</h1>
        <p className="problem" role="alert">
          {error ?? 'The case could not be loaded.'}
        </p>
        <a className="button-link" href="/">
          ← Work dashboard
        </a>
      </main>
    );
  }

  const { taxCase, client, clientError, period } = data;
  const engineeringRuns = data.runs.items.some((run) => run.resultStatus === 'NOT_A_TAX_RESULT');

  return (
    <main className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">
            {client ? (
              client.displayName
            ) : (
              <span title={taxCase.clientId}>Client {shortId(taxCase.clientId)}</span>
            )}
          </p>
          <h1>{caseLabel(taxCase.caseReference, taxCase.id)}</h1>
          <p className="lede">
            {frameworkLabel(taxCase.framework)} ·{' '}
            {period ? periodLabel(period) : taxCase.periodCode}
          </p>
        </div>
        <a className="button-link" href="/">
          ← Work dashboard
        </a>
      </header>

      {clientError ? (
        <p className="problem" role="alert">
          Client details are unavailable: {clientError}
        </p>
      ) : null}

      <p className="notice">
        Read-only workspace. Fact confirmation, computation approval and filing stay in their own
        audited screens; this view changes nothing.
      </p>

      <dl className="detail">
        <dt>Status</dt>
        <dd>
          <span className={`state ${caseStatusClass(taxCase.status)}`}>
            {caseStatusLabel(taxCase.status)}
          </span>
        </dd>
        <dt>Purpose</dt>
        <dd>{purposeLabel(taxCase.purpose)}</dd>
        <dt>Tax period</dt>
        <dd>{period ? periodLabel(period) : taxCase.periodCode}</dd>
        <dt>Framework</dt>
        <dd>{frameworkLabel(taxCase.framework)}</dd>
        <dt>Preparer</dt>
        <dd>
          {taxCase.assignedPreparerId ? (
            <span title={taxCase.assignedPreparerId}>{shortId(taxCase.assignedPreparerId)}</span>
          ) : (
            'Unassigned'
          )}
        </dd>
        <dt>Reviewer</dt>
        <dd>
          {taxCase.assignedReviewerId ? (
            <span title={taxCase.assignedReviewerId}>{shortId(taxCase.assignedReviewerId)}</span>
          ) : (
            'Unassigned'
          )}
        </dd>
        <dt>Due date</dt>
        <dd>{dueDateLabel(taxCase.dueDate)}</dd>
        <dt>Case version</dt>
        <dd>{taxCase.version}</dd>
      </dl>

      <section className="panel" aria-labelledby="documents-heading">
        <h2 id="documents-heading">Documents</h2>
        <SectionProblem label="Documents" error={data.documents.error} />
        {data.documents.items.length === 0 && !data.documents.error ? (
          <Empty>No documents recorded for this case.</Empty>
        ) : null}
        {data.documents.items.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">File</th>
                  <th scope="col">Type</th>
                  <th scope="col">Status</th>
                  <th scope="col">Uploaded</th>
                  <th scope="col">Scan</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.documents.items.map((document) => (
                  <tr key={document.id}>
                    <td>{document.filename}</td>
                    <td>{document.documentType}</td>
                    <td>{document.status}</td>
                    <td>{utcTimestamp(document.uploadedAt)}</td>
                    <td>{document.scanStatus}</td>
                    <td>
                      <a href={`/review/${document.id}`}>Open review</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="facts-heading">
        <h2 id="facts-heading">Recorded facts</h2>
        <SectionProblem label="Recorded facts" error={data.facts.error} />
        {data.facts.items.length === 0 && !data.facts.error ? (
          <Empty>No tax facts are recorded for this case.</Empty>
        ) : null}
        {data.facts.items.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Fact</th>
                  <th scope="col">Value</th>
                  <th scope="col">Type</th>
                  <th scope="col">Status</th>
                  <th scope="col">Confirmed</th>
                </tr>
              </thead>
              <tbody>
                {data.facts.items.map((fact) => (
                  <tr key={fact.id}>
                    <td>
                      <code>{fact.factCode}</code>
                    </td>
                    <td>{factValueText(fact.value)}</td>
                    <td>{fact.valueType}</td>
                    <td>
                      <span className="state">{fact.status}</span>
                    </td>
                    <td>{utcTimestamp(fact.confirmedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="reconciliations-heading">
        <h2 id="reconciliations-heading">Reconciliation runs</h2>
        <SectionProblem label="Reconciliation runs" error={data.reconciliations.error} />
        {data.reconciliations.items.length === 0 && !data.reconciliations.error ? (
          <Empty>No reconciliation runs recorded for this case.</Empty>
        ) : null}
        {data.reconciliations.items.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Sources</th>
                  <th scope="col">Status</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {data.reconciliations.items.map((run) => (
                  <tr key={run.id}>
                    <td>{run.reconciliationType}</td>
                    <td>
                      {run.sourceA} ↔ {run.sourceB}
                    </td>
                    <td>{run.status}</td>
                    <td>{reconciliationSummaryText(run.summary ?? null)}</td>
                    <td>{utcTimestamp(run.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="runs-heading">
        <h2 id="runs-heading">Calculation runs</h2>
        {engineeringRuns ? (
          <p className="notice">
            These are engineering outputs on a synthetic rules release. They are not tax results and
            cannot be filed.
          </p>
        ) : null}
        <SectionProblem label="Calculation runs" error={data.runs.error} />
        {data.runs.items.length === 0 && !data.runs.error ? (
          <Empty>No computation runs recorded for this case.</Empty>
        ) : null}
        {data.runs.items.length > 0 ? (
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Status</th>
                  <th scope="col">Result</th>
                  <th scope="col">Release</th>
                  <th scope="col">Computed</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.items.map((run) => (
                  <tr key={run.id}>
                    <td>#{run.runSequence}</td>
                    <td>{run.computationMode}</td>
                    <td>
                      {run.status}
                      {run.supersededByRunId ? ' · superseded' : ''}
                    </td>
                    <td>
                      {run.resultStatus === 'NOT_A_TAX_RESULT' ? 'Not a tax result' : 'Statutory'}
                    </td>
                    <td>
                      <code>{run.ruleReleaseCode}</code>
                    </td>
                    <td>{utcTimestamp(run.computedAt)}</td>
                    <td>
                      <a href={`/cases/${caseId}/calculations/${run.id}`}>Open run</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </main>
  );
}

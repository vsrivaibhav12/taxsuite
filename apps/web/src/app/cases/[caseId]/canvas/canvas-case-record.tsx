'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import {
  canvasSectionHref,
  CLASSIFICATION_LABELS,
  READINESS_STATE_LABELS,
  snapshotStateLabel,
  type CaseReadiness,
  type ReadinessClassification,
  type ReadinessItem,
  type ReadinessState,
} from '../../../../lib/readiness';
import {
  caseStatusLabel,
  dueDateLabel,
  factValueText,
  frameworkLabel,
  problemText,
  purposeLabel,
  reconciliationSummaryText,
  shortId,
  utcTimestamp,
} from '../../../../lib/workbench';
import { memberName } from '../../../../lib/case-intake';
import type { CanvasData } from '../../../../lib/canvas-data';

type CalculationRun = components['schemas']['CalculationRun'];
type ReconciliationSummary = components['schemas']['ReconciliationSummary'];
type ReconciliationItem = components['schemas']['ReconciliationItem'];

const API = '/api/v1';

/** A named region so a ported legacy section keeps its accessible name. */
export function Region({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  );
}

type RunDecision = CalculationRun['approvals'][number];

/** A rejection is a recorded decision even though only an approval is "active". */
function latestDecisionOf(run: CalculationRun): RunDecision | null {
  const live = run.approvals.filter((approval) => approval.invalidatedAt === null);
  return [...live].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0] ?? null;
}

function decisionLabel(decision: RunDecision): string {
  return `${decision.decision} · ${
    decision.approvalKind === 'STATUTORY_APPROVAL'
      ? 'statutory approval'
      : 'engineering acknowledgement'
  }`;
}

/** Case, status, period and assignments (ported from the legacy "Case and assignments" panel). */
export function CanvasCaseDetails({ data }: { data: CanvasData }) {
  const { taxCase, client, members } = data;
  const person = (id: string | null | undefined) =>
    id ? (members.length > 0 ? memberName(members, id) : 'Assigned') : 'Unassigned';
  return (
    <dl className="canvas-kv" aria-label="Case and assignments">
      <div>
        <dt>Status</dt>
        <dd>{caseStatusLabel(taxCase.status)}</dd>
      </div>
      <div>
        <dt>Purpose</dt>
        <dd>{purposeLabel(taxCase.purpose)}</dd>
      </div>
      <div>
        <dt>Tax period</dt>
        <dd>
          {taxCase.periodCode} · {frameworkLabel(taxCase.framework)}
        </dd>
      </div>
      <div>
        <dt>Preparer</dt>
        <dd>{person(taxCase.assignedPreparerId)}</dd>
      </div>
      <div>
        <dt>Reviewer</dt>
        <dd>{person(taxCase.assignedReviewerId)}</dd>
      </div>
      <div>
        <dt>Due date</dt>
        <dd>{dueDateLabel(taxCase.dueDate)}</dd>
      </div>
      <div>
        <dt>Case version</dt>
        <dd>{taxCase.version}</dd>
      </div>
      <div>
        <dt>Client</dt>
        <dd>
          {client
            ? `${client.displayName} · ${client.clientKind} · PAN ${
                client.panMasked ?? 'not recorded'
              } · Email ${client.emailMasked ?? 'not recorded'}`
            : `Client ${shortId(taxCase.clientId)}`}
        </dd>
      </div>
    </dl>
  );
}

const SEVERITY_CLASSES: Readonly<Record<ReadinessClassification, string>> = Object.freeze({
  BLOCKING: 'missing-blocker',
  REVIEW_REQUIRED: 'missing-warning',
  WARNING: 'missing-warning',
  INFORMATION: 'missing-not-started',
  RESOLVED: 'missing-not-started',
});

const READINESS_CLASSES: Readonly<Record<ReadinessState, string>> = Object.freeze({
  COMPLETE: 'readiness-complete',
  ACTION_REQUIRED: 'readiness-action',
  BLOCKED: 'readiness-blocked',
  NOT_STARTED: 'readiness-not-started',
});

function plural(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

function ReadinessCard({
  code,
  title,
  state,
  summary,
  children,
}: {
  code: 'preparation' | 'tax-data' | 'approval';
  title: string;
  state: ReadinessState;
  summary: string;
  children: ReactNode;
}) {
  return (
    <article
      className="readiness-card"
      data-readiness={code}
      data-state={state}
      aria-label={`${title}: ${READINESS_STATE_LABELS[state]}`}
    >
      <h4>{title}</h4>
      <span className={`readiness-state ${READINESS_CLASSES[state]}`}>
        {READINESS_STATE_LABELS[state]}
      </span>
      <p>{summary}</p>
      {children}
    </article>
  );
}

/** Overall readiness and its three separate dimensions (ported from the legacy "Case readiness"). */
export function CanvasReadiness({
  caseId,
  clientId,
  readiness,
}: {
  caseId: string;
  clientId: string;
  readiness: CaseReadiness | null;
}) {
  if (!readiness) {
    return <p role="alert">Readiness could not be read from the server.</p>;
  }
  const { preparation, taxData, approval } = readiness.dimensions;
  return (
    <>
      <p className="canvas-small" data-testid="overall-readiness" data-state={readiness.overall}>
        Overall: <strong>{READINESS_STATE_LABELS[readiness.overall]}</strong> ·{' '}
        {plural(readiness.counts.BLOCKING, 'blocking item')} ·{' '}
        {plural(readiness.counts.REVIEW_REQUIRED, 'reviewer decision')} ·{' '}
        {plural(readiness.counts.WARNING, 'warning')} · {snapshotStateLabel(readiness.snapshot)}
      </p>
      <div className="readiness-grid">
        <ReadinessCard
          code="preparation"
          title="Preparation progress"
          state={preparation.state}
          summary={preparation.summary}
        >
          <ul className="readiness-steps">
            {preparation.steps.map((step) => (
              <li key={step.code} className={step.done ? 'step-done' : 'step-open'}>
                <span aria-hidden="true">{step.done ? '✓' : '○'}</span>{' '}
                {step.done ? (
                  step.label
                ) : (
                  <a href={canvasSectionHref(clientId, step.section)}>{step.label}</a>
                )}
              </li>
            ))}
          </ul>
        </ReadinessCard>
        <ReadinessCard
          code="tax-data"
          title="Tax-data readiness"
          state={taxData.state}
          summary={taxData.summary}
        >
          <dl className="readiness-counts">
            <dt>Genuine blockers</dt>
            <dd>{taxData.blockerCount}</dd>
            <dt>Warnings</dt>
            <dd>{taxData.warningCount}</dd>
            <dt>Work not started</dt>
            <dd>{taxData.notStartedCount}</dd>
          </dl>
          <p className="canvas-faint canvas-small">
            {taxData.requirementsAvailable
              ? `${plural(
                  taxData.blockerCount + taxData.warningCount + taxData.notStartedCount,
                  'snapshot requirement',
                )} unmet.`
              : 'Snapshot requirements could not be read.'}
          </p>
        </ReadinessCard>
        <ReadinessCard
          code="approval"
          title="Approval readiness"
          state={approval.state}
          summary={approval.summary}
        >
          <p className="canvas-faint canvas-small">
            {approval.runId
              ? `Latest live run #${approval.runSequence ?? '?'}.`
              : 'No live computation run.'}
          </p>
          <p>
            <a
              href={
                approval.runId
                  ? `/cases/${caseId}/calculations/${approval.runId}`
                  : '#drawer-explain'
              }
            >
              {approval.runId ? 'Open the computation run' : 'Go to computation history'}
            </a>
          </p>
        </ReadinessCard>
      </div>
    </>
  );
}

/** Every unresolved readiness item, classified and linked (ported from "Missing information"). */
export function CanvasMissingInfo({
  items,
  hrefFor,
}: {
  items: ReadinessItem[] | null;
  hrefFor: (item: ReadinessItem) => string;
}) {
  if (!items) return <p className="canvas-faint">Readiness is unavailable.</p>;
  const open = items.filter((item) => item.classification !== 'RESOLVED');
  if (open.length === 0) {
    return <p role="status">No outstanding items from the current evidence.</p>;
  }
  return (
    <ul className="missing-list">
      {open.map((item) => (
        <li key={item.id} className={`missing-item ${SEVERITY_CLASSES[item.classification]}`}>
          <span className={`readiness-state ${SEVERITY_CLASSES[item.classification]}`}>
            {item.workState === 'NOT_STARTED' && item.classification !== 'BLOCKING'
              ? 'Not started'
              : item.workState === 'NOT_STARTED'
                ? 'Not started · blocks submission'
                : CLASSIFICATION_LABELS[item.classification]}
          </span>
          <div>
            <strong>{item.title}</strong>
            <p className="canvas-faint canvas-small">{item.detail}</p>
            <p className="canvas-small">
              <a href={hrefFor(item)}>Open</a>{' '}
              <span className="canvas-faint">
                {item.dimension === 'preparation'
                  ? 'Preparation'
                  : item.dimension === 'taxData'
                    ? 'Tax data'
                    : 'Approval'}
              </span>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Latest live run and its recorded decision (ported from the legacy "Review decision" panel). */
export function CanvasReviewDecision({ data }: { data: CanvasData }) {
  const live = data.runs.filter((run) => run.supersededByRunId === null);
  const run = [...live].sort((a, b) => b.runSequence - a.runSequence)[0] ?? null;
  if (!run) {
    return (
      <p className="canvas-faint">
        No live computation run exists, so no review decision can apply.
      </p>
    );
  }
  const decision = latestDecisionOf(run);
  return (
    <>
      <dl className="canvas-kv" aria-label="Review decision">
        <div>
          <dt>Latest live run</dt>
          <dd>
            #{run.runSequence} · {run.status} ·{' '}
            {run.resultStatus === 'NOT_A_TAX_RESULT' ? 'Not a tax result' : 'Statutory'}
          </dd>
        </div>
        <div>
          <dt>Computed</dt>
          <dd>{utcTimestamp(run.computedAt)}</dd>
        </div>
        <div>
          <dt>Decision</dt>
          <dd>{decision ? decisionLabel(decision) : 'No decision recorded'}</dd>
        </div>
        {decision ? (
          <>
            <div>
              <dt>Decided</dt>
              <dd>
                {utcTimestamp(decision.decidedAt)} by{' '}
                {data.members.length > 0
                  ? memberName(data.members, decision.approverId)
                  : 'a member'}
              </dd>
            </div>
            <div>
              <dt>Note</dt>
              <dd>{decision.decisionNote || 'No note recorded'}</dd>
            </div>
            <div>
              <dt>Payload hash</dt>
              <dd className="canvas-mono" title={decision.outputSha256}>
                {decision.outputSha256.slice(0, 16)}…
              </dd>
            </div>
          </>
        ) : null}
      </dl>
      <p>
        <a href={`/cases/${data.taxCase.id}/calculations/${run.id}`}>
          Open the latest computation run
        </a>
      </p>
    </>
  );
}

/** Source documents with their scan state and a link to the full review screen. */
export function CanvasDocumentList({ documents }: { documents: CanvasData['documents'] }) {
  if (documents.length === 0) {
    return <p className="canvas-faint">No documents recorded for this case.</p>;
  }
  return (
    <table className="canvas-table" aria-label="Documents">
      <thead>
        <tr>
          <th>File</th>
          <th>Type</th>
          <th>Status</th>
          <th>Uploaded</th>
          <th>Scan</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {documents.map((document) => (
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
  );
}

/** Every recorded fact with its status; only confirmed facts feed a snapshot. */
export function CanvasRecordedFacts({ facts }: { facts: CanvasData['facts'] }) {
  const count = (status: string) => facts.filter((fact) => fact.status === status).length;
  if (facts.length === 0) return <p className="canvas-faint">No tax facts are recorded.</p>;
  return (
    <>
      <p className="canvas-faint canvas-small">
        {count('CONFIRMED')} confirmed · {count('PROPOSED')} proposed · {count('DISPUTED')}{' '}
        disputed. Only confirmed facts feed a computation snapshot.
      </p>
      <table className="canvas-table" aria-label="Recorded facts">
        <thead>
          <tr>
            <th>Fact</th>
            <th>Value</th>
            <th>Type</th>
            <th>Status</th>
            <th>Confirmed</th>
          </tr>
        </thead>
        <tbody>
          {facts.map((fact) => (
            <tr key={fact.id}>
              <td className="canvas-mono">{fact.factCode}</td>
              <td>{factValueText(fact.value)}</td>
              <td>{fact.valueType}</td>
              <td>{fact.status}</td>
              <td>{utcTimestamp(fact.confirmedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

interface ReconciliationView {
  summary: ReconciliationSummary;
  items: ReconciliationItem[] | null;
  latest: boolean;
  itemsError: string | null;
}

async function loadReconciliations(caseId: string): Promise<ReconciliationView[]> {
  const response = await apiFetch(`${API}/tax-cases/${caseId}/reconciliations?limit=25`);
  if (!response.ok) throw new Error(await problemText(response));
  const summaries = ((await response.json()) as { items: ReconciliationSummary[] }).items;
  const latestByType = new Map<string, string>();
  for (const summary of summaries) {
    if (!latestByType.has(summary.reconciliationType)) {
      latestByType.set(summary.reconciliationType, summary.id);
    }
  }
  return Promise.all(
    summaries.map(async (summary): Promise<ReconciliationView> => {
      if (latestByType.get(summary.reconciliationType) !== summary.id) {
        return { summary, items: null, latest: false, itemsError: null };
      }
      try {
        const page = await apiFetch(
          `${API}/tax-cases/${caseId}/reconciliations/${summary.id}/items?limit=100`,
        );
        if (!page.ok) throw new Error(await problemText(page));
        const body = (await page.json()) as { items: ReconciliationItem[] };
        return { summary, items: body.items, latest: true, itemsError: null };
      } catch (failure) {
        return {
          summary,
          items: null,
          latest: true,
          itemsError: failure instanceof Error ? failure.message : String(failure),
        };
      }
    }),
  );
}

function UnresolvedItems({ view }: { view: ReconciliationView }) {
  const type = view.summary.reconciliationType;
  if (view.itemsError) {
    return (
      <p role="alert">
        Items for the latest {type} run are unavailable: {view.itemsError}
      </p>
    );
  }
  if (view.summary.status === 'FAILED') {
    return <p role="alert">The latest {type} run failed; no source comparison exists.</p>;
  }
  const unresolved =
    view.items?.filter((item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === null) ??
    [];
  if (unresolved.length === 0) {
    return (
      <p className="canvas-faint canvas-small">Latest {type} run: no unresolved differences.</p>
    );
  }
  return (
    <>
      <h4>
        Unresolved differences in the latest {type} run ({unresolved.length})
      </h4>
      <table className="canvas-table">
        <thead>
          <tr>
            <th>Match</th>
            <th>Source A</th>
            <th>Source B</th>
            <th>Difference</th>
            <th>Explanation</th>
          </tr>
        </thead>
        <tbody>
          {unresolved.map((item) => (
            <tr key={item.id}>
              <td>{item.matchStatus}</td>
              <td>
                {item.sourceAReference ?? '—'} ({item.amountA ?? '—'})
              </td>
              <td>
                {item.sourceBReference ?? '—'} ({item.amountB ?? '—'})
              </td>
              <td className="canvas-num">{item.differenceAmount ?? '—'}</td>
              <td>{item.explanation ?? 'No explanation recorded'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Reconciliation history (ported from the legacy "Reconciliation runs" panel); read-only. */
export function CanvasReconciliationRuns({
  caseId,
  reloadKey,
}: {
  caseId: string;
  reloadKey: string;
}) {
  const [views, setViews] = useState<ReconciliationView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadReconciliations(caseId)
      .then((next) => {
        if (cancelled) return;
        setViews(next);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : String(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, reloadKey]);

  if (error) return <p role="alert">Reconciliation runs are unavailable: {error}</p>;
  if (!views) return <p className="canvas-faint">Loading reconciliation runs…</p>;
  if (views.length === 0) {
    return <p className="canvas-faint">No reconciliation runs recorded for this case.</p>;
  }
  return (
    <>
      <table className="canvas-table" aria-label="Reconciliation runs">
        <thead>
          <tr>
            <th>Type</th>
            <th>Sources</th>
            <th>Status</th>
            <th>Outcome</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {views.map((view) => (
            <tr key={view.summary.id}>
              <td>{view.summary.reconciliationType}</td>
              <td>
                {view.summary.sourceA} ↔ {view.summary.sourceB}
              </td>
              <td>{view.summary.status}</td>
              <td>{reconciliationSummaryText(view.summary.summary ?? null)}</td>
              <td>{utcTimestamp(view.summary.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {views
        .filter((view) => view.latest)
        .map((view) => (
          <UnresolvedItems key={view.summary.id} view={view} />
        ))}
    </>
  );
}

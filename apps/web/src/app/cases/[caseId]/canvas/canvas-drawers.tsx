'use client';

import dynamic from 'next/dynamic';
import type { MouseEvent, ReactNode } from 'react';
import type { components } from '@taxsuite/api-client';
import { CaseProgress } from '../../../../components/case-progress';
import { PreviewPanel } from '../../../../components/preview-panel';
import { CanvasFactReview } from './canvas-fact-review';
import {
  CanvasCaseDetails,
  CanvasDocumentList,
  Region,
  CanvasMissingInfo,
  CanvasReadiness,
  CanvasReconciliationRuns,
  CanvasRecordedFacts,
  CanvasReviewDecision,
} from './canvas-case-record';
import { PortalIssues } from './canvas-portal-issues';
import { TdsCrossYearList } from '../../../../components/tds-cross-year-list';
import { PriorYearMissingItems } from '../../../../components/prior-year-missing-items';
import { canvasSectionHref } from '../../../../lib/readiness';
import { DRAWER_LABELS, type DrawerId } from '../../../../lib/canvas';
import { latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';
import { utcTimestamp } from '../../../../lib/workbench';

type CalculationRun = components['schemas']['CalculationRun'];

// The heavy drawers load only when opened, so they stay out of the canvas route's first load.
const ImportsReconciliation = dynamic(() =>
  import('../../../../components/imports-reconciliation').then((m) => m.ImportsReconciliation),
);
const CanvasOpsDrawer = dynamic(() => import('./canvas-ops-drawer').then((m) => m.CanvasOpsDrawer));
const CanvasPackageReview = dynamic(() =>
  import('./canvas-package-review').then((m) => m.CanvasPackageReview),
);
const CanvasBooksDrawer = dynamic(() =>
  import('./canvas-books-drawer').then((m) => m.CanvasBooksDrawer),
);
const CanvasNoticesDrawer = dynamic(() =>
  import('./canvas-notices-drawer').then((m) => m.CanvasNoticesDrawer),
);

function Frame({
  id,
  subtitle,
  onClose,
  children,
}: {
  id: DrawerId;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="canvas-drawer-body">
      <header>
        <div>
          <h2>{DRAWER_LABELS[id]}</h2>
          <p className="canvas-faint canvas-small">{subtitle}</p>
        </div>
        <button type="button" className="canvas-drawer-btn" onClick={onClose}>
          Close <kbd>Esc</kbd>
        </button>
      </header>
      {children}
    </div>
  );
}

function runDecision(run: CalculationRun): string {
  return run.resultStatus === 'NOT_A_TAX_RESULT' ? 'engineering preview' : 'statutory result';
}

/** FY2025-26 is the income year of AY 2026-27; null when the code is not an FY code (Act 2025 tax years). */
function assessmentYearOf(periodCode: string): string | null {
  const match = /^FY(\d{4})-(\d{2})$/.exec(periodCode);
  if (!match?.[1] || !match[2]) return null;
  const start = Number(match[1]) + 1;
  return `AY ${start}-${String((Number(match[2]) + 1) % 100).padStart(2, '0')}`;
}

export function CanvasDrawer({
  id,
  data,
  locked,
  onClose,
  onChanged,
  onCaseAdvanced,
  onOpenDrawer,
  onJumpToSection,
  onFocusField,
}: {
  id: DrawerId;
  data: CanvasData;
  locked: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Non-input mutations (status, freeze, package review, recompute) reload without marking figures stale. */
  onCaseAdvanced?: () => void;
  onOpenDrawer?: (drawer: DrawerId) => void;
  onJumpToSection?: (sectionId: string) => void;
  /** Scroll to and focus a sheet field or section (`section:<id>`); see focusField in the workspace. */
  onFocusField?: (focusKey: string) => void;
}) {
  const { taxCase } = data;
  const clientsById = new Map(data.clients.map((client) => [client.id, client]));
  const refreshWithoutStale = onCaseAdvanced ?? onChanged;

  function handleReadinessLinkClick(event: MouseEvent<HTMLElement>) {
    const anchor = (event.target as HTMLElement | null)?.closest('a');
    const href = anchor?.getAttribute('href');
    if (!href) return;
    if (href.startsWith('#sheet-')) {
      event.preventDefault();
      const sectionId = href.slice('#sheet-'.length);
      onClose();
      onJumpToSection?.(sectionId);
      window.history.replaceState(null, '', href);
    } else if (href === '#drawer-ais') {
      event.preventDefault();
      onOpenDrawer?.('ais');
    } else if (href === '#drawer-explain') {
      event.preventDefault();
      onOpenDrawer?.('explain');
    } else if (href === '#drawer-review') {
      event.preventDefault();
      onOpenDrawer?.('review');
    }
  }

  if (id === 'ais') {
    return (
      <Frame id={id} subtitle="Source documents and import reconciliation" onClose={onClose}>
        <p className="canvas-faint canvas-small">
          Extracted and imported values are proposals. Each needs a preparer decision; nothing is
          bulk-accepted.
        </p>
        <h3>Fact review</h3>
        <CanvasFactReview
          key={taxCase.id}
          documents={data.documents}
          locked={locked}
          onChanged={onChanged}
        />
        <Region title="Imports and reconciliation">
          <ImportsReconciliation
            caseId={taxCase.id}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
        </Region>
        <Region title="Rule 37BA cross-year TDS">
          <TdsCrossYearList caseId={taxCase.id} locked={locked} />
        </Region>
        <Region title="Documents">
          <CanvasDocumentList documents={data.documents} />
        </Region>
        <Region title="Recorded facts">
          <CanvasRecordedFacts facts={data.facts} />
        </Region>
        <Region title="Reconciliation runs">
          <CanvasReconciliationRuns caseId={taxCase.id} reloadKey={data.loadedAt} />
        </Region>
        <Region title="Compare with last year's return">
          <PriorYearMissingItems
            caseId={taxCase.id}
            assessmentYearLabel={assessmentYearOf(taxCase.periodCode)}
          />
        </Region>
      </Frame>
    );
  }

  if (id === 'queue') {
    return (
      <Frame id={id} subtitle="Cases assigned to you. PANs are masked." onClose={onClose}>
        <table className="canvas-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>PAN</th>
              <th>Period</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.assignedCases.map((candidate) => {
              const owner = clientsById.get(candidate.clientId);
              return (
                <tr key={candidate.id}>
                  <td>{owner?.displayName ?? 'Client'}</td>
                  <td className="canvas-mono">{owner?.panMasked ?? '—'}</td>
                  <td>
                    {candidate.periodCode} ·{' '}
                    {candidate.framework === 'ACT_2025' ? 'Act 2025' : 'Act 1961'}
                  </td>
                  <td>{candidate.status}</td>
                  <td>
                    <a href={`/cases/${candidate.id}/canvas`}>Open</a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {data.assignedCases.length === 0 ? (
          <p className="canvas-faint">No cases are assigned to you.</p>
        ) : null}
      </Frame>
    );
  }

  if (id === 'portal') {
    return (
      <Frame id={id} subtitle="Frozen return packages with their pinned schema" onClose={onClose}>
        <p className="canvas-banner">
          Manual official JSON export only. ERI submission is disabled. Nothing here files or
          e-verifies.
        </p>
        <table className="canvas-table">
          <thead>
            <tr>
              <th>v</th>
              <th>Form</th>
              <th>Schema release</th>
              <th>Schema SHA-256</th>
              <th>Payload SHA-256</th>
              <th>Issues</th>
            </tr>
          </thead>
          <tbody>
            {data.packages.map((pkg) => (
              <tr key={pkg.id}>
                <td>
                  {pkg.version}
                  {pkg.current ? ' · current' : pkg.superseded ? ' · superseded' : ''}
                </td>
                <td>{pkg.formCode}</td>
                <td>
                  {pkg.schemaRelease.schemaReleaseId} ({pkg.schemaRelease.schemaVersion},{' '}
                  {pkg.schemaRelease.approvalStatus.toLowerCase()})
                </td>
                <td className="canvas-mono" title={pkg.schemaRelease.schemaSha256}>
                  {pkg.schemaRelease.schemaSha256.slice(0, 12)}…
                </td>
                <td className="canvas-mono" title={pkg.payloadSha256}>
                  {pkg.payloadSha256.slice(0, 12)}…
                </td>
                <td>{pkg.validationIssueCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.packages.length === 0 ? (
          <p className="canvas-faint">
            No return package has been frozen. Field-level schema errors (with jump to field) appear
            here once a package has been validated.
          </p>
        ) : null}
        <PortalIssues
          caseId={taxCase.id}
          runId={latestRunWithOutput(data.runs)?.id ?? null}
          onJump={(focusKey) => {
            onClose();
            onFocusField?.(focusKey);
          }}
        />
        <h3>Freeze and review</h3>
        <CanvasPackageReview
          key={taxCase.id}
          caseId={taxCase.id}
          packages={data.packages}
          runs={data.runs}
          locked={locked}
          onChanged={refreshWithoutStale}
        />
      </Frame>
    );
  }

  if (id === 'review') {
    return (
      <Frame
        id={id}
        subtitle="Approval is recorded against a payload hash; any later change invalidates it"
        onClose={onClose}
      >
        <h3>Case status</h3>
        <div onClick={handleReadinessLinkClick}>
          <CaseProgress
            caseId={taxCase.id}
            status={taxCase.status}
            etag={data.taxCaseEtag}
            submission={data.readiness?.submission ?? null}
            sectionLink={(section) => canvasSectionHref(taxCase.clientId, section)}
            onChanged={refreshWithoutStale}
          />
        </div>
        <Region title="Case readiness">
          <div onClick={handleReadinessLinkClick}>
            <CanvasReadiness
              caseId={taxCase.id}
              clientId={taxCase.clientId}
              readiness={data.readiness}
            />
          </div>
        </Region>
        <Region title="Case and assignments">
          <CanvasCaseDetails data={data} />
        </Region>
        <Region title="Missing information">
          <div onClick={handleReadinessLinkClick}>
            <CanvasMissingInfo
              items={data.readiness?.items ?? null}
              hrefFor={(item) => canvasSectionHref(taxCase.clientId, item.section, item.targetId)}
            />
          </div>
        </Region>
        <Region title="Review decision">
          <CanvasReviewDecision data={data} />
        </Region>
        <h3>Calculation runs</h3>
        <ul className="canvas-list">
          {data.runs.slice(0, 8).map((run) => (
            <li key={run.id}>
              <span>
                Run #{run.runSequence} · {runDecision(run)} · {run.computationMode} · {run.status}
                {run.supersededByRunId ? ' · superseded' : ''} ·{' '}
                <span className="canvas-mono">{run.ruleReleaseCode}</span> ·{' '}
                {utcTimestamp(run.computedAt)}
              </span>
              <a href={`/cases/${taxCase.id}/calculations/${run.id}`}>Open and decide</a>
            </li>
          ))}
          {data.runs.length === 0 ? <li className="canvas-faint">No runs yet.</li> : null}
        </ul>
        <h3>Return packages</h3>
        <CanvasPackageReview
          key={taxCase.id}
          caseId={taxCase.id}
          packages={data.packages}
          runs={data.runs}
          locked={locked}
          onChanged={refreshWithoutStale}
        />
        <p className="canvas-faint canvas-small">
          Approval is recorded against a payload hash; any later change invalidates it and requires
          a new sign-off. The server refuses a filing approval while any release gate is open, so no
          approve action is offered here.
        </p>
      </Frame>
    );
  }

  if (id === 'explain') {
    const run = latestRunWithOutput(data.runs);
    return (
      <Frame
        id={id}
        subtitle="Every figure with its rule, source and explanation (R8)"
        onClose={onClose}
      >
        {run?.output?.trace?.length ? (
          <table className="canvas-table">
            <thead>
              <tr>
                <th>Line</th>
                <th>Amount</th>
                <th>Provision</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              {[...run.output.trace]
                .sort((a, b) => a.sequence - b.sequence)
                .map((line) => (
                  <tr key={`${line.sequence}-${line.lineCode}`}>
                    <td>{line.label}</td>
                    <td className="canvas-num">{line.amount ?? '—'}</td>
                    <td className="canvas-mono">{line.legalProvision ?? '—'}</td>
                    <td>{line.explanation}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        ) : (
          <p className="canvas-faint">No stored run with a trace yet.</p>
        )}
        <h3>Recompute</h3>
        <p className="canvas-faint canvas-small">
          A recompute freezes the current inputs into a new immutable snapshot and runs the released
          rules. It is never started automatically.
        </p>
        <div onClick={handleReadinessLinkClick}>
          <PreviewPanel
            key={`${taxCase.id}:${taxCase.version}`}
            caseId={taxCase.id}
            framework={taxCase.framework ?? ''}
            inputs={{
              confirmedFacts: data.facts.filter((fact) => fact.status === 'CONFIRMED'),
              incomeItems: data.income,
              deductionClaims: data.deductions,
              taxCredits: data.credits,
              taxElections: data.elections,
            }}
            onRan={refreshWithoutStale}
          />
        </div>
      </Frame>
    );
  }

  if (id === 'ops') {
    return (
      <Frame id={id} subtitle="Billing, registers and governance (firm-wide)" onClose={onClose}>
        <CanvasOpsDrawer data={data} />
      </Frame>
    );
  }

  if (id === 'books') {
    return (
      <Frame id={id} subtitle="Tally trial balance: proposals until you confirm" onClose={onClose}>
        <CanvasBooksDrawer data={data} />
      </Frame>
    );
  }

  if (id === 'notices') return <CanvasNoticesDrawer data={data} onClose={onClose} />;

  return (
    <Frame id={id} subtitle="Not available" onClose={onClose}>
      <p className="canvas-faint">This drawer has no backing API yet.</p>
    </Frame>
  );
}

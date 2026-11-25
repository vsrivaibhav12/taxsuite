'use client';

import type { ReactNode } from 'react';
import type { components } from '@taxsuite/api-client';
import { ImportsReconciliation } from '../../../../components/imports-reconciliation';
import { PreviewPanel } from '../../../../components/preview-panel';
import { DRAWER_LABELS, type DrawerId } from '../../../../lib/canvas';
import { latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';
import { utcTimestamp } from '../../../../lib/workbench';

type CalculationRun = components['schemas']['CalculationRun'];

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

export function CanvasDrawer({
  id,
  data,
  locked,
  onClose,
  onChanged,
}: {
  id: DrawerId;
  data: CanvasData;
  locked: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { taxCase } = data;
  const clientsById = new Map(data.clients.map((client) => [client.id, client]));

  if (id === 'ais') {
    return (
      <Frame id={id} subtitle="Source documents and import reconciliation (R12)" onClose={onClose}>
        <p className="canvas-faint canvas-small">
          Extracted and imported values are proposals. Each needs a preparer decision; nothing is
          bulk-accepted.
        </p>
        <ul className="canvas-list">
          {data.documents.map((document) => (
            <li key={document.id}>
              <span>{document.filename}</span>
              <a href={`/review/${document.id}`}>Review facts</a>
            </li>
          ))}
          {data.documents.length === 0 ? (
            <li className="canvas-faint">No documents uploaded for this case.</li>
          ) : null}
        </ul>
        <ImportsReconciliation
          caseId={taxCase.id}
          documents={data.documents}
          locked={locked}
          onChanged={onChanged}
        />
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
      <Frame
        id={id}
        subtitle="Frozen return packages with their pinned schema (R10)"
        onClose={onClose}
      >
        <p className="canvas-banner">
          Manual official JSON export only. ERI submission is disabled (R11/R14). Nothing here files
          or e-verifies.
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
      </Frame>
    );
  }

  if (id === 'review') {
    return (
      <Frame
        id={id}
        subtitle="Approval is recorded against a payload hash; any later change invalidates it (R13)"
        onClose={onClose}
      >
        <h3>Calculation runs</h3>
        <ul className="canvas-list">
          {data.runs.slice(0, 8).map((run) => (
            <li key={run.id}>
              <span>
                Run #{run.runSequence} · {runDecision(run)} · {utcTimestamp(run.computedAt)}
              </span>
              <a href={`/cases/${taxCase.id}/calculations/${run.id}`}>Open and decide</a>
            </li>
          ))}
          {data.runs.length === 0 ? <li className="canvas-faint">No runs yet.</li> : null}
        </ul>
        <h3>Return packages</h3>
        <ul className="canvas-list">
          {data.packages.map((pkg) => (
            <li key={pkg.id}>
              <span>
                v{pkg.version} · {pkg.kind.toLowerCase().replace('_', ' ')} ·{' '}
                <span className="canvas-mono">{pkg.payloadSha256.slice(0, 12)}…</span>
              </span>
              <a href={`/cases/${taxCase.id}/return-packages/${pkg.id}`}>Review and sign</a>
            </li>
          ))}
          {data.packages.length === 0 ? (
            <li className="canvas-faint">No package has been frozen for review.</li>
          ) : null}
        </ul>
        <p className="canvas-faint canvas-small">
          Approvals are made on the run and package pages, where the reviewer role and the hash are
          checked by the server.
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
        <PreviewPanel
          key={`${taxCase.id}:${taxCase.version}:${data.loadedAt}`}
          caseId={taxCase.id}
          framework={taxCase.framework ?? ''}
          inputs={{
            confirmedFacts: data.facts.filter((fact) => fact.status === 'CONFIRMED'),
            incomeItems: data.income,
            deductionClaims: data.deductions,
            taxCredits: data.credits,
            taxElections: data.elections,
          }}
          onRan={onChanged}
        />
      </Frame>
    );
  }

  return (
    <Frame id={id} subtitle="Not available" onClose={onClose}>
      <p className="canvas-faint">This drawer has no backing API yet.</p>
    </Frame>
  );
}

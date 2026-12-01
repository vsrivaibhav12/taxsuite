'use client';

import { useEffect, useMemo, useState } from 'react';
import { ReturnPackagePanel } from '../../../../../../components/return-package-panel';
import { apiFetch } from '../../../../../../lib/api';
import {
  MAPPING_STATUS_LABEL,
  groupIssuesBySection,
  isFilled,
  stripFormRoot,
  summariseSections,
  type ReturnDraft,
} from '../../../../../../lib/return-draft';

async function readProblem(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string; code?: string };
    return body.detail ?? body.code ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}

export function ReturnDraftReview({ caseId, runId }: { caseId: string; runId: string }) {
  const [draft, setDraft] = useState<ReturnDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAllMapping, setShowAllMapping] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/v1/tax-cases/${caseId}/calculations/${runId}/return-draft`)
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(await readProblem(response));
          return;
        }
        setDraft((await response.json()) as ReturnDraft);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setLoadError(failure instanceof Error ? failure.message : String(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, runId]);

  const sections = useMemo(() => (draft ? summariseSections(draft) : []), [draft]);
  const issueGroups = useMemo(
    () => (draft ? groupIssuesBySection(draft.validation.issues) : []),
    [draft],
  );

  if (loadError) {
    return (
      <main id="main-content" className="review-shell">
        <p className="problem" role="alert">
          The return draft could not be built: {loadError}
        </p>
        <a href={`/cases/${caseId}/calculations/${runId}`}>Back to the computation run</a>
      </main>
    );
  }
  if (!draft) {
    return (
      <main id="main-content" className="review-shell">
        <p>Building the return review draft…</p>
      </main>
    );
  }

  const mapping = showAllMapping
    ? draft.mapping
    : draft.mapping.filter((entry) => !isFilled(entry));

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">
            Return draft · {draft.formCode} · AY {draft.assessmentYear}
          </p>
          <h1>{draft.formCode} review draft</h1>
          <p className="lede">
            Adapter {draft.adapterVersion} · schema {draft.schemaRelease.schemaVersion} (
            {draft.schemaRelease.approvalStatus.toLowerCase()})
          </p>
        </div>
        <span className="badge badge-danger">NOT FOR FILING</span>
      </header>

      <p className="notice notice-danger" role="alert">
        {draft.disclaimer}
      </p>

      {draft.identityIncluded ? (
        <p className="notice" role="note">
          Identity details are included from the client record and the return identity, and shown
          masked here. Complete or correct them on the{' '}
          <a href={`/clients/${draft.clientId}/taxpayer-identity`}>return identity page</a>.
        </p>
      ) : (
        <p className="notice" role="note">
          Your role cannot read identity details, so those sections are left empty in this view.
        </p>
      )}

      <section className="panel" aria-label="Release gates">
        <h2>Why this cannot be exported</h2>
        <p className="lede">
          Export unlocks only when every gate below has passed. Nothing here is saved, approved or
          sent anywhere.
        </p>
        <ul className="plain-list">
          {draft.gates.map((gate) => (
            <li key={gate.id}>
              <strong>
                {gate.status === 'PASSED' ? '✔' : gate.status === 'UNVERIFIED' ? '◐' : '✖'}
              </strong>{' '}
              {gate.label}
              <br />
              <span className="muted small">{gate.detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="Coverage by section">
        <h2>Coverage by {draft.formCode} section</h2>
        <p className="lede">
          “Filled” values come from the saved computation. “Empty” fields have no source yet, and
          the official schema reports each missing required item.
        </p>
        <div className="table-scroll">
          <table className="trace-table" aria-label="Coverage by section">
            <thead>
              <tr>
                <th scope="col">Section</th>
                <th scope="col">Fields filled</th>
                <th scope="col">Fields empty</th>
                <th scope="col">Schema errors</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((row) => (
                <tr key={row.section}>
                  <th scope="row">{row.section}</th>
                  <td>{row.filled}</td>
                  <td>{row.empty}</td>
                  <td>{row.schemaIssues}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-label="Field mapping">
        <h2>Field mapping</h2>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={showAllMapping}
            onChange={(event) => setShowAllMapping(event.target.checked)}
          />{' '}
          Include fields that were filled
        </label>
        <div className="table-scroll">
          <table className="trace-table" aria-label="Field mapping">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Status</th>
                <th scope="col">Source</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {mapping.map((entry) => (
                <tr key={`${entry.path}-${entry.status}`}>
                  <th scope="row" className="small">
                    {stripFormRoot(entry.path)}
                  </th>
                  <td>{MAPPING_STATUS_LABEL[entry.status]}</td>
                  <td className="small">{entry.source}</td>
                  <td className="small">{entry.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-label="Official schema validation">
        <h2>Official schema validation</h2>
        <p className="muted small">
          Pinned schema {draft.schemaRelease.schemaFileName} ({draft.schemaRelease.schemaVersion},{' '}
          {draft.schemaRelease.approvalStatus.toLowerCase()}) · released{' '}
          {draft.schemaRelease.releaseDate} · retrieved {draft.schemaRelease.retrievedOn} ·{' '}
          <a href={draft.schemaRelease.sourceUrl} rel="noreferrer noopener">
            official source
          </a>{' '}
          · sha256 {draft.schemaRelease.schemaSha256}
        </p>
        <p className={draft.validation.passed ? 'notice' : 'notice notice-danger'} role="status">
          {draft.validation.passed
            ? 'The draft satisfies the pinned schema structure.'
            : `${draft.validation.issueCount} schema issue(s): ${draft.validation.incompleteMappingCount} incomplete mapping (expected while identity, bank and verification data are not mapped), ${draft.validation.schemaDefectCount} schema defect(s).`}
        </p>
        <p className="muted small">
          Schema validity is serialization validity only. It does not show the tax is correct, and
          nothing here is corrected automatically.
        </p>
        {issueGroups.map(([section, issues]) => (
          <details key={section}>
            <summary>
              {section} · {issues.length}
            </summary>
            <ul className="plain-list small">
              {issues.map((issue, index) => (
                <li key={`${issue.pointer}-${index}`}>
                  <strong>
                    {issue.category === 'INCOMPLETE_MAPPING'
                      ? 'Incomplete mapping'
                      : 'Schema defect'}
                  </strong>{' '}
                  <code>{issue.pointer}</code> — {issue.message}
                </li>
              ))}
            </ul>
          </details>
        ))}
        {draft.validation.issueCount > draft.validation.issues.length && (
          <p className="muted small">
            Showing the first {draft.validation.issues.length} of {draft.validation.issueCount}.
          </p>
        )}
      </section>

      <section className="panel" aria-label="Draft payload">
        <h2>Draft payload</h2>
        <p className="muted small">
          payload sha256 {draft.payloadSha256} · schema sha256 {draft.schemaRelease.schemaSha256}
        </p>
        <details>
          <summary>Show JSON</summary>
          <pre className="json-view">{JSON.stringify(draft.payload, null, 2)}</pre>
        </details>
      </section>

      <ReturnPackagePanel caseId={caseId} runId={runId} canFreeze={draft.identityIncluded} />

      <p>
        <a href={`/cases/${caseId}/calculations/${runId}`}>Back to the computation run</a>
      </p>
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import { sectionFocusKey, sheetSectionForPath } from '../../../../lib/draft-targets';
import { sectionOf, stripFormRoot, type ReturnDraft } from '../../../../lib/return-draft';
import { problemText } from '../../../../lib/workbench';

/**
 * Schema validation issues of the latest return draft, each with a jump to the
 * sheet section that holds the facts behind it. The draft is a read-only mirror of
 * the adapter output: a path that maps to no sheet section says so instead of
 * pointing somewhere plausible.
 */
export function PortalIssues({
  caseId,
  runId,
  onJump,
}: {
  caseId: string;
  runId: string | null;
  onJump: (focusKey: string) => void;
}) {
  const [draft, setDraft] = useState<ReturnDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    void apiFetch(`/api/v1/tax-cases/${caseId}/calculations/${runId}/return-draft`)
      .then(async (response) => {
        if (cancelled) return;
        if (response.ok) setDraft((await response.json()) as ReturnDraft);
        else setError(await problemText(response));
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : String(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, runId]);

  if (!runId) {
    return (
      <p className="canvas-faint">
        No successful run yet, so there is no return draft to validate.
      </p>
    );
  }
  if (error) {
    return (
      <p className="canvas-banner canvas-banner-bad" role="alert">
        The return draft could not be read: {error}
      </p>
    );
  }
  if (!draft) return <p className="canvas-faint">Reading the return draft…</p>;

  const { issues, passed } = draft.validation;
  return (
    <>
      <h3>Schema validation of the latest draft</h3>
      <p className="canvas-faint canvas-small">
        {draft.formCode} · schema {draft.schemaRelease.schemaReleaseId} (
        {draft.schemaRelease.approvalStatus.toLowerCase()}) ·{' '}
        <span className="canvas-mono" title={draft.payloadSha256}>
          payload {draft.payloadSha256.slice(0, 12)}…
        </span>
      </p>
      {passed ? (
        <p className="canvas-faint">
          No schema issues. The draft still lists open gates in Review.
        </p>
      ) : (
        <table className="canvas-table">
          <thead>
            <tr>
              <th>Section</th>
              <th>Issue</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {issues.map((issue, index) => {
              const target = sheetSectionForPath(issue.path);
              return (
                <tr key={`${issue.code}-${index}`}>
                  <td>{sectionOf(issue.path)}</td>
                  <td>
                    {issue.message}
                    <br />
                    <span className="canvas-mono canvas-faint" title={issue.path}>
                      {stripFormRoot(issue.path)}
                    </span>
                  </td>
                  <td>
                    {target ? (
                      <button
                        type="button"
                        className="canvas-link"
                        onClick={() => onJump(sectionFocusKey(target))}
                      >
                        Jump to sheet
                      </button>
                    ) : (
                      <span className="canvas-faint canvas-small">no sheet field</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

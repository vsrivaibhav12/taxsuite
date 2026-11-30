'use client';

import { useState } from 'react';
import { apiFetch } from '../lib/api';
import { buildClientRequest } from '../lib/client-request';
import {
  findMissingItems,
  type CurrentCaseInputs,
  type MissingItemReport,
} from '../lib/itr-rollforward';
import { problemText } from '../lib/workbench';

const API = '/api/v1';
const MAX_BYTES = 5 * 1024 * 1024;

async function listOf<T>(url: string): Promise<T[]> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return ((await response.json()) as { items: T[] }).items;
}

/**
 * Advisory prior-year check. The preparer supplies last year's ITR JSON; it is
 * read in the browser and compared with what is entered now. Nothing is
 * uploaded, stored, filled in or changed, and no tax is computed (R14, R12).
 */
export function PriorYearMissingItems({
  caseId,
  assessmentYearLabel,
}: {
  caseId: string;
  assessmentYearLabel: string | null;
}) {
  const [report, setReport] = useState<MissingItemReport | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(file: File | undefined): Promise<void> {
    setReport(null);
    setProblem(null);
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setProblem('That file is larger than 5 MB; choose the exported ITR JSON itself.');
      return;
    }
    setBusy(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        setProblem('That file is not valid JSON, so nothing was compared.');
        return;
      }
      const [incomeItems, deductionClaims, capital] = await Promise.all([
        listOf<CurrentCaseInputs['incomeItems'][number]>(`${API}/tax-cases/${caseId}/income-items`),
        listOf<{ provisionCode: string }>(`${API}/tax-cases/${caseId}/deductions`),
        listOf<unknown>(`${API}/tax-cases/${caseId}/capital-transactions`),
      ]);
      setReport(
        findMissingItems(
          parsed,
          { incomeItems, deductionClaims, capitalTransactionCount: capital.length },
          { caseAssessmentYear: assessmentYearLabel },
        ),
      );
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="muted">
        Choose last year&apos;s return (the exported ITR JSON) to see what it reported that is not
        entered here. It is a prompt to check, not a finding: the file is read in your browser,
        nothing is uploaded, filled in or changed, and no tax is computed. Only the file you choose
        is used; earlier cases are not consulted.
      </p>
      <label className="field" htmlFor="prior-year-file">
        Last year&apos;s ITR JSON
        <input
          id="prior-year-file"
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => {
            void check(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      {problem ? (
        <p className="problem" role="alert">
          {problem}
        </p>
      ) : null}
      {report ? (
        <div role="status" aria-label="Prior-year comparison">
          {report.yearNote ? <p className="problem">{report.yearNote}</p> : null}
          {report.alerts.length === 0 ? (
            <p className="muted">
              Nothing recognised in the file is missing from this case
              {report.priorItemCount === 0
                ? ' — but no income head, interest or deduction was recognised in the file, so this is not evidence that nothing was missed.'
                : '. Items the file does not state in a form this check recognises are not covered.'}
            </p>
          ) : (
            <>
              <p className="small">
                {report.alerts.length} item{report.alerts.length === 1 ? '' : 's'} in last
                year&apos;s return to confirm closed or collect a document for
                {report.priorAssessmentYear
                  ? ` (assessment year ${report.priorAssessmentYear})`
                  : ''}
                :
              </p>
              <ul aria-label="Items to confirm">
                {report.alerts.map((alert) => (
                  <li key={`${alert.kind}-${alert.code}`}>
                    <strong>{alert.label}</strong>
                    {alert.priorAmount ? ` — last year ${alert.priorAmount}` : ''}. Confirm closed
                    or missing document.
                  </li>
                ))}
              </ul>
              <details>
                <summary>Draft request for the client (copy only, never sent)</summary>
                <pre aria-label="Draft request">{buildClientRequest(report, 'there').message}</pre>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard?.writeText(buildClientRequest(report, 'there').message)
                  }
                >
                  Copy request
                </button>
                <p className="muted small">Edit the greeting before you send it yourself.</p>
              </details>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

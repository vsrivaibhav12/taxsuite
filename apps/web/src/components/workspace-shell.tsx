import type { components } from '@taxsuite/api-client';
import { utcTimestamp } from '../lib/workbench';

type CalculationRun = components['schemas']['CalculationRun'];

export interface WorkspaceSectionLink {
  id: string;
  label: string;
}

/** Jump links over the workspace panels. Presentation only; no state or data access. */
export function WorkspaceToc({ sections }: { sections: WorkspaceSectionLink[] }) {
  return (
    <nav className="workspace-toc" aria-label="Return sections">
      <p className="eyebrow">Return sections</p>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.label}</a>
          </li>
        ))}
      </ul>
      <p className="small muted">
        Jump links only. Each section saves to its own record and version.
      </p>
    </nav>
  );
}

/**
 * Persistent tax summary. It renders only what the latest stored run contains and
 * never recomputes in the browser. Interest that was not computed is shown as not
 * asserted, never as zero, and liability figures are omitted when the run does not
 * carry them.
 */
export function TaxSummaryRail({ caseId, run }: { caseId: string; run: CalculationRun | null }) {
  const output = run?.output ?? null;

  return (
    <aside className="tax-summary" aria-label="Tax summary">
      <h2>Tax summary</h2>
      {!run ? (
        <>
          <p className="muted">No computation preview yet.</p>
          <p className="small muted">
            Figures appear after a preview run. They come from the stored run output and are never
            calculated in the browser.
          </p>
        </>
      ) : (
        <>
          <p className={`state ${run.resultStatus === 'NOT_A_TAX_RESULT' ? 'state-blocker' : ''}`}>
            {run.resultStatus === 'NOT_A_TAX_RESULT' ? 'NOT A TAX RESULT' : 'Statutory result'}
          </p>
          <p className="small muted">
            Run #{run.runSequence} · {run.computationMode} · <code>{run.ruleReleaseCode}</code>
          </p>
          {!output ? (
            <p className="problem" role="alert">
              The latest run produced no output
              {run.error ? `: ${run.error.message}` : '.'}
            </p>
          ) : (
            <>
              <dl className="detail">
                <dt>Regime applied</dt>
                <dd>{output.selectedRegimeCode}</dd>
                <dt>Gross total income</dt>
                <dd className="numeric">{output.grossTotalIncome}</dd>
                <dt>Deductions</dt>
                <dd className="numeric">{output.deductionsAllowed}</dd>
                <dt>Total income</dt>
                <dd className="numeric">{output.totalIncome}</dd>
                <dt>Interest</dt>
                <dd>
                  {output.interest.status === 'COMPUTED'
                    ? (output.interest.total ?? '0.00')
                    : output.interest.status.replaceAll('_', ' ').toLowerCase()}
                </dd>
                {output.grossTaxLiability !== undefined ? (
                  <>
                    <dt>Tax before credits</dt>
                    <dd className="numeric">{output.grossTaxLiability}</dd>
                  </>
                ) : null}
                {output.taxCreditsAllowed !== undefined ? (
                  <>
                    <dt>Credits allowed</dt>
                    <dd className="numeric">{output.taxCreditsAllowed}</dd>
                  </>
                ) : null}
                {output.netPayableOrRefund !== undefined ? (
                  <>
                    <dt>Payable or refund</dt>
                    <dd className="numeric">{output.netPayableOrRefund}</dd>
                  </>
                ) : null}
              </dl>
              {output.interest.status !== 'COMPUTED' ? (
                <p className="notice">
                  Payable or refund is not asserted: interest is unverified
                  {output.interest.status === 'MISSING_RULE'
                    ? ' (no released interest rule)'
                    : output.interest.status === 'MISSING_FACTS'
                      ? ' (interest facts missing)'
                      : ''}
                  .
                </p>
              ) : null}
              {run.warnings.length > 0 ? (
                <p className="small muted">
                  {run.warnings.length} warning{run.warnings.length === 1 ? '' : 's'} on this run.{' '}
                  <a href={`/cases/${caseId}/calculations/${run.id}`}>Open the run</a>
                </p>
              ) : (
                <p className="small muted">
                  <a href={`/cases/${caseId}/calculations/${run.id}`}>Open the run</a>
                </p>
              )}
            </>
          )}
          <p className="small muted">Computed {utcTimestamp(run.computedAt)}.</p>
        </>
      )}
    </aside>
  );
}

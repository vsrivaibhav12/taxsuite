'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { runsByRegime, latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';
import { CanvasClientBrief } from './canvas-client-brief';
import { CanvasWhatIf } from './canvas-whatif';
import { buildChallanKit } from '../../../../lib/challan-kit';
import { diffAgainstLastReview } from '../../../../lib/review-diff';
import { formatInr } from '../../../../lib/format-inr';
import { readinessTarget, type ReadinessTarget } from '../../../../lib/canvas';
import { READINESS_STATE_LABELS, type CaseReadiness } from '../../../../lib/readiness';

type CalculationRun = components['schemas']['CalculationRun'];
type TaxCase = components['schemas']['TaxCase'];
type ReturnReviewPackage = components['schemas']['ReturnReviewPackage'];

function regimeName(code: string): string {
  const upper = code.toUpperCase();
  if (upper.startsWith('OLD')) return 'Old regime';
  if (upper.startsWith('NEW')) return 'New regime (115BAC)';
  return code;
}

/** One waterfall row; a value the run does not carry shows a dash, never zero. */
function Row({ label, value, strong }: { label: string; value?: string; strong?: boolean }) {
  return (
    <div className={`canvas-wf-row${strong ? ' canvas-wf-strong' : ''}`}>
      <span>{label}</span>
      <span className="canvas-num">{formatInr(value)}</span>
    </div>
  );
}

/**
 * Right rail. Everything shown is read from stored runs and the server's
 * readiness; nothing is computed in the browser (R6). A recompute is a new
 * immutable snapshot plus run, so it is user-triggered from Explain.
 */
export function CanvasRail({
  taxCase,
  runs,
  readiness,
  stale,
  packages,
  data,
  onExplain,
  onNavigate,
}: {
  taxCase: TaxCase;
  runs: CalculationRun[];
  readiness: CaseReadiness | null;
  stale: boolean;
  packages: ReturnReviewPackage[];
  /** The loaded case, for the what-if sandbox. */
  data: CanvasData;
  onExplain: () => void;
  /** Take the preparer to the sheet section or drawer behind a readiness item. */
  onNavigate: (target: ReadinessTarget) => void;
}) {
  const [railTab, setRailTab] = useState<'tax' | 'review'>('tax');
  const run = latestRunWithOutput(runs);
  const output = run?.output ?? null;
  const regimes = runsByRegime(runs);
  const sinceReview = diffAgainstLastReview(runs, run);
  const comparison = run?.output?.regimeComparison ?? null;
  const reviewPackage = packages.find((item) => item.current) ?? packages[0] ?? null;
  // Staleness comes from the server (readiness compares the latest snapshot with the current inputs).
  const serverStale = readiness?.snapshot?.state === 'STALE';
  const isStale = stale || serverStale;
  const challan = buildChallanKit(run, {
    periodCode: taxCase.periodCode,
    paymentType: 'SELF_ASSESSMENT',
    stale: isStale,
  });
  const preview = run?.resultStatus === 'NOT_A_TAX_RESULT';
  const interestOk = output?.interest.status === 'COMPUTED';
  const heads = output ? Object.entries(output.incomeByHead) : [];
  const issues =
    readiness?.items.filter((item) =>
      ['BLOCKING', 'REVIEW_REQUIRED', 'WARNING'].includes(item.classification),
    ) ?? [];

  return (
    <aside className="canvas-rail" aria-label="Live consequence and governance">
      <div className="canvas-rail-tabs" role="tablist" aria-label="Right rail">
        <button
          type="button"
          role="tab"
          aria-selected={railTab === 'tax'}
          className="canvas-drawer-btn"
          onClick={() => setRailTab('tax')}
        >
          Tax
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={railTab === 'review'}
          className="canvas-drawer-btn"
          onClick={() => setRailTab('review')}
        >
          Review{issues.length > 0 ? ` (${issues.length})` : ''}
        </button>
      </div>
      {railTab === 'tax' ? (
        <>
          <CanvasWhatIf data={data} />
          {challan.ok ? (
            <section className="canvas-rail-card" aria-label="Challan payment kit">
              <h2>Payment kit (Challan ITNS 280)</h2>
              <dl className="canvas-kv">
                {challan.fields.map((field) => (
                  <div key={field.key}>
                    <dt>{field.label}</dt>
                    <dd>
                      <span className="num">{field.value}</span>{' '}
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => void navigator.clipboard?.writeText(field.value)}
                        aria-label={`Copy ${field.label}`}
                      >
                        Copy
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
              {challan.notes.map((note) => (
                <p key={note} className="canvas-faint canvas-small">
                  {note}
                </p>
              ))}
            </section>
          ) : null}
          <section className="canvas-rail-card" id="regime-comparison" tabIndex={-1}>
            <h2>Regime comparison</h2>
            {comparison ? (
              <>
                <div className="canvas-regimes">
                  {comparison.map((entry) => (
                    <div
                      key={entry.regimeCode}
                      className="canvas-regime"
                      data-active={entry.applied ? 'true' : 'false'}
                    >
                      <span className="canvas-faint canvas-small">
                        {regimeName(entry.regimeCode)}
                        {entry.applied ? ' · applied' : ''}
                      </span>
                      <strong className="canvas-num">
                        {formatInr(entry.taxBeforeInterest, true)}
                      </strong>
                      <span className="canvas-faint canvas-small canvas-num">
                        on {formatInr(entry.totalIncome, true)}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="canvas-faint canvas-small">
                  Tax before interest, from the same run. Interest is computed only for the applied
                  regime. The applied regime comes from the recorded election or the released
                  default, never from the lower tax.
                </p>
              </>
            ) : regimes.size === 0 ? (
              <p className="canvas-faint">No stored run yet.</p>
            ) : (
              <>
                <div className="canvas-regimes">
                  {[...regimes.entries()].map(([code, candidate]) => (
                    <div
                      key={code}
                      className="canvas-regime"
                      data-active={candidate.id === run?.id ? 'true' : 'false'}
                    >
                      <span className="canvas-faint canvas-small">{regimeName(code)}</span>
                      <strong className="canvas-num">
                        {formatInr(candidate.output?.grossTaxLiability, true)}
                      </strong>
                    </div>
                  ))}
                </div>
                <p className="canvas-faint canvas-small">
                  This run predates the structured comparison, so only regimes with their own stored
                  run are shown. Recompute from Explain to see both.
                </p>
              </>
            )}
          </section>

          <section className="canvas-rail-card">
            <header className="canvas-rail-head">
              <h2>Tax waterfall{output ? ` (${regimeName(output.selectedRegimeCode)})` : ''}</h2>
              <button type="button" className="canvas-link" onClick={onExplain}>
                Explain →
              </button>
            </header>
            {!output ? (
              <p className="canvas-faint">
                No stored computation. Figures appear after a preview run from Explain.
              </p>
            ) : (
              <>
                {preview ? (
                  <p className="canvas-warn canvas-small">Engineering preview, not a tax result</p>
                ) : null}
                {isStale ? (
                  <p className="canvas-hint" role="status">
                    Inputs changed after this run. Figures are stale until you recompute from
                    Explain.
                  </p>
                ) : null}
                {heads.map(([head, amount]) => (
                  <Row key={head} label={head.replaceAll('_', ' ').toLowerCase()} value={amount} />
                ))}
                <Row label="Gross total income" value={output.grossTotalIncome} />
                <Row label="Less deductions" value={output.deductionsAllowed} />
                <Row label="Total income" value={output.totalIncome} strong />
                <Row label="Tax at normal rates" value={output.normalRateTax} />
                <Row label="Tax at special rates" value={output.specialRateTax} />
                <Row label="Rebate" value={output.rebate} />
                <Row label="Surcharge" value={output.surcharge} />
                <Row label="Health & education cess" value={output.cess} />
                <Row label="Total tax liability" value={output.grossTaxLiability} strong />
                <Row label="Less credits (TDS etc.)" value={output.taxCreditsAllowed} />
                <div className="canvas-result" data-ok={interestOk ? 'true' : 'false'}>
                  <span>Payable or refund</span>
                  <strong className="canvas-num">
                    {formatInr(output.netPayableOrRefund, true)}
                  </strong>
                </div>
                {!interestOk ? (
                  <p className="canvas-faint canvas-small">
                    Not asserted: interest is{' '}
                    {output.interest.status.replaceAll('_', ' ').toLowerCase()}.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </>
      ) : (
        <>
          <CanvasClientBrief data={data} />
          {sinceReview ? (
            <section className="canvas-rail-card" aria-label="Changes since last review">
              <h2>Changes since last review</h2>
              {sinceReview.unchanged ? (
                <p className="canvas-faint canvas-small">
                  Nothing changed since the run you last approved (run{' '}
                  {sinceReview.baselineRunSequence}
                  ).
                </p>
              ) : (
                <>
                  <p className="canvas-faint canvas-small">
                    Against run {sinceReview.baselineRunSequence}, the last one approved. That
                    approval no longer covers the current run.
                  </p>
                  <ul className="canvas-list">
                    {[...sinceReview.amounts, ...sinceReview.heads].map((change) => (
                      <li key={change.key}>
                        {change.label}: {change.before ?? 'none'} → {change.after ?? 'none'}
                      </li>
                    ))}
                    {sinceReview.issues.map((issue) => (
                      <li key={`${issue.change}-${issue.code}`}>
                        {issue.change === 'ADDED' ? 'New' : 'Cleared'}: {issue.code}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          ) : null}
          <section className="canvas-rail-card">
            <h2>Readiness</h2>
            <p className="canvas-small">
              {readiness ? READINESS_STATE_LABELS[readiness.overall] : 'Unavailable'}
            </p>
            <ul className="canvas-check">
              {issues.slice(0, 6).map((item) => {
                const target = readinessTarget(item.section);
                return (
                  <li key={item.id} data-tone={item.classification === 'BLOCKING' ? 'bad' : 'amb'}>
                    {target ? (
                      <button
                        type="button"
                        className="canvas-link canvas-check-link"
                        title={item.detail}
                        onClick={() => onNavigate(target)}
                      >
                        {item.title}
                      </button>
                    ) : (
                      <span title={item.detail}>{item.title}</span>
                    )}
                  </li>
                );
              })}
              {readiness && issues.length === 0 ? <li data-tone="ok">Nothing pending</li> : null}
            </ul>
            {issues.length > 6 ? (
              <p className="canvas-faint canvas-small">
                and {issues.length - 6} more.{' '}
                <button
                  type="button"
                  className="canvas-link"
                  onClick={() => onNavigate({ kind: 'drawer', drawer: 'review' })}
                >
                  Open Review
                </button>
              </p>
            ) : null}
          </section>

          <details className="canvas-rail-card">
            <summary>Audit &amp; provenance</summary>
            <ul className="canvas-gov">
              <li>
                {taxCase.framework === 'ACT_2025'
                  ? 'Track B · Income-tax Act, 2025'
                  : 'Track A · Income-tax Act, 1961'}
              </li>
              <li>
                Rule pack:{' '}
                {run
                  ? `${run.ruleReleaseCode}${preview ? ' · PREVIEW, not yet signed off' : ''}`
                  : 'no run'}
              </li>
              <li>
                Input snapshot hash:{' '}
                <span className="canvas-mono" title={output?.snapshotSha256}>
                  {output ? `${output.snapshotSha256.slice(0, 12)}…` : '—'}
                </span>
              </li>
              <li>
                Approval payload hash:{' '}
                <span className="canvas-mono" title={reviewPackage?.payloadSha256}>
                  {reviewPackage
                    ? `${reviewPackage.payloadSha256.slice(0, 12)}…`
                    : 'no package frozen'}
                </span>
              </li>
              <li>Filing: manual JSON export only; ERI disabled</li>
            </ul>
          </details>
        </>
      )}
    </aside>
  );
}

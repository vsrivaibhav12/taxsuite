'use client';

import type { CanvasData } from '../../../../lib/canvas-data';
import { latestRunWithOutput } from '../../../../lib/canvas-data';
import { buildDeltaBar } from '../../../../lib/delta-bar';
import { formatInr } from '../../../../lib/format-inr';

const STATUS_TEXT = {
  FINAL: 'Final run',
  PREVIEW: 'Preview, not a tax result',
  NOT_A_TAX_RESULT: 'Engineering run, not a tax result',
  STALE: 'Stale: inputs changed after this run',
} as const;

/**
 * Sticky strip above the sheet: what the current edit does to the tax, without opening another
 * page. Figures come from the stored run, so after an edit they are marked stale until the run
 * is recomputed; a payable is never shown while interest is unresolved. The other regime is a
 * difference, not a saving.
 */
export function CanvasDeltaBar({ data, stale }: { data: CanvasData; stale: boolean }) {
  const run = latestRunWithOutput(data.runs);
  const counts = data.readiness?.counts;
  const isStale = stale || data.readiness?.snapshot?.state === 'STALE';
  const bar = buildDeltaBar(run, {
    stale: isStale,
    blockers: counts?.BLOCKING ?? 0,
    warnings: counts?.WARNING ?? 0,
  });

  return (
    <section className="canvas-delta" aria-label="Tax consequence of the current edit">
      {bar.empty ? (
        <span className="canvas-faint">No computation yet.</span>
      ) : (
        <>
          <span className="canvas-delta-item">
            <small>Gross total income</small>
            <b className="num">{formatInr(bar.grossTotalIncome, true)}</b>
          </span>
          <span className="canvas-delta-item">
            <small>Total income ({bar.appliedRegime})</small>
            <b className="num">{formatInr(bar.totalIncome, true)}</b>
          </span>
          {bar.differences.map((entry) => (
            <span className="canvas-delta-item" key={entry.regimeCode}>
              <small>Difference vs {entry.regimeCode}</small>
              <b className="num">{formatInr(entry.difference, true)}</b>
            </span>
          ))}
          <span className="canvas-delta-item">
            <small>Payable / refund</small>
            {bar.netPayableOrRefund === null ? (
              <b title={bar.payableNote ?? undefined}>Not final</b>
            ) : (
              <b className="num">{formatInr(bar.netPayableOrRefund, true)}</b>
            )}
          </span>
        </>
      )}
      <span className="canvas-delta-item">
        <small>Blockers / warnings</small>
        <b className="num">
          {bar.blockers} / {bar.warnings}
        </b>
      </span>
      {!bar.empty ? (
        <span
          className={
            bar.status === 'FINAL' ? 'canvas-delta-tag' : 'canvas-delta-tag canvas-delta-warn'
          }
          role="status"
        >
          {STATUS_TEXT[bar.status]}
          {bar.runSequence !== null ? ` · run ${bar.runSequence}` : ''}
        </span>
      ) : null}
    </section>
  );
}

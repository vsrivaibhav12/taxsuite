'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasData } from '../../../../lib/canvas-data';
import { latestRunWithOutput } from '../../../../lib/canvas-data';
import { buildDeltaBar } from '../../../../lib/delta-bar';
import { formatInr } from '../../../../lib/format-inr';
import { liveEstimate, signedDifference } from '../../../../lib/live-compute';

const STATUS_TEXT = {
  FINAL: 'Final run',
  PREVIEW: 'Preview, not a tax result',
  NOT_A_TAX_RESULT: 'Engineering run, not a tax result',
  STALE: 'Stale: inputs changed after this run',
} as const;

/**
 * Sticky strip above the sheet: what the current edit does to the tax. The figures are a live
 * estimate from the same engine the server runs, executed here on the loaded case, so they follow
 * every saved edit with no snapshot or round trip, and show how much the last edit moved the tax.
 * They are an estimate, never a filed figure. When the browser cannot model the case, the strip
 * falls back to the stored server run and says why. `altRegime` (Alt+R) views the other regime's
 * figures without changing the recorded election.
 */
export function CanvasDeltaBar({
  data,
  stale,
  altRegime = false,
}: {
  data: CanvasData;
  stale: boolean;
  altRegime?: boolean;
}) {
  const run = latestRunWithOutput(data.runs);
  const counts = data.readiness?.counts;
  const live = useMemo(() => liveEstimate(data), [data]);
  const comparison = live.ok ? (live.output.regimeComparison ?? []) : [];
  const applied = comparison.find((entry) => entry.applied);
  const viewed = altRegime ? comparison.find((entry) => !entry.applied) : applied;
  const shownRegime = viewed?.regimeCode ?? null;
  const shownTax = viewed?.taxBeforeInterest ?? null;
  // What the latest edit did to the tax: the change from the figure shown just before it.
  const lastShown = useRef<{ regime: string; tax: string } | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => {
    if (shownRegime === null || shownTax === null) return;
    const before = lastShown.current;
    if (before && before.regime === shownRegime && before.tax !== shownTax) {
      setMoved(signedDifference(shownTax, before.tax));
    } else if (!before || before.regime !== shownRegime) {
      setMoved(null);
    }
    lastShown.current = { regime: shownRegime, tax: shownTax };
  }, [shownRegime, shownTax]);

  if (live.ok) {
    const other = comparison.find((entry) => entry !== viewed);
    if (viewed) {
      const payable = viewed === applied ? live.output.netPayableOrRefund : undefined;
      return (
        <section className="canvas-delta" aria-label="Tax consequence of the current edit">
          <span className="canvas-delta-item">
            <small>Gross total income</small>
            <b className="num">{formatInr(live.output.grossTotalIncome, true)}</b>
          </span>
          <span className="canvas-delta-item">
            <small>Total income ({viewed.regimeCode})</small>
            <b className="num">{formatInr(viewed.totalIncome, true)}</b>
          </span>
          <span className="canvas-delta-item">
            <small>Tax before interest</small>
            <b className="num" data-testid="live-tax">
              {formatInr(viewed.taxBeforeInterest, true)}
            </b>
            {moved && moved !== '0.00' ? (
              <small className="num" data-testid="live-delta">
                {moved.startsWith('-') ? '' : '+'}
                {formatInr(moved, true)} since the last edit
              </small>
            ) : null}
          </span>
          {other ? (
            <span className="canvas-delta-item">
              <small>Difference vs {other.regimeCode}</small>
              <b className="num">
                {formatInr(
                  signedDifference(other.taxBeforeInterest, viewed.taxBeforeInterest),
                  true,
                )}
              </b>
            </span>
          ) : null}
          <span className="canvas-delta-item">
            <small>Payable / refund</small>
            {payable === undefined ? (
              <b title="Interest or an input is unresolved, so a payable is not shown.">
                Not final
              </b>
            ) : (
              <b className="num">{formatInr(payable, true)}</b>
            )}
          </span>
          <span className="canvas-delta-item">
            <small>Blockers / warnings</small>
            <b className="num">
              {counts?.BLOCKING ?? 0} / {counts?.WARNING ?? 0}
            </b>
          </span>
          <span className="canvas-delta-tag canvas-delta-warn" role="status">
            Live estimate, not a tax result
            {altRegime ? ` · viewing ${viewed.regimeCode}, not the elected regime` : ''}
          </span>
        </section>
      );
    }
  }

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
          title={live.ok ? undefined : live.reason}
        >
          {STATUS_TEXT[bar.status]}
          {bar.runSequence !== null ? ` · run ${bar.runSequence}` : ''}
          {live.ok ? '' : ` · no live estimate: ${live.reason}`}
        </span>
      ) : null}
    </section>
  );
}

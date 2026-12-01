'use client';

import { useMemo, useState } from 'react';
import type { CanvasData } from '../../../../lib/canvas-data';
import { formatInr } from '../../../../lib/format-inr';
import { buildLiveInput } from '../../../../lib/live-compute';
import {
  EMPTY_LEVERS,
  WHAT_IF_DEDUCTIONS,
  compareWhatIf,
  hasLevers,
  type WhatIfLevers,
} from '../../../../lib/what-if';

/**
 * Try a change on a copy of the case during a client call: more salary, extra interest or another
 * Chapter VI-A claim, with the tax in both regimes before and after. Nothing is saved and the case
 * is not touched; closing the panel or the page discards it.
 */
export function CanvasWhatIf({ data }: { data: CanvasData }) {
  const [levers, setLevers] = useState<WhatIfLevers>(EMPTY_LEVERS);
  const [code, setCode] = useState(WHAT_IF_DEDUCTIONS[0]?.code ?? 'SEC_80C');
  const [amount, setAmount] = useState('');

  const result = useMemo(() => {
    const input = buildLiveInput(data);
    if (typeof input === 'string') return { ok: false as const, reason: input };
    return compareWhatIf(input, levers);
  }, [data, levers]);

  function addDeduction() {
    if (amount.trim() === '') return;
    setLevers((current) => ({
      ...current,
      deductions: [...current.deductions, { code, amount: amount.trim() }],
    }));
    setAmount('');
  }

  return (
    <details className="canvas-rail-card canvas-whatif">
      <summary>What if…</summary>
      <p className="canvas-faint canvas-small">
        Try a change on a copy. Nothing here is saved or sent anywhere.
      </p>
      <label className="canvas-field">
        Extra salary (₹, negative to reduce)
        <input
          inputMode="decimal"
          value={levers.extraSalary}
          onChange={(event) =>
            setLevers((current) => ({ ...current, extraSalary: event.target.value }))
          }
        />
      </label>
      <label className="canvas-field">
        Extra interest income (₹)
        <input
          inputMode="decimal"
          value={levers.extraInterest}
          onChange={(event) =>
            setLevers((current) => ({ ...current, extraInterest: event.target.value }))
          }
        />
      </label>
      <div className="canvas-field">
        <label>
          Extra deduction
          <select value={code} onChange={(event) => setCode(event.target.value)}>
            {WHAT_IF_DEDUCTIONS.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <input
          aria-label="Extra deduction amount"
          inputMode="decimal"
          placeholder="Amount (₹)"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />{' '}
        <button type="button" className="canvas-drawer-btn" onClick={addDeduction}>
          Add
        </button>
      </div>
      {levers.deductions.length > 0 ? (
        <ul className="canvas-list">
          {levers.deductions.map((entry, index) => (
            <li key={`${entry.code}-${index}`}>
              {WHAT_IF_DEDUCTIONS.find((item) => item.code === entry.code)?.label ?? entry.code}:{' '}
              {entry.amount}
            </li>
          ))}
        </ul>
      ) : null}
      {hasLevers(levers) ? (
        <button type="button" className="canvas-drawer-btn" onClick={() => setLevers(EMPTY_LEVERS)}>
          Clear changes
        </button>
      ) : null}
      {result.ok ? (
        <table className="canvas-table" aria-label="What-if result">
          <thead>
            <tr>
              <th>Regime</th>
              <th>Tax now</th>
              <th>Tax with changes</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.regimeCode}>
                <td>{row.regimeCode}</td>
                <td className="canvas-num">{formatInr(row.taxBefore, true)}</td>
                <td className="canvas-num">{formatInr(row.taxAfter, true)}</td>
                <td className="canvas-num">
                  {row.change === '0.00'
                    ? '—'
                    : `${row.change.startsWith('-') ? '' : '+'}${formatInr(row.change, true)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="canvas-small" role="status">
          No estimate: {result.reason}
        </p>
      )}
      <p className="canvas-faint canvas-small">
        Tax before interest, from the same live estimate as the bar above. A deduction counts only
        in the old regime where the law allows it; the engine applies the limits.
      </p>
    </details>
  );
}

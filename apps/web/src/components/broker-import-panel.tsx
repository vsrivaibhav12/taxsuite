'use client';

import { useMemo, useState, type ChangeEvent } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import {
  brokerTradePayload,
  parseBrokerStatement,
  parsePaise,
  type BrokerParseResult,
  type ParsedTrade,
} from '../lib/broker-import';
import { problemText } from '../lib/workbench';

type CapitalTransaction = components['schemas']['CapitalTransaction'];

const API = '/api/v1';
const MAX_PER_IMPORT = 500;
const PARALLEL = 4;

function key(parts: Array<string | null | undefined>): string {
  return parts.map((part) => (part ?? '').trim().toUpperCase()).join('|');
}

/** The API returns amounts with four decimals; compare them as exact paise, not as text. */
function paiseKey(value: string | null | undefined): string {
  const paise = value ? parsePaise(value) : null;
  return paise === null ? '' : String(paise);
}

/** Same security, dates, quantity and amounts: the trade is already on the schedule. */
export function existingKeys(items: readonly CapitalTransaction[]): Set<string> {
  return new Set(
    items.map((item) =>
      key([
        item.assetIdentifier,
        item.acquisitionDate,
        item.transferDate,
        String(Number(item.quantity ?? '0')),
        paiseKey(item.grossConsideration),
        paiseKey(item.acquisitionCost),
      ]),
    ),
  );
}

export function tradeKey(trade: ParsedTrade): string {
  return key([
    trade.isin ?? trade.symbol,
    trade.buyDate,
    trade.sellDate,
    String(Number(trade.quantity)),
    paiseKey(trade.sellValue),
    paiseKey(trade.buyValue),
  ]);
}

/**
 * Reads a broker's trade-wise realised-profit CSV in the browser and records each trade on the
 * capital gains schedule. The file is parsed here; only the resulting transactions are sent, each
 * through the schedule's own versioned endpoint, so every one is audited like a typed entry.
 * Nothing is classified or taxed here: the engine decides short or long term and the rate. Rows it
 * cannot read, sales in another year, derivatives and trades already on the schedule are listed and
 * left out, never dropped quietly.
 */
export function BrokerImportPanel({
  caseId,
  items,
  yearStart,
  onChanged,
}: {
  caseId: string;
  items: readonly CapitalTransaction[];
  /** Calendar year the financial year starts in, for example 2025 for FY 2025-26. */
  yearStart: number;
  onChanged: () => void;
}) {
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<BrokerParseResult | null>(null);
  const [fmv, setFmv] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorded = useMemo(() => existingKeys(items), [items]);
  const fresh = useMemo(
    () => (result?.trades ?? []).filter((trade) => !recorded.has(tradeKey(trade))),
    [result, recorded],
  );
  const duplicates = (result?.trades.length ?? 0) - fresh.length;
  const needFmv = fresh.filter((trade) => trade.needsFmv);
  const fmvProblem = (line: number): string | null => {
    const value = (fmv[line] ?? '').trim();
    if (value === '') return null;
    return parsePaise(value) === null ? 'Enter an amount' : null;
  };

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setMessage(null);
    setError(null);
    setFmv({});
    setFileName(file.name);
    if (file.size > 10 * 1024 * 1024) {
      setResult(null);
      setError('The file is larger than 10 MB.');
      return;
    }
    setResult(parseBrokerStatement(await file.text(), yearStart));
  }

  async function importTrades() {
    const batch = fresh.slice(0, MAX_PER_IMPORT);
    setBusy(true);
    setError(null);
    setMessage(null);
    let done = 0;
    const failures: string[] = [];
    try {
      for (let start = 0; start < batch.length; start += PARALLEL) {
        const slice = batch.slice(start, start + PARALLEL);
        await Promise.all(
          slice.map(async (trade) => {
            const override = (fmv[trade.line] ?? '').trim();
            const paise = override === '' ? null : parsePaise(override);
            const response = await apiFetch(`${API}/tax-cases/${caseId}/capital-transactions`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(
                brokerTradePayload(trade, {
                  sourceDocumentId: null,
                  fileName,
                  ...(paise !== null && paise > 0n
                    ? {
                        fmvOverride: `${paise / 100n}.${(paise % 100n).toString().padStart(2, '0')}`,
                      }
                    : {}),
                }),
              ),
            });
            if (response.ok) done += 1;
            else
              failures.push(`Line ${trade.line} (${trade.symbol}): ${await problemText(response)}`);
          }),
        );
        setProgress(`Recorded ${done} of ${batch.length}…`);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
      setProgress(null);
    }
    const left = fresh.length - batch.length;
    setMessage(
      `Recorded ${done} trade(s) from ${fileName}.${left > 0 ? ` ${left} more remain; import again for the rest.` : ''}`,
    );
    if (failures.length > 0)
      setError(`${failures.length} trade(s) were not recorded. ${failures.slice(0, 3).join(' ')}`);
    setResult(null);
    onChanged();
  }

  return (
    <section className="broker-import" aria-label="Import a broker statement">
      <h4>Import a broker statement</h4>
      <p className="small muted">
        Choose the trade-wise realised profit and loss report as a CSV (for example the equity tax
        P&amp;L). It is read in this browser and each trade is recorded on the schedule below. Sales
        outside this year, F&amp;O rows and trades already recorded are left out and listed.
        Exchange-traded equity trades are recorded as having paid STT; check that this holds for the
        file you import.
      </p>
      <label className="field" htmlFor="broker-file">
        Broker statement (.csv)
        <input
          id="broker-file"
          type="file"
          accept=".csv,text/csv"
          onChange={onFile}
          disabled={busy}
        />
      </label>
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="state state-accepted" role="status">
          {message}
        </p>
      ) : null}
      {progress ? <p role="status">{progress}</p> : null}
      {result?.problem ? (
        <p className="problem" role="alert">
          {result.problem}
        </p>
      ) : null}
      {result && !result.problem ? (
        <div>
          <p role="status">
            {result.profile === 'ZERODHA_TAX_PNL' ? 'Recognised as a Zerodha-style tax P&L. ' : ''}
            {fresh.length} trade(s) ready to record
            {duplicates > 0 ? `, ${duplicates} already on the schedule` : ''}
            {result.skipped.length > 0 ? `, ${result.skipped.length} row(s) left out` : ''}
            {result.derivativeRows > 0
              ? `, ${result.derivativeRows} F&O row(s) not imported (business income, not capital gains)`
              : ''}
            .
          </p>
          {result.skipped.length > 0 ? (
            <ul className="small">
              {result.skipped.slice(0, 10).map((row) => (
                <li key={row.line}>
                  Line {row.line}: {row.reason}
                </li>
              ))}
              {result.skipped.length > 10 ? <li>…and {result.skipped.length - 10} more.</li> : null}
            </ul>
          ) : null}
          {needFmv.length > 0 ? (
            <div>
              <p className="notice" role="note">
                {needFmv.length} trade(s) were bought before 1 February 2018 and the report has no
                31 January 2018 value. The s.112A cost needs it; without it the computation stops at
                that trade. Enter the total value for the lot, or leave it and add it later.
              </p>
              <table className="trace-table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Security</th>
                    <th>Bought</th>
                    <th>Value on 31 Jan 2018 (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {needFmv.slice(0, 50).map((trade) => (
                    <tr key={trade.line}>
                      <td>{trade.line}</td>
                      <td>{trade.symbol}</td>
                      <td>{trade.buyDate}</td>
                      <td>
                        <input
                          aria-label={`31 January 2018 value for ${trade.symbol}, line ${trade.line}`}
                          inputMode="decimal"
                          value={fmv[trade.line] ?? ''}
                          onChange={(event) =>
                            setFmv((current) => ({ ...current, [trade.line]: event.target.value }))
                          }
                        />
                        {fmvProblem(trade.line) ? (
                          <span className="small"> {fmvProblem(trade.line)}</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <button
            type="button"
            className="primary"
            disabled={busy || fresh.length === 0 || needFmv.some((trade) => fmvProblem(trade.line))}
            onClick={() => void importTrades()}
          >
            {busy ? 'Recording…' : `Record ${Math.min(fresh.length, MAX_PER_IMPORT)} trade(s)`}
          </button>
          {fresh.length > MAX_PER_IMPORT ? (
            <p className="small muted">
              At most {MAX_PER_IMPORT} trades are recorded at a time; import again for the rest.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

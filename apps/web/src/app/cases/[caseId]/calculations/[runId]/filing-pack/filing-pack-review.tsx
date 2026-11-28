'use client';

import type { components } from '@taxsuite/api-client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../../../lib/api';

type FilingPack = components['schemas']['FilingPack'];
type Projection = components['schemas']['AdvanceTaxProjection'];
type CarryForward = components['schemas']['CapitalLossCarryForward'];

async function readProblem(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string; code?: string };
    return body.detail ?? body.code ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}

async function load<T>(url: string): Promise<{ data?: T; error?: string }> {
  try {
    const response = await apiFetch(url);
    if (!response.ok) return { error: await readProblem(response) };
    return { data: (await response.json()) as T };
  } catch (failure) {
    return { error: failure instanceof Error ? failure.message : String(failure) };
  }
}

export function FilingPackReview({ caseId, runId }: { caseId: string; runId: string }) {
  const [pack, setPack] = useState<FilingPack | null>(null);
  const [projection, setProjection] = useState<Projection | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [projectionError, setProjectionError] = useState<string | null>(null);
  const [carryForward, setCarryForward] = useState<CarryForward | null>(null);
  const [nextCaseId, setNextCaseId] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const base = `/api/v1/tax-cases/${caseId}/calculations/${runId}`;
    void load<FilingPack>(`${base}/filing-pack`).then((result) => {
      if (cancelled) return;
      if (result.data) setPack(result.data);
      else setPackError(result.error ?? 'Unknown error');
    });
    void load<Projection>(`${base}/advance-tax-projection`).then((result) => {
      if (cancelled) return;
      if (result.data) setProjection(result.data);
      else setProjectionError(result.error ?? 'Unknown error');
    });
    void load<CarryForward>(`${base}/capital-loss-carry-forward`).then(async (result) => {
      if (cancelled || !result.data) return;
      setCarryForward(result.data);
      if (result.data.items.length === 0) return;
      // The client's case for the following year, when one exists.
      const own = await load<{ clientId: string }>(`/api/v1/tax-cases/${caseId}`);
      if (!own.data) return;
      const found = await load<{ items: Array<{ id: string }> }>(
        `/api/v1/tax-cases?clientId=${own.data.clientId}&periodCode=${encodeURIComponent(result.data.nextPeriodCode)}`,
      );
      if (!cancelled) setNextCaseId(found.data?.items[0]?.id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [caseId, runId]);

  async function recordCarryForward() {
    if (!nextCaseId) return;
    setRecording(true);
    setRecordError(null);
    try {
      const response = await apiFetch(
        `/api/v1/tax-cases/${caseId}/calculations/${runId}/capital-loss-carry-forward`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ targetCaseId: nextCaseId }),
        },
      );
      if (!response.ok) {
        setRecordError(await readProblem(response));
      } else {
        const body = (await response.json()) as { created: boolean; items: unknown[] };
        setRecorded(
          body.created
            ? `Recorded ${body.items.length} loss balance(s) as unverified.`
            : `Already recorded: ${body.items.length} loss balance(s).`,
        );
      }
    } catch (failure) {
      setRecordError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setRecording(false);
    }
  }

  return (
    <main id="main-content" className="review-shell">
      <h1>Filing pack and regime comparison</h1>
      <p>
        <a href={`/cases/${caseId}/calculations/${runId}`}>Back to the computation run</a>
      </p>
      <p className="notice" role="note">
        Read-only review material. It is not a filing approval and the figures come from an
        owner-unverified rule release.
      </p>

      {packError ? (
        <p className="problem" role="alert">
          The filing pack could not be built: {packError}
        </p>
      ) : !pack ? (
        <p>Building the filing pack…</p>
      ) : (
        <>
          <section aria-labelledby="pack-status">
            <h2 id="pack-status">
              Status: {pack.readiness === 'BLOCKED' ? 'Blocked' : 'Ready for review'}
            </h2>
            <p>
              {pack.formCode}, AY {pack.assessmentYear}. Payload hash{' '}
              <code>{pack.payloadSha256}</code>
            </p>
            {pack.blockers.length > 0 ? (
              <ul>
                {pack.blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            ) : null}
          </section>

          <section aria-labelledby="regime-comparison">
            <h2 id="regime-comparison">Regime comparison</h2>
            <table className="trace-table" aria-label="Regime comparison">
              <thead>
                <tr>
                  <th scope="col">Regime</th>
                  <th scope="col">Applied</th>
                  <th scope="col">Total income</th>
                  <th scope="col">Tax before interest</th>
                </tr>
              </thead>
              <tbody>
                {pack.regimeComparison.rows.map((row) => (
                  <tr key={row.regimeCode}>
                    <th scope="row">{row.regimeCode}</th>
                    <td>{row.applied ? 'Yes' : 'No'}</td>
                    <td>{row.totalIncome}</td>
                    <td>{row.taxBeforeInterest}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              {pack.regimeComparison.appliedRegimeCode === pack.regimeComparison.lowestRegimeCode
                ? `${pack.regimeComparison.appliedRegimeCode} is applied and also costs the least.`
                : `${pack.regimeComparison.appliedRegimeCode} is applied; ${pack.regimeComparison.lowestRegimeCode} would cost ${pack.regimeComparison.appliedMinusLowest} less.`}
            </p>
            <p className="notice">{pack.regimeComparison.note}</p>
          </section>

          {pack.presumptive.length > 0 ? (
            <section aria-labelledby="presumptive-income">
              <h2 id="presumptive-income">Presumptive income</h2>
              <table className="trace-table" aria-label="Presumptive income">
                <thead>
                  <tr>
                    <th scope="col">Scheme</th>
                    <th scope="col">Business</th>
                    <th scope="col">Receipts</th>
                    <th scope="col">Deemed minimum</th>
                    <th scope="col">Declared</th>
                    <th scope="col">Above minimum</th>
                  </tr>
                </thead>
                <tbody>
                  {pack.presumptive.map((row, index) => (
                    <tr key={`${row.scheme}-${index}`}>
                      <th scope="row">{row.scheme}</th>
                      <td>{row.natureOfBusiness}</td>
                      <td>{row.totalReceipts}</td>
                      <td>{row.presumptiveIncome}</td>
                      <td>{row.declaredIncome}</td>
                      <td>{row.aboveMinimum}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          <section aria-labelledby="pack-text">
            <h2 id="pack-text">Full pack</h2>
            <pre className="pack-text">{pack.markdown}</pre>
          </section>
        </>
      )}

      {carryForward ? (
        <section aria-labelledby="loss-carry-forward">
          <h2 id="loss-carry-forward">Capital losses to carry forward</h2>
          {carryForward.items.length === 0 ? (
            <p>No capital loss is left to carry forward from this run.</p>
          ) : (
            <>
              <table className="trace-table" aria-label="Capital losses to carry forward">
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Arose in</th>
                    <th scope="col">Amount</th>
                    <th scope="col">From</th>
                  </tr>
                </thead>
                <tbody>
                  {carryForward.items.map((item) => (
                    <tr key={`${item.lossTypeCode}-${item.originPeriodCode}-${item.source}`}>
                      <th scope="row">
                        {item.lossTypeCode === 'SHORT_TERM' ? 'Short-term' : 'Long-term'}
                      </th>
                      <td>{item.originPeriodCode}</td>
                      <td>{item.amount}</td>
                      <td>{item.source === 'CURRENT_YEAR' ? 'This year' : 'Brought forward'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="notice">{carryForward.note}</p>
              {carryForward.computationMode !== 'FINAL' ? (
                <p>Only a final run can be carried forward.</p>
              ) : !nextCaseId ? (
                <p>
                  There is no {carryForward.nextPeriodCode} case for this client yet; create it to
                  record these losses.
                </p>
              ) : recorded ? (
                <p role="status">{recorded}</p>
              ) : (
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => void recordCarryForward()}
                >
                  Record in the {carryForward.nextPeriodCode} case
                </button>
              )}
              {recordError ? (
                <p className="problem" role="alert">
                  {recordError}
                </p>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <section aria-labelledby="advance-tax">
        <h2 id="advance-tax">Advance tax</h2>
        {projectionError ? (
          <p className="problem" role="alert">
            The advance-tax projection could not be built: {projectionError}
          </p>
        ) : !projection ? (
          <p>Building the projection…</p>
        ) : projection.status === 'NOT_REQUIRED' ? (
          <p>{projection.reason}</p>
        ) : (
          <>
            <p>
              Tax after TDS and TCS: {projection.netTaxPayable}. Paid so far: {projection.totalPaid}
              . Estimated s.234C interest on the current position:{' '}
              {projection.estimatedInterest234C}.
            </p>
            <table className="trace-table" aria-label="Advance tax instalments">
              <thead>
                <tr>
                  <th scope="col">Due</th>
                  <th scope="col">Cumulative %</th>
                  <th scope="col">Required</th>
                  <th scope="col">Paid by then</th>
                  <th scope="col">Shortfall</th>
                  <th scope="col">Estimated interest</th>
                </tr>
              </thead>
              <tbody>
                {projection.instalments.map((row) => (
                  <tr key={row.dueDate}>
                    <th scope="row">{row.dueDate}</th>
                    <td>{row.cumulativePercent}</td>
                    <td>{row.cumulativeRequired}</td>
                    <td>{row.cumulativePaid}</td>
                    <td>{row.shortfall}</td>
                    <td>
                      {row.withinTolerance ? 'None (within tolerance)' : row.estimatedInterest}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {projection ? (
          <ul>
            {projection.caveats.map((caveat) => (
              <li key={caveat}>{caveat}</li>
            ))}
          </ul>
        ) : null}
      </section>
    </main>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { buildCreditSchedulePayload, creditScheduleSchema } from '../lib/credit-schedule-schemas';
import { problemText } from '../lib/workbench';

type View = components['schemas']['TdsCrossYearView'];
type Entry = components['schemas']['TdsCrossYearEntry'];

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
const TAN = /^[A-Z]{4}[0-9]{5}[A-Z]$/;

/**
 * Rule 37BA cross-year TDS list: tax deducted in this case's year but claimable in another year,
 * and open entries from other years that are claimable here. Listing creates nothing; posting an
 * incoming entry as a TDS credit is an explicit action. The rule text is not in the knowledge base
 * (ASSUMPTION_OWNER_UNVERIFIED), so this is a reminder list, not a statement of entitlement.
 */
export function TdsCrossYearList({ caseId, locked }: { caseId: string; locked: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    claimablePeriodCode: '',
    deductorTan: '',
    deductorName: '',
    sectionCode: '194A',
    amountDeducted: '',
    reason: '',
  });
  const url = `/api/v1/tax-cases/${caseId}/tds-cross-year`;

  const load = useCallback(async () => {
    const response = await apiFetch(url);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    setView((await response.json()) as View);
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(): Promise<void> {
    setError(null);
    const tan = form.deductorTan.trim().toUpperCase();
    const amount = form.amountDeducted.trim();
    if (!TAN.test(tan)) return setError('Enter the deductor TAN, for example ABCD12345E.');
    if (!MONEY.test(amount) || /^0+(\.0+)?$/.test(amount)) {
      return setError('Enter the tax deducted as a positive amount with up to two decimals.');
    }
    if (form.reason.trim().length < 5) return setError('Give a reason of at least 5 characters.');
    const response = await apiFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...form, deductorTan: tan, amountDeducted: amount }),
    });
    if (!response.ok) return setError(await problemText(response));
    setForm({ ...form, deductorTan: '', deductorName: '', amountDeducted: '', reason: '' });
    await load();
  }

  async function patch(entry: Entry, body: Record<string, unknown>): Promise<string | null> {
    const response = await apiFetch(`${url}/${entry.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'if-match': `"${entry.version}"` },
      body: JSON.stringify(body),
    });
    return response.ok ? null : await problemText(response);
  }

  async function postAsCredit(entry: Entry): Promise<void> {
    setError(null);
    const label = `${entry.deductorName} (${entry.deductorTan}) ${entry.sectionCode}, deducted ${entry.deductedPeriodCode}`;
    const checked = creditScheduleSchema.safeParse({
      creditType: 'TDS',
      amountClaimed: entry.amountDeducted,
      deductorOrBank: label.slice(0, 200),
      challanOrReference: '',
      paymentDate: '',
      sourceDocumentId: '',
      sourceReference: `Rule 37BA ledger ${entry.id}`,
    });
    if (!checked.success) return setError(checked.error.issues[0]?.message ?? 'Not accepted.');
    const created = await apiFetch(`/api/v1/tax-cases/${caseId}/tax-credits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildCreditSchedulePayload(checked.data)),
    });
    if (!created.ok) return setError(await problemText(created));
    const credit = (await created.json()) as { id?: string };
    const failure = await patch(entry, {
      status: 'CLAIMED',
      claimedTaxCreditId: credit.id ?? null,
    });
    if (failure) setError(`The credit was posted but the ledger entry was not marked: ${failure}`);
    await load();
  }

  async function withdraw(entry: Entry): Promise<void> {
    setError(null);
    const failure = await patch(entry, { status: 'WITHDRAWN' });
    if (failure) setError(failure);
    await load();
  }

  const row = (entry: Entry, incoming: boolean) => (
    <tr key={entry.id} data-testid="tds-cross-year-row">
      <td>
        {entry.deductorName} <span className="small muted">({entry.deductorTan})</span>
      </td>
      <td>{entry.sectionCode}</td>
      <td>{entry.deductedPeriodCode}</td>
      <td>{entry.claimablePeriodCode}</td>
      <td className="numeric">{entry.amountDeducted}</td>
      <td>{entry.status}</td>
      <td>
        {entry.status === 'OPEN' && !locked ? (
          incoming ? (
            <button type="button" className="link" onClick={() => void postAsCredit(entry)}>
              Post as TDS credit
            </button>
          ) : (
            <button type="button" className="link" onClick={() => void withdraw(entry)}>
              Withdraw
            </button>
          )
        ) : (
          '—'
        )}
      </td>
    </tr>
  );

  const head = (
    <thead>
      <tr>
        <th scope="col">Deductor</th>
        <th scope="col">Section</th>
        <th scope="col">Deducted in</th>
        <th scope="col">Claimable in</th>
        <th scope="col">Tax deducted</th>
        <th scope="col">Status</th>
        <th scope="col">Action</th>
      </tr>
    </thead>
  );

  const fields = [
    ['claimablePeriodCode', 'Claimable period code (e.g. FY2026-27)'],
    ['deductorTan', 'Deductor TAN'],
    ['deductorName', 'Deductor name'],
    ['sectionCode', 'Section'],
    ['amountDeducted', 'Tax deducted'],
    ['reason', 'Reason'],
  ] as const;

  return (
    <section aria-label="Rule 37BA cross-year TDS" data-testid="tds-cross-year">
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      <h4>Claimable in this year (from other years)</h4>
      {view && view.incoming.length > 0 ? (
        <table className="trace-table" aria-label="Incoming cross-year TDS">
          {head}
          <tbody>{view.incoming.map((entry) => row(entry, true))}</tbody>
        </table>
      ) : (
        <p className="small muted">Nothing from other years is waiting to be claimed here.</p>
      )}
      <h4>Deducted this year, claimable in another year</h4>
      {view && view.deferred.length > 0 ? (
        <table className="trace-table" aria-label="Deferred cross-year TDS">
          {head}
          <tbody>{view.deferred.map((entry) => row(entry, false))}</tbody>
        </table>
      ) : (
        <p className="small muted">No entry recorded from this case.</p>
      )}
      {!locked ? (
        <form
          className="wizard-form"
          aria-label="Record cross-year TDS"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          {fields.map(([key, label]) => (
            <label key={key} className="field">
              {label}
              <input
                value={form[key]}
                onChange={(event) => setForm({ ...form, [key]: event.target.value })}
              />
            </label>
          ))}
          <button type="submit" className="primary">
            Record entry
          </button>
        </form>
      ) : null}
      <p className="small muted">
        Basis: Income-tax Rules, 1962, rule 37BA. The rule text is not in the knowledge base, so
        this list is a reminder only and does not decide entitlement (owner to verify).
      </p>
    </section>
  );
}

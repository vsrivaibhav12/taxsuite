'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { loadSession } from '../../../../lib/session-cache';
import { formatInr } from '../../../../lib/format-inr';
import {
  OPS_TABS,
  billingStatusLabel,
  billingStatusTone,
  sumAmounts,
  type OpsTabId,
} from '../../../../lib/ops-format';
import { problemText, utcTimestamp } from '../../../../lib/workbench';
import { latestRunWithOutput, type CanvasData } from '../../../../lib/canvas-data';

type BillingEngagement = components['schemas']['BillingEngagement'];
type BillingStatus = components['schemas']['BillingEngagementStatus'];
type FilingRegisterRow = components['schemas']['FilingRegisterRow'];
type UdinEntry = components['schemas']['UdinEntry'];
type ControlPlaneReadiness = components['schemas']['ControlPlaneReadiness'];
type GoldenCaseIntake = components['schemas']['GoldenCaseIntake'];

const API = '/api/v1';
const BILLING_STATUSES: BillingStatus[] = [
  'QUOTED',
  'BILLED',
  'PARTIALLY_COLLECTED',
  'COLLECTED',
  'WRITTEN_OFF',
];
const AUDIT_FORMS: UdinEntry['auditForm'][] = ['FORM_3CA', 'FORM_3CB', 'FORM_3CD'];
const WRITE_ROLES = ['ADMIN', 'PARTNER'];

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

async function loadPage<T>(url: string): Promise<Page<T>> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as Page<T>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Practice Ops drawer: firm-wide billing, the read-only ITR filing register,
 * the recorded UDIN list and a read-only mirror of the Stage 0B control plane.
 * Writes need ADMIN/PARTNER (the server enforces it; the form is only hidden
 * as a courtesy). Status fields record human actions; nothing is sent, filed
 * or collected through this drawer. PANs stay masked.
 */
export function CanvasOpsDrawer({ data }: { data: CanvasData }) {
  const [tab, setTab] = useState<OpsTabId>('billing');
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void loadSession().then((value) => {
      if (!cancelled && value) setRoles(value.roles);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const canWrite = roles.some((role) => WRITE_ROLES.includes(role));
  const active = OPS_TABS.find((item) => item.id === tab);

  return (
    <div className="canvas-ops">
      <div className="canvas-ops-tabs" role="tablist" aria-label="Practice ops sections">
        {OPS_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-disabled={item.disabledReason !== null}
            title={item.disabledReason ?? item.label}
            className="canvas-drawer-btn"
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.disabledReason ? ' 🔒' : ''}
          </button>
        ))}
      </div>

      {active?.disabledReason ? (
        <p className="canvas-gated" role="note">
          <strong>{active.label} is not available.</strong> {active.disabledReason}
        </p>
      ) : null}

      {tab === 'billing' ? <BillingTab data={data} canWrite={canWrite} /> : null}
      {tab === 'registers' ? <RegistersTab data={data} canWrite={canWrite} /> : null}
      {tab === 'governance' ? <GovernanceTab data={data} /> : null}
      {tab === 'advtax' ? <AdvanceTaxTab data={data} /> : null}
    </div>
  );
}

function AdvanceTaxTab({ data }: { data: CanvasData }) {
  const run = latestRunWithOutput(data.runs);
  const caseId = data.taxCase.id;
  const [projection, setProjection] = useState<
    components['schemas']['AdvanceTaxProjection'] | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!run) return;
    let cancelled = false;
    setError(null);
    void apiFetch(`${API}/tax-cases/${caseId}/calculations/${run.id}/advance-tax-projection`)
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          setError(await problemText(response));
          return;
        }
        setProjection((await response.json()) as components['schemas']['AdvanceTaxProjection']);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : String(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, run?.id]);

  if (!run) {
    return (
      <p className="canvas-faint">Run a calculation first; the schedule is built from its tax.</p>
    );
  }
  if (error)
    return (
      <p className="canvas-hint" role="alert">
        {error}
      </p>
    );
  if (!projection) return <p className="canvas-faint">Loading the advance-tax schedule…</p>;
  return (
    <div className="canvas-ops-section">
      <p className="canvas-small">
        Advance tax for run #{run.runSequence}: tax after TDS and TCS{' '}
        {formatInr(projection.netTaxPayable, true)}.
        {projection.status === 'NOT_REQUIRED'
          ? ` ${projection.reason ?? 'Advance tax is not payable.'}`
          : ''}
      </p>
      {projection.instalments.length > 0 ? (
        <table className="sheet-table">
          <thead>
            <tr>
              <th>Due by</th>
              <th className="r">Cumulative %</th>
              <th className="r">Required (₹)</th>
              <th className="r">Paid (₹)</th>
              <th className="r">Shortfall (₹)</th>
              <th className="r">Interest (₹)</th>
            </tr>
          </thead>
          <tbody>
            {projection.instalments.map((row) => (
              <tr key={row.dueDate}>
                <td>{row.dueDate}</td>
                <td className="r">{row.cumulativePercent}</td>
                <td className="r">{formatInr(row.cumulativeRequired, true)}</td>
                <td className="r">{formatInr(row.cumulativePaid, true)}</td>
                <td className="r">{formatInr(row.shortfall, true)}</td>
                <td className="r">
                  {row.withinTolerance
                    ? 'within tolerance'
                    : formatInr(row.estimatedInterest, true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className="canvas-small">
        Estimated interest under s.234C: {formatInr(projection.estimatedInterest234C, true)}.
      </p>
      {projection.caveats.map((caveat) => (
        <p key={caveat} className="canvas-faint canvas-small">
          {caveat}
        </p>
      ))}
    </div>
  );
}

function BillingTab({ data, canWrite }: { data: CanvasData; canWrite: boolean }) {
  const [items, setItems] = useState<BillingEngagement[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async (cursor: string | null, append: boolean) => {
    try {
      const page = await loadPage<BillingEngagement>(
        `${API}/practice-ops/billing-engagements?limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      setItems((current) => (append ? [...current, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, []);

  useEffect(() => {
    void load(null, false);
  }, [load]);

  const outstandingTotal = sumAmounts(items.map((item) => item.outstandingAmount));

  return (
    <div className="canvas-ops-section">
      <p className="canvas-faint canvas-small">
        Engagement fees as recorded by the firm. Outstanding ({formatInr(outstandingTotal)}) is
        derived on the server as billed − collected; no payment is collected here.
      </p>
      {error ? (
        <p className="canvas-hint" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="canvas-banner" role="status">
          {notice}
        </p>
      ) : null}

      {items.length > 0 ? (
        <table className="canvas-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>Scope</th>
              <th>Invoice</th>
              <th className="canvas-num">Billed</th>
              <th className="canvas-num">Collected</th>
              <th className="canvas-num">Outstanding</th>
              <th>Status</th>
              {canWrite ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <BillingRow
                key={item.id}
                item={item}
                canWrite={canWrite}
                editing={editing === item.id}
                onEdit={() => setEditing((current) => (current === item.id ? null : item.id))}
                onSaved={(updated) => {
                  setItems((current) =>
                    current.map((entry) => (entry.id === updated.id ? updated : entry)),
                  );
                  setEditing(null);
                  setNotice(
                    `Engagement for ${updated.clientName} saved at version ${updated.version}.`,
                  );
                }}
                onError={setError}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="canvas-faint">No billing engagements recorded yet.</p>
      )}

      {nextCursor ? (
        <p>
          <button
            type="button"
            className="canvas-drawer-btn"
            onClick={() => void load(nextCursor, true)}
          >
            Load more
          </button>
        </p>
      ) : null}

      {canWrite ? (
        adding ? (
          <BillingCreateForm
            data={data}
            onCancel={() => setAdding(false)}
            onCreated={(created) => {
              setItems((current) => [created, ...current]);
              setAdding(false);
              setNotice(`Engagement for ${created.clientName} recorded.`);
            }}
            onError={setError}
          />
        ) : (
          <p>
            <button type="button" className="canvas-drawer-btn" onClick={() => setAdding(true)}>
              + Record engagement
            </button>
          </p>
        )
      ) : (
        <p className="canvas-faint canvas-small">
          Recording or editing billing needs the ADMIN or PARTNER role.
        </p>
      )}
    </div>
  );
}

function BillingRow({
  item,
  canWrite,
  editing,
  onEdit,
  onSaved,
  onError,
}: {
  item: BillingEngagement;
  canWrite: boolean;
  editing: boolean;
  onEdit: () => void;
  onSaved: (updated: BillingEngagement) => void;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<BillingStatus>(item.status);
  const [billed, setBilled] = useState(item.billedAmount);
  const [collected, setCollected] = useState(item.collectedAmount);
  const [invoice, setInvoice] = useState(item.invoiceReference ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const response = await apiFetch(`${API}/practice-ops/billing-engagements/${item.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/merge-patch+json',
          'if-match': `"${item.version}"`,
        },
        body: JSON.stringify({
          status,
          billedAmount: billed,
          collectedAmount: collected,
          invoiceReference: invoice.trim() === '' ? null : invoice.trim(),
        }),
      });
      if (!response.ok) {
        onError(
          response.status === 412
            ? 'This engagement changed elsewhere. Reload the drawer and try again.'
            : await problemText(response),
        );
        return;
      }
      onSaved((await response.json()) as BillingEngagement);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <tr>
        <td>
          {item.clientName}{' '}
          <span className="canvas-mono canvas-faint">{item.panMasked ?? '—'}</span>
        </td>
        <td>{item.engagementScope}</td>
        <td className="canvas-mono">{item.invoiceReference ?? '—'}</td>
        <td className="canvas-num">{formatInr(item.billedAmount, true)}</td>
        <td className="canvas-num">{formatInr(item.collectedAmount, true)}</td>
        <td className="canvas-num">{formatInr(item.outstandingAmount, true)}</td>
        <td>
          <span className="canvas-pill" data-tone={billingStatusTone(item.status)}>
            {billingStatusLabel(item.status)}
          </span>
        </td>
        {canWrite ? (
          <td>
            <button type="button" className="canvas-drawer-btn" onClick={onEdit}>
              {editing ? 'Close' : 'Edit'}
            </button>
          </td>
        ) : null}
      </tr>
      {editing ? (
        <tr>
          <td colSpan={canWrite ? 8 : 7}>
            <div className="canvas-ops-edit">
              <label className="canvas-field">
                Status
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as BillingStatus)}
                >
                  {BILLING_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {billingStatusLabel(value)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="canvas-field">
                Billed
                <input
                  value={billed}
                  onChange={(event) => setBilled(event.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="canvas-field">
                Collected
                <input
                  value={collected}
                  onChange={(event) => setCollected(event.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="canvas-field">
                Invoice reference
                <input value={invoice} onChange={(event) => setInvoice(event.target.value)} />
              </label>
              <button
                type="button"
                className="canvas-drawer-btn canvas-primary"
                disabled={busy}
                onClick={() => void save()}
              >
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function BillingCreateForm({
  data,
  onCancel,
  onCreated,
  onError,
}: {
  data: CanvasData;
  onCancel: () => void;
  onCreated: (created: BillingEngagement) => void;
  onError: (message: string) => void;
}) {
  const [clientId, setClientId] = useState(data.clients[0]?.id ?? '');
  const [scope, setScope] = useState('');
  const [invoice, setInvoice] = useState('');
  const [quoted, setQuoted] = useState('0');
  const [billed, setBilled] = useState('0');
  const [status, setStatus] = useState<BillingStatus>('QUOTED');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const response = await apiFetch(`${API}/practice-ops/billing-engagements`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clientId,
          engagementScope: scope,
          invoiceReference: invoice.trim() === '' ? null : invoice.trim(),
          quotedAmount: quoted,
          billedAmount: billed,
          status,
        }),
      });
      if (!response.ok) {
        onError(await problemText(response));
        return;
      }
      onCreated((await response.json()) as BillingEngagement);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="canvas-ops-edit" disabled={busy}>
      <legend>Record engagement</legend>
      <label className="canvas-field">
        Client
        <select
          aria-label="Client"
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
        >
          {data.clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.displayName} {client.panMasked ?? ''}
            </option>
          ))}
        </select>
      </label>
      <label className="canvas-field">
        Engagement scope
        <input
          value={scope}
          onChange={(event) => setScope(event.target.value)}
          placeholder="e.g. ITR filing + 3CD"
        />
      </label>
      <label className="canvas-field">
        Invoice reference
        <input value={invoice} onChange={(event) => setInvoice(event.target.value)} />
      </label>
      <label className="canvas-field">
        Quoted
        <input
          value={quoted}
          onChange={(event) => setQuoted(event.target.value)}
          inputMode="decimal"
        />
      </label>
      <label className="canvas-field">
        Billed
        <input
          value={billed}
          onChange={(event) => setBilled(event.target.value)}
          inputMode="decimal"
        />
      </label>
      <label className="canvas-field">
        Status
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as BillingStatus)}
        >
          {BILLING_STATUSES.map((value) => (
            <option key={value} value={value}>
              {billingStatusLabel(value)}
            </option>
          ))}
        </select>
      </label>
      <div className="canvas-ops-actions">
        <button
          type="button"
          className="canvas-drawer-btn canvas-primary"
          disabled={busy || scope.trim() === '' || clientId === ''}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : 'Record'}
        </button>
        <button type="button" className="canvas-drawer-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}

function RegistersTab({ data, canWrite }: { data: CanvasData; canWrite: boolean }) {
  const [sub, setSub] = useState<'filing' | 'udin'>('filing');
  return (
    <div className="canvas-ops-section">
      <div className="canvas-ops-tabs" role="tablist" aria-label="Registers">
        <button
          type="button"
          role="tab"
          aria-selected={sub === 'filing'}
          className="canvas-drawer-btn"
          onClick={() => setSub('filing')}
        >
          ITR filing register
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sub === 'udin'}
          className="canvas-drawer-btn"
          onClick={() => setSub('udin')}
        >
          UDIN &amp; tax audit
        </button>
      </div>
      {sub === 'filing' ? (
        <FilingRegisterTable />
      ) : (
        <UdinRegister data={data} canWrite={canWrite} />
      )}
    </div>
  );
}

function FilingRegisterTable() {
  const [items, setItems] = useState<FilingRegisterRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cursor: string | null, append: boolean) => {
    try {
      const page = await loadPage<FilingRegisterRow>(
        `${API}/practice-ops/filing-register?limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      setItems((current) => (append ? [...current, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, []);

  useEffect(() => {
    void load(null, false);
  }, [load]);

  return (
    <div className="canvas-ops-section">
      <p className="canvas-faint canvas-small">
        Read-only mirror of manually recorded filing records. Acknowledgements are recorded on the
        return package, never here.
      </p>
      {error ? (
        <p className="canvas-hint" role="alert">
          {error}
        </p>
      ) : null}
      {items.length > 0 ? (
        <table className="canvas-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>Form</th>
              <th>Ack no.</th>
              <th>Filing date</th>
              <th>e-Verify date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.filingRecordId}>
                <td>
                  {row.clientName}{' '}
                  <span className="canvas-mono canvas-faint">{row.panMasked ?? '—'}</span>
                </td>
                <td>
                  {row.formCode} · v{row.packageVersion}
                </td>
                <td className="canvas-mono">{row.acknowledgementNumber ?? '—'}</td>
                <td>{row.submittedAt ? utcTimestamp(row.submittedAt) : '—'}</td>
                <td>{row.verifiedAt ? utcTimestamp(row.verifiedAt) : '—'}</td>
                <td>{row.filingStatus.replaceAll('_', ' ').toLowerCase()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="canvas-faint">No filing records recorded yet.</p>
      )}
      {nextCursor ? (
        <p>
          <button
            type="button"
            className="canvas-drawer-btn"
            onClick={() => void load(nextCursor, true)}
          >
            Load more
          </button>
        </p>
      ) : null}
    </div>
  );
}

function UdinRegister({ data, canWrite }: { data: CanvasData; canWrite: boolean }) {
  const [items, setItems] = useState<UdinEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (cursor: string | null, append: boolean) => {
    try {
      const page = await loadPage<UdinEntry>(
        `${API}/practice-ops/udin-entries?limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      setItems((current) => (append ? [...current, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, []);

  useEffect(() => {
    void load(null, false);
  }, [load]);

  return (
    <div className="canvas-ops-section">
      <p className="canvas-faint canvas-small">
        Recorded UDINs exactly as signed. No ICAI audit-limit meter is shown: that limit needs a
        cited professional-standards source.
      </p>
      {error ? (
        <p className="canvas-hint" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="canvas-banner" role="status">
          {notice}
        </p>
      ) : null}
      {items.length > 0 ? (
        <table className="canvas-table">
          <thead>
            <tr>
              <th>Client</th>
              <th>UDIN</th>
              <th>Form</th>
              <th>Signed on</th>
              <th>Partner</th>
            </tr>
          </thead>
          <tbody>
            {items.map((entry) => (
              <tr key={entry.id}>
                <td>
                  {entry.clientName}{' '}
                  <span className="canvas-mono canvas-faint">{entry.panMasked ?? '—'}</span>
                </td>
                <td className="canvas-mono">{entry.udin}</td>
                <td>{entry.auditForm.replace('FORM_', 'Form ')}</td>
                <td>{entry.signedOn}</td>
                <td>{entry.partnerName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="canvas-faint">No UDIN entries recorded yet.</p>
      )}
      {nextCursor ? (
        <p>
          <button
            type="button"
            className="canvas-drawer-btn"
            onClick={() => void load(nextCursor, true)}
          >
            Load more
          </button>
        </p>
      ) : null}
      {canWrite ? (
        adding ? (
          <UdinCreateForm
            data={data}
            onCancel={() => setAdding(false)}
            onCreated={(created) => {
              setItems((current) => [created, ...current]);
              setAdding(false);
              setNotice(`UDIN for ${created.clientName} recorded.`);
            }}
            onError={setError}
          />
        ) : (
          <p>
            <button type="button" className="canvas-drawer-btn" onClick={() => setAdding(true)}>
              + Record UDIN
            </button>
          </p>
        )
      ) : null}
    </div>
  );
}

function UdinCreateForm({
  data,
  onCancel,
  onCreated,
  onError,
}: {
  data: CanvasData;
  onCancel: () => void;
  onCreated: (created: UdinEntry) => void;
  onError: (message: string) => void;
}) {
  const [clientId, setClientId] = useState(data.clients[0]?.id ?? '');
  const [udin, setUdin] = useState('');
  const [auditForm, setAuditForm] = useState<UdinEntry['auditForm']>('FORM_3CB');
  const [signedOn, setSignedOn] = useState('');
  const [partnerUserId, setPartnerUserId] = useState('');
  const [partners, setPartners] = useState<Array<{ userId: string; displayName: string }>>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadPage<{ userId: string; displayName: string; role: string }>(`${API}/firm-members`)
      .then((page) => {
        if (cancelled) return;
        setPartners(
          page.items
            .filter((member) => member.role === 'PARTNER')
            .map((member) => ({ userId: member.userId, displayName: member.displayName })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setBusy(true);
    try {
      const response = await apiFetch(`${API}/practice-ops/udin-entries`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId, udin, auditForm, signedOn, partnerUserId }),
      });
      if (!response.ok) {
        onError(await problemText(response));
        return;
      }
      onCreated((await response.json()) as UdinEntry);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="canvas-ops-edit" disabled={busy}>
      <legend>Record UDIN</legend>
      <label className="canvas-field">
        Client
        <select
          aria-label="Client"
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
        >
          {data.clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.displayName} {client.panMasked ?? ''}
            </option>
          ))}
        </select>
      </label>
      <label className="canvas-field">
        UDIN
        <input value={udin} onChange={(event) => setUdin(event.target.value)} />
      </label>
      <label className="canvas-field">
        Audit form
        <select
          aria-label="Audit form"
          value={auditForm}
          onChange={(event) => setAuditForm(event.target.value as UdinEntry['auditForm'])}
        >
          {AUDIT_FORMS.map((value) => (
            <option key={value} value={value}>
              {value.replace('FORM_', 'Form ')}
            </option>
          ))}
        </select>
      </label>
      <label className="canvas-field">
        Signed on
        <input type="date" value={signedOn} onChange={(event) => setSignedOn(event.target.value)} />
      </label>
      <label className="canvas-field">
        Signing partner
        <select
          aria-label="Signing partner"
          value={partnerUserId}
          onChange={(event) => setPartnerUserId(event.target.value)}
        >
          <option value="">Select…</option>
          {partners.map((partner) => (
            <option key={partner.userId} value={partner.userId}>
              {partner.displayName}
            </option>
          ))}
        </select>
      </label>
      <div className="canvas-ops-actions">
        <button
          type="button"
          className="canvas-drawer-btn canvas-primary"
          disabled={busy || udin.trim() === '' || signedOn === '' || partnerUserId === ''}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : 'Record'}
        </button>
        <button type="button" className="canvas-drawer-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}

function GovernanceTab({ data }: { data: CanvasData }) {
  const [readiness, setReadiness] = useState<ControlPlaneReadiness | null>(null);
  const [goldenCases, setGoldenCases] = useState<GoldenCaseIntake[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [readinessResponse, goldenResponse] = await Promise.all([
          apiFetch(`${API}/control-plane/readiness`),
          apiFetch(`${API}/control-plane/golden-cases`),
        ]);
        if (!readinessResponse.ok) throw new Error(await problemText(readinessResponse));
        if (!goldenResponse.ok) throw new Error(await problemText(goldenResponse));
        if (cancelled) return;
        setReadiness((await readinessResponse.json()) as ControlPlaneReadiness);
        setGoldenCases(((await goldenResponse.json()) as { items: GoldenCaseIntake[] }).items);
      } catch (failure) {
        if (!cancelled) setError(messageOf(failure));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const track = (framework: 'ACT_1961' | 'ACT_2025') =>
    goldenCases.filter((item) => item.framework === framework);
  const approved = (items: GoldenCaseIntake[]) =>
    items.filter((item) => item.status === 'CA_APPROVED').length;

  const latestRun = data.runs.find((run) => run.output) ?? data.runs[0] ?? null;

  return (
    <div className="canvas-ops-section">
      <p className="canvas-faint canvas-small">
        Read-only mirror of the Stage 0B control plane. Engineering rule packs stay PREVIEW until
        the golden-case and sign-off checks pass.
      </p>
      {error ? (
        <p className="canvas-hint" role="alert">
          {error}
        </p>
      ) : null}
      {!readiness && !error ? <p className="canvas-faint">Loading governance status…</p> : null}

      {readiness ? (
        <>
          <dl className="canvas-kv">
            <dt>Stage 0B</dt>
            <dd>{readiness.stage0bStatus}</dd>
            <dt>Source artefacts</dt>
            <dd>
              {readiness.sources.total} · {readiness.sources.researchOnly} research-only
            </dd>
            <dt>CA decisions open</dt>
            <dd>{readiness.decisions.open + readiness.decisions.disputed}</dd>
            <dt>Golden cases CA-approved</dt>
            <dd>
              {readiness.goldenCases.caApproved} of {readiness.goldenCases.total}
            </dd>
            <dt>Recovery controls passed</dt>
            <dd>
              {readiness.recovery.passed} of {readiness.recovery.total}
            </dd>
          </dl>

          <h4>Tracks</h4>
          <ul className="canvas-list">
            <li>
              <span>Track A · AY 2026-27 · Income-tax Act, 1961</span>
              <span>
                {approved(track('ACT_1961'))} of {track('ACT_1961').length} CA-approved
              </span>
            </li>
            <li>
              <span>Track B · TY 2026-27 · Income-tax Act, 2025</span>
              <span>
                {approved(track('ACT_2025'))} of {track('ACT_2025').length} CA-approved
              </span>
            </li>
          </ul>

          {readiness.blockers.length > 0 ? (
            <>
              <h4>Blockers</h4>
              <ul className="canvas-list">
                {readiness.blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}

      <h4>Rule pack on this case</h4>
      {latestRun ? (
        <p className="canvas-small">
          <span className="canvas-mono">{latestRun.ruleReleaseCode}</span>{' '}
          {latestRun.resultStatus === 'NOT_A_TAX_RESULT' ? (
            <span className="canvas-pill" data-tone="amb">
              PREVIEW — not a tax result
            </span>
          ) : (
            <span className="canvas-pill" data-tone="ok">
              statutory result
            </span>
          )}
        </p>
      ) : (
        <p className="canvas-faint canvas-small">No computation run recorded for this case.</p>
      )}
      <p className="canvas-faint canvas-small">
        Full control plane: <a href="/control">/control</a>
      </p>
    </div>
  );
}

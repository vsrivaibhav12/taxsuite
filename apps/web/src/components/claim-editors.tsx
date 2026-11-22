'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText } from '../lib/workbench';
import {
  CREDIT_TYPE_LABELS,
  CREDIT_TYPE_VALUES,
  EVIDENCE_STATUS_LABELS,
  EVIDENCE_STATUS_VALUES,
  buildCreditPatch,
  buildCreditPayload,
  buildDeductionPatch,
  buildDeductionPayload,
  creditFormSchema,
  deductionFormSchema,
  type CreditFormValues,
  type DeductionFormValues,
} from '../lib/claim-schemas';

type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxCredit = components['schemas']['TaxCredit'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This record changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; this record cannot change.');
  }
  return problemText(response);
}

interface VersionedRecord {
  id: string;
  version: number;
}

function useRecordActions<T extends VersionedRecord>(
  caseId: string,
  path: string,
  onChanged: () => void,
) {
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function remove(item: T): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/${path}/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Record removed.');
      onChanged();
    } catch (failure) {
      setRowError(textOf(failure));
    } finally {
      setDeletingId(null);
    }
  }

  return {
    notice,
    setNotice,
    rowError,
    setRowError,
    confirmDeleteId,
    setConfirmDeleteId,
    deletingId,
    remove,
  };
}

function RowActions({
  id,
  confirmDeleteId,
  deletingId,
  blocked,
  onEdit,
  onConfirm,
  onCancelConfirm,
  onRemove,
}: {
  id: string;
  confirmDeleteId: string | null;
  deletingId: string | null;
  blocked: boolean;
  onEdit: () => void;
  onConfirm: () => void;
  onCancelConfirm: () => void;
  onRemove: () => void;
}) {
  if (confirmDeleteId === id) {
    return (
      <>
        <button type="button" className="link" onClick={onRemove} disabled={deletingId === id}>
          {deletingId === id ? 'Removing…' : 'Confirm remove'}
        </button>{' '}
        <button type="button" className="link" onClick={onCancelConfirm}>
          Cancel
        </button>
      </>
    );
  }
  return (
    <>
      <button type="button" className="link" onClick={onEdit} disabled={blocked}>
        Edit
      </button>{' '}
      <button type="button" className="link" onClick={onConfirm} disabled={blocked}>
        Remove
      </button>
    </>
  );
}

function DeductionForm({
  caseId,
  item,
  onSaved,
  onCancel,
}: {
  caseId: string;
  item: DeductionClaim | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DeductionFormValues>({
    resolver: zodResolver(deductionFormSchema),
    defaultValues: {
      provisionCode: item?.provisionCode ?? '',
      claimedAmount: item?.claimedAmount ?? '',
      evidenceStatus: item?.evidenceStatus ?? 'NOT_REVIEWED',
      sourceReference: item?.sourceReference ?? 'Manual entry',
    },
  });

  async function persist(values: DeductionFormValues): Promise<void> {
    if (saving) return;
    setSaving(true);
    setServerError(null);
    try {
      const response = item
        ? await apiFetch(`${API}/tax-cases/${caseId}/deductions/${item.id}`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/merge-patch+json',
              'if-match': `"${item.version}"`,
            },
            body: JSON.stringify(buildDeductionPatch(values)),
          })
        : await apiFetch(`${API}/tax-cases/${caseId}/deductions`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(buildDeductionPayload(values)),
          });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved(item ? 'Deduction claim updated.' : 'Deduction claim added.');
    } catch (failure) {
      setServerError(textOf(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="wizard-form income-form"
      onSubmit={handleSubmit(persist)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
      aria-label={item ? 'Edit deduction claim' : 'Add deduction claim'}
    >
      <div className="income-form-grid">
        {item ? (
          <p className="field field-wide">
            Provision <code>{item.provisionCode}</code> is fixed once recorded; remove and re-add it
            to correct the provision.
          </p>
        ) : (
          <label className="field" htmlFor="deduction-provision">
            Provision code
            <input
              id="deduction-provision"
              autoFocus
              maxLength={64}
              placeholder="SEC_80C"
              aria-invalid={Boolean(errors.provisionCode)}
              {...register('provisionCode')}
            />
            {errors.provisionCode?.message ? (
              <span className="field-error" role="alert">
                {errors.provisionCode.message}
              </span>
            ) : null}
          </label>
        )}
        <label className="field" htmlFor="deduction-amount">
          Claimed amount
          <input
            id="deduction-amount"
            inputMode="decimal"
            placeholder="150000.00"
            aria-invalid={Boolean(errors.claimedAmount)}
            {...register('claimedAmount')}
          />
          {errors.claimedAmount?.message ? (
            <span className="field-error" role="alert">
              {errors.claimedAmount.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="deduction-evidence">
          Evidence status
          <select
            id="deduction-evidence"
            aria-invalid={Boolean(errors.evidenceStatus)}
            {...register('evidenceStatus')}
          >
            {EVIDENCE_STATUS_VALUES.map((value) => (
              <option key={value} value={value}>
                {EVIDENCE_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-wide" htmlFor="deduction-reference">
          Source reference
          <input
            id="deduction-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
          {errors.sourceReference?.message ? (
            <span className="field-error" role="alert">
              {errors.sourceReference.message}
            </span>
          ) : null}
        </label>
      </div>
      <p className="small muted">
        The claimed amount and evidence status are recorded as stated. Eligible and approved amounts
        are not set here, and no cap or eligibility is computed.
      </p>
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : item ? 'Save changes' : 'Add claim'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function DeductionClaimsEditor({
  caseId,
  items,
  locked,
  onChanged,
}: {
  caseId: string;
  items: DeductionClaim[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: DeductionClaim | null } | null>(null);
  const actions = useRecordActions<DeductionClaim>(
    caseId,
    `tax-cases/${caseId}/deductions`,
    onChanged,
  );

  return (
    <div className="income-editor">
      <div className="income-editor-head">
        <div>
          <h3>Deduction claims</h3>
          <p className="small muted">
            Each claim records the provision, the amount claimed and the evidence you hold.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add deduction claim
          </button>
        ) : null}
      </div>

      {locked ? (
        <p className="notice">This case is locked; deduction claims are read-only.</p>
      ) : null}

      {items.length === 0 ? (
        <p className="muted">No deduction claims recorded yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table">
            <thead>
              <tr>
                <th scope="col">Provision</th>
                <th scope="col">Claimed</th>
                <th scope="col">Evidence</th>
                <th scope="col">Eligible</th>
                <th scope="col">Approved</th>
                <th scope="col">Reference</th>
                {!locked ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((claim) => (
                <tr key={claim.id}>
                  <td>
                    <code>{claim.provisionCode}</code>
                  </td>
                  <td className="numeric">{claim.claimedAmount}</td>
                  <td>{EVIDENCE_STATUS_LABELS[claim.evidenceStatus] ?? claim.evidenceStatus}</td>
                  <td className="numeric">{claim.eligibleAmount ?? '—'}</td>
                  <td className="numeric">{claim.approvedAmount ?? '—'}</td>
                  <td>{claim.sourceReference ?? '—'}</td>
                  {!locked ? (
                    <td>
                      <RowActions
                        id={claim.id}
                        confirmDeleteId={actions.confirmDeleteId}
                        deletingId={actions.deletingId}
                        blocked={editor !== null}
                        onEdit={() => setEditor({ item: claim })}
                        onConfirm={() => actions.setConfirmDeleteId(claim.id)}
                        onCancelConfirm={() => actions.setConfirmDeleteId(null)}
                        onRemove={() => void actions.remove(claim)}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {actions.notice ? (
        <p className="state state-accepted" role="status">
          {actions.notice}
        </p>
      ) : null}
      {actions.rowError ? (
        <p className="problem" role="alert">
          {actions.rowError}
        </p>
      ) : null}

      {editor ? (
        <DeductionForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            actions.setNotice(message);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

function CreditForm({
  caseId,
  item,
  onSaved,
  onCancel,
}: {
  caseId: string;
  item: TaxCredit | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreditFormValues>({
    resolver: zodResolver(creditFormSchema),
    defaultValues: {
      creditType: item?.creditType ?? 'TDS',
      amountClaimed: item?.amountClaimed ?? '',
      deductorOrBank: item?.deductorOrBank ?? '',
      challanOrReference: item?.challanOrReference ?? '',
      paymentDate: item?.paymentDate ?? '',
      sourceReference: item?.sourceReference ?? 'Manual entry',
    },
  });

  async function persist(values: CreditFormValues): Promise<void> {
    if (saving) return;
    setSaving(true);
    setServerError(null);
    try {
      const response = item
        ? await apiFetch(`${API}/tax-cases/${caseId}/tax-credits/${item.id}`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/merge-patch+json',
              'if-match': `"${item.version}"`,
            },
            body: JSON.stringify(buildCreditPatch(values)),
          })
        : await apiFetch(`${API}/tax-cases/${caseId}/tax-credits`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(buildCreditPayload(values)),
          });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved(item ? 'Tax credit updated.' : 'Tax credit added.');
    } catch (failure) {
      setServerError(textOf(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="wizard-form income-form"
      onSubmit={handleSubmit(persist)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      }}
      aria-label={item ? 'Edit tax credit' : 'Add tax credit'}
    >
      <div className="income-form-grid">
        {item ? (
          <p className="field field-wide">
            Type <strong>{CREDIT_TYPE_LABELS[item.creditType] ?? item.creditType}</strong> is fixed
            once recorded; remove and re-add it to correct the type.
          </p>
        ) : (
          <label className="field" htmlFor="credit-type">
            Credit type
            <select id="credit-type" autoFocus {...register('creditType')}>
              {CREDIT_TYPE_VALUES.map((value) => (
                <option key={value} value={value}>
                  {CREDIT_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field" htmlFor="credit-amount">
          Claimed amount
          <input
            id="credit-amount"
            inputMode="decimal"
            placeholder="50000.00"
            aria-invalid={Boolean(errors.amountClaimed)}
            {...register('amountClaimed')}
          />
          {errors.amountClaimed?.message ? (
            <span className="field-error" role="alert">
              {errors.amountClaimed.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="credit-deductor">
          Deductor or bank
          <input
            id="credit-deductor"
            maxLength={300}
            aria-invalid={Boolean(errors.deductorOrBank)}
            {...register('deductorOrBank')}
          />
          {errors.deductorOrBank?.message ? (
            <span className="field-error" role="alert">
              {errors.deductorOrBank.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="credit-challan">
          Challan or certificate reference
          <input
            id="credit-challan"
            maxLength={300}
            aria-invalid={Boolean(errors.challanOrReference)}
            {...register('challanOrReference')}
          />
          {errors.challanOrReference?.message ? (
            <span className="field-error" role="alert">
              {errors.challanOrReference.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="credit-payment-date">
          Payment date
          <input
            id="credit-payment-date"
            type="date"
            aria-invalid={Boolean(errors.paymentDate)}
            {...register('paymentDate')}
          />
          {errors.paymentDate?.message ? (
            <span className="field-error" role="alert">
              {errors.paymentDate.message}
            </span>
          ) : null}
        </label>
        <label className="field field-wide" htmlFor="credit-reference">
          Source reference
          <input
            id="credit-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
          {errors.sourceReference?.message ? (
            <span className="field-error" role="alert">
              {errors.sourceReference.message}
            </span>
          ) : null}
        </label>
      </div>
      <p className="small muted">
        The claimed amount is recorded as stated. A matched amount comes from reconciliation and is
        not entered or inferred here.
      </p>
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : item ? 'Save changes' : 'Add credit'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function TaxCreditsEditor({
  caseId,
  items,
  locked,
  onChanged,
}: {
  caseId: string;
  items: TaxCredit[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: TaxCredit | null } | null>(null);
  const actions = useRecordActions<TaxCredit>(caseId, `tax-cases/${caseId}/tax-credits`, onChanged);

  return (
    <div className="income-editor">
      <div className="income-editor-head">
        <div>
          <h3>Credits recorded</h3>
          <p className="small muted">
            Each credit records the type, the amount claimed and the deductor or challan it comes
            from.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add tax credit
          </button>
        ) : null}
      </div>

      {locked ? <p className="notice">This case is locked; tax credits are read-only.</p> : null}

      {items.length === 0 ? (
        <p className="muted">No tax credits recorded yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Deductor or bank</th>
                <th scope="col">Claimed</th>
                <th scope="col">Matched</th>
                <th scope="col">Reference</th>
                {!locked ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((credit) => (
                <tr key={credit.id}>
                  <td>{CREDIT_TYPE_LABELS[credit.creditType] ?? credit.creditType}</td>
                  <td>{credit.deductorOrBank ?? '—'}</td>
                  <td className="numeric">{credit.amountClaimed}</td>
                  <td className="numeric">{credit.amountMatched ?? '—'}</td>
                  <td>{credit.challanOrReference ?? '—'}</td>
                  {!locked ? (
                    <td>
                      <RowActions
                        id={credit.id}
                        confirmDeleteId={actions.confirmDeleteId}
                        deletingId={actions.deletingId}
                        blocked={editor !== null}
                        onEdit={() => setEditor({ item: credit })}
                        onConfirm={() => actions.setConfirmDeleteId(credit.id)}
                        onCancelConfirm={() => actions.setConfirmDeleteId(null)}
                        onRemove={() => void actions.remove(credit)}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {actions.notice ? (
        <p className="state state-accepted" role="status">
          {actions.notice}
        </p>
      ) : null}
      {actions.rowError ? (
        <p className="problem" role="alert">
          {actions.rowError}
        </p>
      ) : null}

      {editor ? (
        <CreditForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            actions.setNotice(message);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

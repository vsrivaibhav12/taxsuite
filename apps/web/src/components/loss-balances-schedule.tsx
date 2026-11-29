'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { useItemAutosave } from '../lib/use-item-autosave';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import {
  LOSS_HEAD_OPTIONS,
  LOSS_TYPE_OPTIONS,
  MANUAL_ENTRY_REFERENCE,
  ROLL_FORWARD_STATUSES,
  SECTION_139_1_STATUSES,
  VERIFIED_STATUSES,
  VERIFIED_STATUS_LABELS,
  buildLossBalancePayload,
  formatPaise,
  lossBalanceFormSchema,
  lossBalancePatchForChanges,
  lossHeadLabel,
  lossTypeLabel,
  rollForwardLabel,
  section139_1Label,
  sumAmountPaise,
  type LossBalanceFormValues,
} from '../lib/loss-balances-schemas';

type LossBalance = components['schemas']['LossBalance'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function defaultsFor(item: LossBalance | null): LossBalanceFormValues {
  const head =
    LOSS_HEAD_OPTIONS.find((opt) => opt.code === item?.lossHeadCode)?.code ?? 'CAPITAL_GAINS_STCL';
  const type =
    LOSS_TYPE_OPTIONS.find((opt) => opt.code === item?.lossTypeCode)?.code ?? 'BROUGHT_FORWARD';
  const raw139 = detail(item?.details?.section139_1Status);
  const s139 = SECTION_139_1_STATUSES.find((opt) => opt.code === raw139)?.code ?? 'NOT_VERIFIED';
  const rawRf = detail(item?.details?.rollForwardStatus);
  const rf =
    ROLL_FORWARD_STATUSES.find((opt) => opt.code === rawRf)?.code ?? 'PENDING_CONFIRMATION';
  return {
    lossHeadCode: head,
    lossTypeCode: type,
    originPeriodCode: item?.originPeriodCode ?? '',
    section139_1Status: s139,
    openingAmount: item?.openingAmount ?? '',
    carryForwardExpiryDate: item?.carryForwardExpiryDate ?? '',
    verifiedStatus: item?.verifiedStatus ?? 'UNVERIFIED',
    rollForwardStatus: rf,
    priorReturnAckNumber: detail(item?.details?.priorReturnAckNumber),
    priorReturnFilingDate: detail(item?.details?.priorReturnFilingDate),
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    note: detail(item?.details?.note),
  };
}

function normalized(values: LossBalanceFormValues): LossBalanceFormValues {
  return {
    lossHeadCode: values.lossHeadCode,
    lossTypeCode: values.lossTypeCode,
    originPeriodCode: values.originPeriodCode.trim(),
    section139_1Status: values.section139_1Status,
    openingAmount: values.openingAmount.trim(),
    carryForwardExpiryDate: values.carryForwardExpiryDate.trim(),
    verifiedStatus: values.verifiedStatus,
    rollForwardStatus: values.rollForwardStatus,
    priorReturnAckNumber: values.priorReturnAckNumber.trim(),
    priorReturnFilingDate: values.priorReturnFilingDate.trim(),
    sourceReference: values.sourceReference.trim(),
    note: values.note.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This loss balance changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; loss balances cannot change.');
  }
  return problemText(response);
}

function Field({
  id,
  label,
  error,
  children,
  wide,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? 'field field-wide' : 'field'} htmlFor={id}>
      {label}
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function LossBalanceForm({
  caseId,
  item,
  onSaved,
  onAutosaved,
  onCancel,
}: {
  caseId: string;
  item: LossBalance | null;
  onSaved: (message: string) => void;
  onAutosaved: () => void;
  onCancel: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    getValues,
    formState: { errors },
  } = useForm<LossBalanceFormValues>({
    resolver: zodResolver(lossBalanceFormSchema),
    defaultValues: defaultsFor(item),
  });
  const itemId = item?.id ?? null;
  const openingWatch = watch('openingAmount');
  const timelinessWatch = watch('section139_1Status');

  const { saveState, saveMessage, version, flush, settle } = useItemAutosave<LossBalanceFormValues>(
    {
      collectionUrl: `${API}/tax-cases/${caseId}/losses`,
      itemId,
      initialVersion: item?.version ?? 0,
      initialValues: item ? normalized(defaultsFor(item)) : null,
      getValues: () => getValues(),
      parse: (values) => {
        const parsed = lossBalanceFormSchema.safeParse(values);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      },
      patchFor: lossBalancePatchForChanges,
      subscribe: (listener) => {
        const subscription = watch(() => listener());
        return () => subscription.unsubscribe();
      },
      onAutosaved,
      conflictMessage: 'This loss balance changed in another session, so the change was not saved.',
      lockedMessage: 'This case is locked; the change was not saved.',
    },
  );

  async function persist(values: LossBalanceFormValues): Promise<void> {
    if (itemId) {
      await settle();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/losses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildLossBalancePayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Loss balance added.');
    } catch (failure) {
      setServerError(textOf(failure));
    } finally {
      setCreating(false);
    }
  }

  async function cancel(): Promise<void> {
    if (!itemId) {
      onCancel();
      return;
    }
    if (await settle()) onCancel();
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
      aria-label={item ? 'Edit loss balance' : 'Add loss balance'}
    >
      <div className="income-form-grid">
        <Field id="loss-head" label="Loss head" error={errors.lossHeadCode?.message}>
          <select id="loss-head" disabled={Boolean(itemId)} {...register('lossHeadCode')}>
            {LOSS_HEAD_OPTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="loss-type" label="Loss type" error={errors.lossTypeCode?.message}>
          <select id="loss-type" disabled={Boolean(itemId)} {...register('lossTypeCode')}>
            {LOSS_TYPE_OPTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="loss-origin-period"
          label="Origin tax period code"
          error={errors.originPeriodCode?.message}
        >
          <input
            id="loss-origin-period"
            autoFocus={!itemId}
            maxLength={24}
            placeholder="AY_2024_25"
            disabled={Boolean(itemId)}
            aria-invalid={Boolean(errors.originPeriodCode)}
            {...register('originPeriodCode')}
          />
        </Field>
        <Field
          id="loss-139-1"
          label="Original return timeliness (s.139(1))"
          error={errors.section139_1Status?.message}
        >
          <select id="loss-139-1" {...register('section139_1Status')}>
            {SECTION_139_1_STATUSES.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          {timelinessWatch === 'BELATED_139_4' ? (
            <span className="small muted">
              Flagged belated u/s 139(4); s.80 carry-forward eligibility is evaluated by an approved
              loss rule release and CA review.
            </span>
          ) : null}
        </Field>
        <Field id="loss-opening" label="Opening loss balance" error={errors.openingAmount?.message}>
          <input
            id="loss-opening"
            autoFocus={Boolean(itemId)}
            inputMode="decimal"
            placeholder="85000.00"
            aria-invalid={Boolean(errors.openingAmount)}
            {...register('openingAmount')}
          />
        </Field>
        <label className="field" htmlFor="loss-utilised">
          Utilised / adjusted (server-owned)
          <input id="loss-utilised" value={item?.utilisedAmount ?? '0.00'} readOnly disabled />
          <span className="small muted">
            Read-only: set-off utilisation is controlled by the server and approved loss rules.
          </span>
        </label>
        <label className="field" htmlFor="loss-closing">
          Closing carry-forward (server-owned)
          <input
            id="loss-closing"
            value={item?.closingAmount ?? (openingWatch.trim() || '0.00')}
            readOnly
            disabled
          />
        </label>
        <Field
          id="loss-expiry"
          label="Carry-forward expiry date (optional, YYYY-MM-DD)"
          error={errors.carryForwardExpiryDate?.message}
        >
          <input
            id="loss-expiry"
            placeholder="2032-03-31"
            aria-invalid={Boolean(errors.carryForwardExpiryDate)}
            {...register('carryForwardExpiryDate')}
          />
        </Field>
        <Field
          id="loss-verified"
          label="Verification status"
          error={errors.verifiedStatus?.message}
        >
          <select id="loss-verified" {...register('verifiedStatus')}>
            {VERIFIED_STATUSES.map((status) => (
              <option key={status} value={status}>
                {VERIFIED_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="loss-rollforward"
          label="Prior-year roll-forward status"
          error={errors.rollForwardStatus?.message}
        >
          <select id="loss-rollforward" {...register('rollForwardStatus')}>
            {ROLL_FORWARD_STATUSES.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="loss-ack"
          label="Prior ITR acknowledgement no. (optional)"
          error={errors.priorReturnAckNumber?.message}
        >
          <input
            id="loss-ack"
            maxLength={40}
            placeholder="987654321012345"
            aria-invalid={Boolean(errors.priorReturnAckNumber)}
            {...register('priorReturnAckNumber')}
          />
        </Field>
        <Field
          id="loss-filing-date"
          label="Date that return was filed (needed for Schedule CFL)"
          error={errors.priorReturnFilingDate?.message}
        >
          <input
            id="loss-filing-date"
            placeholder="YYYY-MM-DD"
            aria-invalid={Boolean(errors.priorReturnFilingDate)}
            {...register('priorReturnFilingDate')}
          />
        </Field>
        <Field id="loss-reference" label="Source reference" error={errors.sourceReference?.message}>
          <input
            id="loss-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
        </Field>
        <Field id="loss-note" label="Note" error={errors.note?.message} wide>
          <input
            id="loss-note"
            maxLength={500}
            aria-invalid={Boolean(errors.note)}
            {...register('note')}
          />
        </Field>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save. Origin period, loss head, and loss type are fixed after creation.'
          : 'Loss balances are recorded with s.139(1) timeliness and roll-forward status. Set-off and carry-forward computation await an approved Loss rule release.'}
      </p>
      {itemId ? (
        <div className="autosave-status">
          {saveState === 'pending' ? (
            <p className="small muted" role="status">
              Changes pending save…
            </p>
          ) : null}
          {saveState === 'saving' ? (
            <p className="small muted" role="status">
              Saving…
            </p>
          ) : null}
          {saveState === 'saved' ? (
            <p className="state state-accepted" role="status">
              All changes saved at version {version}.
            </p>
          ) : null}
          {saveState === 'invalid' ? (
            <p className="problem" role="alert">
              {saveMessage}
            </p>
          ) : null}
          {saveState === 'conflict' ? (
            <p className="problem" role="alert">
              {saveMessage}{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  onCancel();
                  onAutosaved();
                }}
              >
                Reload workspace
              </button>
            </p>
          ) : null}
          {saveState === 'error' ? (
            <p className="problem" role="alert">
              {saveMessage}{' '}
              <button type="button" className="link" onClick={() => void flush()}>
                Retry save
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={creating || saveState === 'saving'}>
          {item ? 'Save now' : creating ? 'Adding…' : 'Add loss balance'}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => void cancel()}
          disabled={creating}
        >
          {item ? 'Close' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

export function LossBalancesSchedule({
  caseId,
  items,
  locked,
  onChanged,
}: {
  caseId: string;
  items: LossBalance[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: LossBalance | null } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function remove(item: LossBalance): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/losses/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Loss balance removed.');
      onChanged();
    } catch (failure) {
      setRowError(textOf(failure));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="income-editor">
      <div className="income-editor-head">
        <div>
          <h3>Brought-forward &amp; carried-forward losses</h3>
          <p className="small muted">
            Record origin tax period, loss head, original s.139(1) filing timeliness, opening
            balance, server-owned utilised/closing figures, and prior-year roll-forward
            confirmation.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add loss balance
          </button>
        ) : null}
      </div>

      <p className="notice" role="note">
        <strong>Awaiting approved Loss Set-Off &amp; Carry-Forward rule release (R2 / R7):</strong>{' '}
        Intra-head (s.70), inter-head (s.71), brought-forward set-off (s.72–74A), New Regime{' '}
        <code>s.115BAC</code> disallowances, and <code>s.80</code> / <code>s.139(3)</code> belated
        filing restrictions are not computed here. Computation runs raise a{' '}
        <code>LOSSES_UNSUPPORTED</code> blocker while loss balances exist until an approved loss
        rule release is active.
      </p>

      {locked ? <p className="notice">This case is locked; loss balances are read-only.</p> : null}

      {items.length === 0 ? (
        <p className="muted">
          No brought-forward or carried-forward losses recorded yet. An empty register records no
          losses rather than confirming nil carry-forward balances.
        </p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Origin &amp; head</th>
                  <th scope="col">139(1) timeliness</th>
                  <th scope="col">Opening</th>
                  <th scope="col">Utilised</th>
                  <th scope="col">Closing</th>
                  <th scope="col">Roll-forward &amp; verification</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const s139 = item.details?.section139_1Status;
                  const rf = item.details?.rollForwardStatus;
                  const verified = item.verifiedStatus ?? 'UNVERIFIED';
                  return (
                    <tr key={item.id}>
                      <td>
                        <div>
                          {item.originPeriodCode} · {lossHeadLabel(item.lossHeadCode)}
                        </div>
                        <div className="small muted">
                          {lossTypeLabel(item.lossTypeCode)}
                          {item.carryForwardExpiryDate
                            ? ` · Expires ${item.carryForwardExpiryDate}`
                            : ''}
                        </div>
                      </td>
                      <td>{section139_1Label(s139)}</td>
                      <td className="numeric">{item.openingAmount}</td>
                      <td className="numeric">{item.utilisedAmount}</td>
                      <td className="numeric">{item.closingAmount}</td>
                      <td>
                        <div>{VERIFIED_STATUS_LABELS[verified] ?? verified}</div>
                        <div className="small muted">{rollForwardLabel(rf)}</div>
                      </td>
                      {!locked ? (
                        <td>
                          {confirmDeleteId === item.id ? (
                            <>
                              <button
                                type="button"
                                className="link"
                                onClick={() => void remove(item)}
                                disabled={deletingId === item.id}
                              >
                                {deletingId === item.id ? 'Removing…' : 'Confirm remove'}
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="link"
                                onClick={() => setHistoryId(historyId === item.id ? null : item.id)}
                                aria-expanded={historyId === item.id}
                              >
                                History
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setEditor({ item })}
                                disabled={editor !== null}
                              >
                                Edit
                              </button>{' '}
                              <button
                                type="button"
                                className="link"
                                onClick={() => setConfirmDeleteId(item.id)}
                                disabled={editor !== null}
                              >
                                Remove
                              </button>
                            </>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="small muted" aria-label="Recorded loss balance totals">
            <li>
              Recorded opening balances:{' '}
              {formatPaise(sumAmountPaise(items.map((item) => item.openingAmount)))} across{' '}
              {items.length} {items.length === 1 ? 'entry' : 'entries'}
            </li>
            <li>
              Recorded closing balances:{' '}
              {formatPaise(sumAmountPaise(items.map((item) => item.closingAmount)))} (set-off
              awaiting CA loss rule release)
            </li>
          </ul>
        </>
      )}

      {historyId
        ? (() => {
            const historyItem = items.find((entry) => entry.id === historyId);
            return historyItem ? (
              <RevisionHistory
                caseId={caseId}
                entityType="LOSS_BALANCE"
                entityId={historyItem.id}
                heading={`${historyItem.originPeriodCode} · ${lossHeadLabel(historyItem.lossHeadCode)}`}
                onClose={() => setHistoryId(null)}
              />
            ) : null;
          })()
        : null}

      {notice ? (
        <p className="state state-accepted" role="status">
          {notice}
        </p>
      ) : null}
      {rowError ? (
        <p className="problem" role="alert">
          {rowError}
        </p>
      ) : null}

      {editor ? (
        <LossBalanceForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          onAutosaved={onChanged}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            setNotice(message);
            onChanged();
          }}
        />
      ) : null}

      <div className="wizard-subsection">
        <h3>What this schedule does not compute</h3>
        <ul>
          <li>
            <strong>Schedule CYLA / BFLA / CFL set-off</strong> — order of set-off (s.70–74A) and
            8-year / indefinite expiry logic await an approved Loss rule release.
          </li>
          <li>
            <strong>Section 80 &amp; s.139(3) verification</strong> — belated-return carry-forward
            disallowance is flagged from the recorded 139(1) status for CA review, never applied
            automatically.
          </li>
        </ul>
      </div>
    </div>
  );
}

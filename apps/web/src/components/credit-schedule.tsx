'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import { CREDIT_TYPE_LABELS } from '../lib/claim-schemas';
import {
  CREDIT_KINDS,
  MANUAL_ENTRY_REFERENCE,
  buildCreditSchedulePayload,
  creditKind,
  creditSchedulePatchForChanges,
  creditScheduleSchema,
  formatPaise,
  sumPaise,
  type CreditScheduleValues,
} from '../lib/credit-schedule-schemas';
import { useItemAutosave } from '../lib/use-item-autosave';

type TaxCredit = components['schemas']['TaxCredit'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultsFor(item: TaxCredit | null): CreditScheduleValues {
  return {
    creditType: (item?.creditType ?? 'TDS') as CreditScheduleValues['creditType'],
    amountClaimed: item?.amountClaimed ?? '',
    deductorOrBank: item?.deductorOrBank ?? '',
    challanOrReference: item?.challanOrReference ?? '',
    paymentDate: item?.paymentDate ?? '',
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
  };
}

function normalized(values: CreditScheduleValues): CreditScheduleValues {
  return {
    creditType: values.creditType,
    amountClaimed: values.amountClaimed.trim(),
    deductorOrBank: values.deductorOrBank.trim(),
    challanOrReference: values.challanOrReference.trim(),
    paymentDate: values.paymentDate.trim(),
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This entry changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) return Promise.resolve('This case is locked; tax credits cannot change.');
  return problemText(response);
}

function kindLabel(type: string): string {
  return (
    creditKind(type)?.label ?? CREDIT_TYPE_LABELS[type as keyof typeof CREDIT_TYPE_LABELS] ?? type
  );
}

function CreditForm({
  caseId,
  item,
  documents,
  onSaved,
  onAutosaved,
  onCancel,
}: {
  caseId: string;
  item: TaxCredit | null;
  documents: SourceDocument[];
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
  } = useForm<CreditScheduleValues>({
    resolver: zodResolver(creditScheduleSchema),
    defaultValues: defaultsFor(item),
  });
  const itemId = item?.id ?? null;
  const selectedDocumentId = watch('sourceDocumentId');
  const kind = creditKind(watch('creditType')) ?? CREDIT_KINDS[0];
  // Foreign tax credit and "other" belong to earlier entries; they stay visible but fixed.
  const legacyType = item && !creditKind(item.creditType);

  const { saveState, saveMessage, version, flush, settle } = useItemAutosave<CreditScheduleValues>({
    collectionUrl: `${API}/tax-cases/${caseId}/tax-credits`,
    itemId,
    initialVersion: item?.version ?? 0,
    initialValues: item ? normalized(defaultsFor(item)) : null,
    getValues: () => getValues(),
    parse: (values) => {
      const parsed = creditScheduleSchema.safeParse(values);
      return parsed.success ? { success: true, data: parsed.data } : { success: false };
    },
    patchFor: creditSchedulePatchForChanges,
    subscribe: (listener) => {
      const subscription = watch(() => listener());
      return () => subscription.unsubscribe();
    },
    onAutosaved,
    conflictMessage: 'This entry changed in another session, so the change was not saved.',
    lockedMessage: 'This case is locked; the change was not saved.',
  });

  async function persist(values: CreditScheduleValues): Promise<void> {
    if (itemId) {
      await settle();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/tax-credits`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildCreditSchedulePayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Tax credit added.');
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

  const fieldError = (message?: string) =>
    message ? (
      <span className="field-error" role="alert">
        {message}
      </span>
    ) : null;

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
        <label className="field" htmlFor="credit-kind">
          Kind of credit
          <select id="credit-kind" disabled={Boolean(item)} {...register('creditType')}>
            {legacyType ? (
              <option value={item?.creditType}>
                {kindLabel(item?.creditType ?? '')} (earlier)
              </option>
            ) : null}
            {CREDIT_KINDS.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
          </select>
          {item ? (
            <span className="small muted">The kind is fixed once the credit is recorded.</span>
          ) : null}
          {fieldError(errors.creditType?.message)}
        </label>
        <label className="field" htmlFor="credit-amount">
          Amount claimed
          <input
            id="credit-amount"
            inputMode="decimal"
            placeholder="50000.00"
            aria-invalid={Boolean(errors.amountClaimed)}
            {...register('amountClaimed')}
          />
          {fieldError(errors.amountClaimed?.message)}
        </label>
        <label className="field" htmlFor="credit-payer">
          {kind.payerLabel}
          <input
            id="credit-payer"
            maxLength={300}
            aria-invalid={Boolean(errors.deductorOrBank)}
            {...register('deductorOrBank')}
          />
          {fieldError(errors.deductorOrBank?.message)}
        </label>
        <label className="field" htmlFor="credit-challan">
          {kind.referenceLabel}
          <input
            id="credit-challan"
            maxLength={300}
            aria-invalid={Boolean(errors.challanOrReference)}
            {...register('challanOrReference')}
          />
          {fieldError(errors.challanOrReference?.message)}
        </label>
        <label className="field" htmlFor="credit-date">
          {kind.dateLabel}
          <input
            id="credit-date"
            placeholder="2025-12-15"
            aria-invalid={Boolean(errors.paymentDate)}
            {...register('paymentDate')}
          />
          {fieldError(errors.paymentDate?.message)}
        </label>
        <label className="field" htmlFor="credit-matched">
          Matched amount
          <input id="credit-matched" value={item?.amountMatched ?? '—'} readOnly disabled />
          <span className="small muted">
            Set only by reconciliation against Form 16, Form 26AS or AIS; never entered here.
          </span>
        </label>
        <label className="field" htmlFor="credit-document">
          Source document
          <select id="credit-document" {...register('sourceDocumentId')}>
            <option value="">No source document — manual entry</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.filename} · {document.documentType} · {document.status}
              </option>
            ))}
          </select>
          <span className="small muted">
            {selectedDocumentId
              ? 'The entry cites this document; the document is not confirmed or interpreted here.'
              : 'No document selected: this entry is recorded as a manual entry.'}
          </span>
          {fieldError(errors.sourceDocumentId?.message)}
        </label>
        <label className="field" htmlFor="credit-reference">
          Source reference
          <input
            id="credit-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
          {fieldError(errors.sourceReference?.message)}
        </label>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save.'
          : 'A credit is recorded as claimed. It is not checked against any certificate or statement, and it does not confirm a fact.'}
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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add credit'}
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

export function CreditSchedule({
  caseId,
  items,
  documents,
  locked,
  onChanged,
}: {
  caseId: string;
  items: TaxCredit[];
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: TaxCredit | null } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const documentName = (id: string | null | undefined) =>
    documents.find((document) => document.id === id)?.filename ?? null;

  async function remove(item: TaxCredit): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/tax-credits/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Tax credit removed.');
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
          <h3>Taxes paid schedule</h3>
          <p className="small muted">
            One entry per certificate or challan: TDS, TCS, advance tax and self-assessment tax,
            each with who paid or deducted it, the date, the reference and the evidence.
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
        <p className="muted">
          No tax credits recorded yet. Nothing is assumed: an empty schedule means no credit has
          been recorded, not that none was paid.
        </p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Deductor or bank</th>
                  <th scope="col">Claimed</th>
                  <th scope="col">Date</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Matched</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{kindLabel(item.creditType)}</td>
                    <td>{item.deductorOrBank ?? '—'}</td>
                    <td className="numeric">{item.amountClaimed}</td>
                    <td>{item.paymentDate ?? '—'}</td>
                    <td>{item.challanOrReference ?? '—'}</td>
                    <td className="numeric">{item.amountMatched ?? '—'}</td>
                    <td>
                      {item.sourceReference ?? MANUAL_ENTRY_REFERENCE}
                      {documentName(item.sourceDocumentId)
                        ? ` · ${documentName(item.sourceDocumentId)}`
                        : ''}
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
                ))}
              </tbody>
            </table>
          </div>
          <ul className="small muted" aria-label="Claimed totals by kind">
            {CREDIT_KINDS.map((kind) => {
              const ofKind = items.filter((item) => item.creditType === kind.code);
              return (
                <li key={kind.code}>
                  {kind.label}: {formatPaise(sumPaise(ofKind.map((item) => item.amountClaimed)))}{' '}
                  claimed across {ofKind.length} {ofKind.length === 1 ? 'entry' : 'entries'}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {historyId
        ? (() => {
            const historyItem = items.find((entry) => entry.id === historyId);

            return historyItem ? (
              <RevisionHistory
                caseId={caseId}

                entityType="TAX_CREDIT"

                entityId={historyItem.id}

                heading={`${kindLabel(historyItem.creditType)} · ${historyItem.deductorOrBank ?? 'no payer recorded'}`}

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
        <CreditForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          documents={documents}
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
        <h3>What this schedule does not do</h3>
        <ul>
          <li>
            <strong>Reconciliation</strong> — entries are not matched against Form 16, Form 26AS or
            AIS. The Matched column stays empty until that work (REC-002) sets it; the same entry
            can then be matched without changing any field here.
          </li>
          <li>
            <strong>Limits and timing</strong> — no rule about which credits are allowed, when they
            were due or how they affect interest is applied; the computation decides that from
            released rules.
          </li>
          <li>
            <strong>Other credits</strong> — foreign tax credit and other credits are not offered
            for new entries; existing entries are kept as recorded.
          </li>
        </ul>
      </div>
    </div>
  );
}

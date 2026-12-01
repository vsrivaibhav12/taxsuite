'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { DEDUCTION_CODE_CATALOGUE } from '@taxsuite/domain';
import { apiFetch } from '../lib/api';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import { EVIDENCE_STATUS_LABELS, EVIDENCE_STATUS_VALUES } from '../lib/claim-schemas';
import {
  ALLOWED_AMOUNT_NOTE,
  MANUAL_ENTRY_REFERENCE,
  buildDeductionSchedulePayload,
  cleanDetails,
  deductionSchedulePatchForChanges,
  deductionScheduleSchema,
  detailFieldsFor,
  detailsToForm,
  isCatalogueCode,
  provisionLabel,
  type DeductionScheduleValues,
} from '../lib/deduction-schedule-schemas';
import { useItemAutosave } from '../lib/use-item-autosave';

type DeductionClaim = components['schemas']['DeductionClaim'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultsFor(item: DeductionClaim | null): DeductionScheduleValues {
  return {
    provisionCode: (item?.provisionCode ?? 'SEC_80C') as DeductionScheduleValues['provisionCode'],
    claimedAmount: item?.claimedAmount ?? '',
    evidenceStatus: item?.evidenceStatus ?? 'NOT_REVIEWED',
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    details: detailsToForm(
      item?.provisionCode ?? 'SEC_80C',
      item?.details as Record<string, unknown> | undefined,
    ),
  };
}

function normalized(values: DeductionScheduleValues): DeductionScheduleValues {
  return {
    provisionCode: values.provisionCode,
    claimedAmount: values.claimedAmount.trim(),
    evidenceStatus: values.evidenceStatus,
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    details: detailsToForm(
      values.provisionCode,
      cleanDetails(values.provisionCode, values.details),
    ),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This claim changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409)
    return Promise.resolve('This case is locked; deduction claims cannot change.');
  return problemText(response);
}

function DeductionForm({
  caseId,
  item,
  documents,
  onSaved,
  onAutosaved,
  onCancel,
}: {
  caseId: string;
  item: DeductionClaim | null;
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
  } = useForm<DeductionScheduleValues>({
    resolver: zodResolver(deductionScheduleSchema),
    defaultValues: defaultsFor(item),
  });
  const itemId = item?.id ?? null;
  const selectedDocumentId = watch('sourceDocumentId');
  const provisionCode = watch('provisionCode');
  // A legacy code outside the catalogue cannot be re-validated; it stays visible but fixed.
  const legacyCode = item && !isCatalogueCode(item.provisionCode);

  const { saveState, saveMessage, version, flush, settle } =
    useItemAutosave<DeductionScheduleValues>({
      collectionUrl: `${API}/tax-cases/${caseId}/deductions`,
      itemId,
      initialVersion: item?.version ?? 0,
      initialValues: item ? normalized(defaultsFor(item)) : null,
      getValues: () => getValues(),
      parse: (values) => {
        const parsed = deductionScheduleSchema.safeParse(values);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      },
      patchFor: deductionSchedulePatchForChanges,
      subscribe: (listener) => {
        const subscription = watch(() => listener());
        return () => subscription.unsubscribe();
      },
      onAutosaved,
      conflictMessage: 'This claim changed in another session, so the change was not saved.',
      lockedMessage: 'This case is locked; the change was not saved.',
    });

  async function persist(values: DeductionScheduleValues): Promise<void> {
    if (itemId) {
      await settle();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/deductions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildDeductionSchedulePayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Deduction claim added.');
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
      aria-label={item ? 'Edit deduction claim' : 'Add deduction claim'}
    >
      <div className="income-form-grid">
        <label className="field" htmlFor="deduction-provision">
          Provision
          <select id="deduction-provision" disabled={Boolean(item)} {...register('provisionCode')}>
            {legacyCode ? (
              <option value={item?.provisionCode}>{item?.provisionCode} (legacy code)</option>
            ) : null}
            {DEDUCTION_CODE_CATALOGUE.map((entry) => (
              <option key={entry.internalCode} value={entry.internalCode}>
                {entry.label} ({entry.internalCode})
              </option>
            ))}
          </select>
          {item ? (
            <span className="small muted">The provision is fixed once the claim is recorded.</span>
          ) : null}
          {fieldError(errors.provisionCode?.message)}
        </label>
        <label className="field" htmlFor="deduction-claimed">
          Amount claimed
          <input
            id="deduction-claimed"
            inputMode="decimal"
            placeholder="150000.00"
            aria-invalid={Boolean(errors.claimedAmount)}
            {...register('claimedAmount')}
          />
          {fieldError(errors.claimedAmount?.message)}
        </label>
        <label className="field" htmlFor="deduction-evidence">
          Evidence status
          <select id="deduction-evidence" {...register('evidenceStatus')}>
            {EVIDENCE_STATUS_VALUES.map((status) => (
              <option key={status} value={status}>
                {EVIDENCE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor="deduction-approved">
          Approved amount
          <input id="deduction-approved" value={item?.approvedAmount ?? '—'} readOnly disabled />
          <span className="small muted">
            Recorded by a reviewer; never entered or inferred here.
          </span>
        </label>
        <label className="field" htmlFor="deduction-document">
          Source document
          <select id="deduction-document" {...register('sourceDocumentId')}>
            <option value="">No source document — manual entry</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.filename} · {document.documentType} · {document.status}
              </option>
            ))}
          </select>
          <span className="small muted">
            {selectedDocumentId
              ? 'The claim cites this document; the document is not confirmed or interpreted here.'
              : 'No document selected: this claim is recorded as a manual entry.'}
          </span>
          {fieldError(errors.sourceDocumentId?.message)}
        </label>
        {detailFieldsFor(provisionCode).map((field) => (
          <label key={field.key} className="field" htmlFor={`deduction-detail-${field.key}`}>
            {field.label}
            {field.kind === 'select' ? (
              <select id={`deduction-detail-${field.key}`} {...register(`details.${field.key}`)}>
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.kind === 'check' ? (
              <input
                id={`deduction-detail-${field.key}`}
                type="checkbox"
                {...register(`details.${field.key}`)}
              />
            ) : (
              <input
                id={`deduction-detail-${field.key}`}
                inputMode={field.kind === 'text' ? 'text' : 'decimal'}
                {...register(`details.${field.key}`)}
              />
            )}
            {field.help ? <span className="small muted">{field.help}</span> : null}
            {fieldError(
              (errors.details as Record<string, { message?: string }> | undefined)?.[field.key]
                ?.message,
            )}
          </label>
        ))}
        <label className="field" htmlFor="deduction-reference">
          Source reference
          <input
            id="deduction-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
          {fieldError(errors.sourceReference?.message)}
        </label>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; every change is recorded in the revision history. Save now forces an immediate save.'
          : 'A claim records what you state. It does not decide eligibility, apply a limit or approve the amount.'}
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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add claim'}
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

export function DeductionSchedule({
  caseId,
  items,
  documents,
  locked,
  onChanged,
}: {
  caseId: string;
  items: DeductionClaim[];
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: DeductionClaim | null } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const legacy = items.filter((item) => !isCatalogueCode(item.provisionCode));
  const documentName = (id: string | null | undefined) =>
    documents.find((document) => document.id === id)?.filename ?? null;

  async function remove(item: DeductionClaim): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/deductions/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Deduction claim removed.');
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
          <h3>Deduction schedule</h3>
          <p className="small muted">
            One claim per provision from the controlled catalogue. The columns keep four different
            things apart: the amount claimed, the state of the evidence, the amount a reviewer has
            approved, and the amount an approved rule would allow.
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
        <p className="muted">
          No deduction claims recorded yet. Nothing is assumed: an empty schedule means no claim has
          been recorded, not that none applies.
        </p>
      ) : (
        <>
          {legacy.length > 0 ? (
            <p className="notice">
              {legacy.length === 1
                ? 'One claim uses a code outside the catalogue and is kept as recorded.'
                : `${legacy.length} claims use codes outside the catalogue and are kept as recorded.`}{' '}
              The engine still applies its earlier code normalisation to it.
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Provision</th>
                  <th scope="col">Claimed</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Approved by reviewer</th>
                  <th scope="col">Allowed by approved rule</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {provisionLabel(item.provisionCode)}
                      <span className="small muted"> · {item.provisionCode}</span>
                    </td>
                    <td className="numeric">{item.claimedAmount}</td>
                    <td>{EVIDENCE_STATUS_LABELS[item.evidenceStatus] ?? item.evidenceStatus}</td>
                    <td className="numeric">{item.approvedAmount ?? '—'}</td>
                    <td className="small muted">Not determined</td>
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
          <p className="small muted">{ALLOWED_AMOUNT_NOTE}</p>
        </>
      )}

      {historyId
        ? (() => {
            const historyItem = items.find((entry) => entry.id === historyId);

            return historyItem ? (
              <RevisionHistory
                caseId={caseId}

                entityType="DEDUCTION_CLAIM"

                entityId={historyItem.id}

                heading={provisionLabel(historyItem.provisionCode)}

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
        <DeductionForm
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
            <strong>Eligibility and limits</strong> — the catalogue lists identifiers only. No cap,
            rate or eligibility condition is stored or applied here, and a provision appearing in
            the catalogue is not evidence that it is available for this person or period.
          </li>
          <li>
            <strong>Approval</strong> — claims are never approved automatically. The approved amount
            is recorded by a reviewer, and the engine uses it in place of the claimed amount only
            when one exists.
          </li>
          <li>
            <strong>History</strong> — each change is written to the revision history on the server.
            The workspace does not yet display that history.
          </li>
        </ul>
      </div>
    </div>
  );
}

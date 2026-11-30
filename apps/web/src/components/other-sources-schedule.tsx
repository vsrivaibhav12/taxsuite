'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import {
  OTHER_SOURCE_CATEGORIES,
  buildOtherSourcePayload,
  categoryForItem,
  categoryOf,
  formatPaise,
  otherSourceFormSchema,
  otherSourcePatchForChanges,
  otherSourceProvenance,
  sumGrossPaise,
  MANUAL_ENTRY_REFERENCE,
  type OtherSourceFormValues,
} from '../lib/other-sources-schemas';
import { useItemAutosave } from '../lib/use-item-autosave';

type IncomeItem = components['schemas']['IncomeItem'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function defaultsFor(item: IncomeItem | null): OtherSourceFormValues {
  return {
    category: (item ? categoryForItem(item) : null) ?? 'SAVINGS_ACCOUNT_INTEREST',
    sourceName: item?.sourceName ?? '',
    grossAmount: item?.grossAmount ?? '',
    accountReference: detail(item?.details?.accountReference),
    accrualDate: detail(item?.details?.accrualDate),
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    description: item?.description ?? '',
  };
}

function normalized(values: OtherSourceFormValues): OtherSourceFormValues {
  return {
    category: values.category,
    sourceName: values.sourceName.trim(),
    grossAmount: values.grossAmount.trim(),
    accountReference: values.accountReference.trim(),
    accrualDate: (values.accrualDate ?? '').trim(),
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    description: values.description.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This entry changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; other-source entries cannot change.');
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

function OtherSourceForm({
  caseId,
  item,
  documents,
  onSaved,
  onAutosaved,
  onCancel,
}: {
  caseId: string;
  item: IncomeItem | null;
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
  } = useForm<OtherSourceFormValues>({
    resolver: zodResolver(otherSourceFormSchema),
    defaultValues: defaultsFor(item),
  });
  const selectedDocumentId = watch('sourceDocumentId');
  const selectedCategory = categoryOf(watch('category'));
  const itemId = item?.id ?? null;

  const autosave = useItemAutosave<OtherSourceFormValues>({
    collectionUrl: `${API}/tax-cases/${caseId}/income-items`,
    itemId,
    initialVersion: item?.version ?? 0,
    initialValues: item ? normalized(defaultsFor(item)) : null,
    getValues: () => getValues(),
    parse: (values) => {
      const parsed = otherSourceFormSchema.safeParse(values);
      return parsed.success ? { success: true, data: parsed.data } : { success: false };
    },
    patchFor: otherSourcePatchForChanges,
    subscribe: (listener) => {
      const subscription = watch(() => listener());
      return () => subscription.unsubscribe();
    },
    onAutosaved,
    conflictMessage: 'This entry changed in another session, so the change was not saved.',
    lockedMessage: 'This case is locked; the change was not saved.',
  });
  const { saveState, saveMessage, version, flush, settle } = autosave;

  async function persist(values: OtherSourceFormValues): Promise<void> {
    if (itemId) {
      await settle();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/income-items`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildOtherSourcePayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Other-source entry added.');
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
      aria-label={item ? 'Edit other source' : 'Add other source'}
    >
      <div className="income-form-grid">
        <Field id="other-category" label="Category" error={errors.category?.message}>
          <select id="other-category" {...register('category')}>
            {OTHER_SOURCE_CATEGORIES.map((category) => (
              <option key={category.code} value={category.code}>
                {category.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="other-source-name"
          label={selectedCategory?.sourceLabel ?? 'Source'}
          error={errors.sourceName?.message}
        >
          <input
            id="other-source-name"
            autoFocus
            maxLength={120}
            aria-invalid={Boolean(errors.sourceName)}
            {...register('sourceName')}
          />
        </Field>
        <Field id="other-amount" label="Amount received" error={errors.grossAmount?.message}>
          <input
            id="other-amount"
            inputMode="decimal"
            placeholder="12500.00"
            aria-invalid={Boolean(errors.grossAmount)}
            {...register('grossAmount')}
          />
        </Field>
        {watch('category') === 'DIVIDEND' ? (
          <Field
            id="other-accrual"
            label="Date the dividend arose (for the s.234C proviso)"
            error={errors.accrualDate?.message}
          >
            <input id="other-accrual" type="date" {...register('accrualDate')} />
          </Field>
        ) : null}
        <Field
          id="other-account"
          label="Account reference (masked, optional)"
          error={errors.accountReference?.message}
        >
          <input
            id="other-account"
            maxLength={40}
            placeholder="XXXX1234"
            aria-invalid={Boolean(errors.accountReference)}
            {...register('accountReference')}
          />
        </Field>
        <label className="field" htmlFor="other-exempt">
          Exempt amount
          <input id="other-exempt" value="0.00" readOnly disabled />
          <span className="small muted">
            Fixed at zero: this schedule records receipts as entered and asserts no exemption.
          </span>
        </label>
        <Field id="other-document" label="Source document" error={errors.sourceDocumentId?.message}>
          <select id="other-document" {...register('sourceDocumentId')}>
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
        </Field>
        <Field
          id="other-reference"
          label="Source reference"
          error={errors.sourceReference?.message}
        >
          <input
            id="other-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
        </Field>
        <Field id="other-note" label="Note" error={errors.description?.message} wide>
          <input
            id="other-note"
            maxLength={500}
            aria-invalid={Boolean(errors.description)}
            {...register('description')}
          />
        </Field>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save. The workspace does not compute taxable income or confirm a fact.'
          : 'Amounts are recorded as entered. The workspace does not compute taxable income, apply an exemption or confirm a fact.'}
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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add entry'}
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

export function OtherSourcesSchedule({
  caseId,
  items,
  documents,
  locked,
  onChanged,
}: {
  caseId: string;
  items: IncomeItem[];
  documents: SourceDocument[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: IncomeItem | null } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const rows = items.filter((item) => item.headCode === 'OTHER_SOURCES');
  const uncategorised = rows.filter((item) => categoryForItem(item) === null);
  const withoutDocument = rows.filter((item) => !item.sourceDocumentId);
  const documentName = (id: string | null | undefined) =>
    documents.find((document) => document.id === id)?.filename ?? null;

  async function remove(item: IncomeItem): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/income-items/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Other-source entry removed.');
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
          <h3>Other sources schedule</h3>
          <p className="small muted">
            One entry per bank, institution or payer: savings account interest, fixed deposit
            interest and dividends are kept as separate categories, each with the evidence for the
            figure.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add other source
          </button>
        ) : null}
      </div>

      {locked ? (
        <p className="notice">This case is locked; other-source entries are read-only.</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="muted">
          No other-source income recorded yet. Nothing is assumed: an empty schedule is treated as
          no recorded other-source income, not as confirmed nil income.
        </p>
      ) : (
        <>
          {withoutDocument.length > 0 ? (
            <p className="notice">
              {withoutDocument.length === 1
                ? 'One entry has no linked document and is recorded as a manual entry.'
                : `${withoutDocument.length} entries have no linked document and are recorded as manual entries.`}
            </p>
          ) : null}
          {uncategorised.length > 0 ? (
            <p className="notice">
              {uncategorised.length === 1
                ? 'One entry was recorded outside this schedule and has no category here.'
                : `${uncategorised.length} entries were recorded outside this schedule and have no category here.`}{' '}
              It is still passed to the preview unchanged; edit it to assign a category.
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Source</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const code = categoryForItem(item);
                  return (
                    <tr key={item.id}>
                      <td>{code ? categoryOf(code)?.label : 'Uncategorised'}</td>
                      <td>
                        {item.sourceName ?? '—'}
                        {detail(item.details?.accountReference)
                          ? ` · ${detail(item.details?.accountReference)}`
                          : ''}
                      </td>
                      <td className="numeric">{item.grossAmount}</td>
                      <td>
                        {otherSourceProvenance(item)}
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
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="small muted" aria-label="Recorded totals by category">
            {OTHER_SOURCE_CATEGORIES.map((category) => {
              const inCategory = rows.filter((item) => categoryForItem(item) === category.code);
              return (
                <li key={category.code}>
                  {category.label}: {formatPaise(sumGrossPaise(inCategory))} recorded across{' '}
                  {inCategory.length} {inCategory.length === 1 ? 'entry' : 'entries'}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {historyId
        ? (() => {
            const historyItem = rows.find((entry) => entry.id === historyId);

            return historyItem ? (
              <RevisionHistory
                caseId={caseId}

                entityType="INCOME_ITEM"

                entityId={historyItem.id}

                heading={historyItem.sourceName ?? 'other-source entry'}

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
        <OtherSourceForm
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
            <strong>Tax treatment</strong> — no rate, exemption, deduction eligibility or deduction
            base is asserted. The computation reads savings account interest as its bank interest
            component; fixed deposit interest and dividends are passed as separate categories and
            are not added to that component. Whether any category belongs in a deduction base is a
            legal question for CA review.
          </li>
          <li>
            <strong>Tax deducted at source</strong> — record TDS on interest or dividends under
            Taxes paid and TDS, not here.
          </li>
          <li>
            <strong>Other income kinds</strong> — interest on income-tax refunds, gifts, family
            pension, winnings and similar items are not offered; no approved rule covers them.
          </li>
        </ul>
        <p className="small muted">
          Entries are declarations with provenance. Nothing here confirms a fact, computes taxable
          income or produces a tax result.
        </p>
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText } from '../lib/workbench';
import {
  buildIncomeItemPatch,
  buildIncomeItemPayload,
  incomeItemFormSchema,
  type EditableIncomeHead,
  type IncomeItemFormValues,
} from '../lib/income-schemas';

type IncomeItem = components['schemas']['IncomeItem'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function defaultsFor(item: IncomeItem | null): IncomeItemFormValues {
  return {
    sourceName: item?.sourceName ?? '',
    grossAmount: item?.grossAmount ?? '',
    exemptAmount: item?.exemptAmount ?? '0.00',
    employerName: detail(item?.details?.employerName),
    professionalTax: detail(item?.details?.professionalTax),
    description: item?.description ?? '',
    sourceReference: item?.sourceReference ?? 'Manual entry',
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This income item changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; income items cannot change.');
  }
  return problemText(response);
}

function IncomeItemForm({
  caseId,
  headCode,
  item,
  onSaved,
  onCancel,
}: {
  caseId: string;
  headCode: EditableIncomeHead;
  item: IncomeItem | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<IncomeItemFormValues>({
    resolver: zodResolver(incomeItemFormSchema),
    defaultValues: defaultsFor(item),
  });

  async function persist(values: IncomeItemFormValues): Promise<void> {
    if (saving) return;
    setSaving(true);
    setServerError(null);
    try {
      const response = item
        ? await apiFetch(`${API}/tax-cases/${caseId}/income-items/${item.id}`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/merge-patch+json',
              'if-match': `"${item.version}"`,
            },
            body: JSON.stringify(buildIncomeItemPatch(values, headCode)),
          })
        : await apiFetch(`${API}/tax-cases/${caseId}/income-items`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(buildIncomeItemPayload(values, headCode)),
          });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved(item ? 'Income item updated.' : 'Income item added.');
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
      aria-label={item ? 'Edit income item' : 'Add income item'}
    >
      <div className="income-form-grid">
        <label className="field" htmlFor={`${headCode}-source`}>
          Source name
          <input
            id={`${headCode}-source`}
            autoFocus
            maxLength={120}
            aria-invalid={Boolean(errors.sourceName)}
            {...register('sourceName')}
          />
          {errors.sourceName?.message ? (
            <span className="field-error" role="alert">
              {errors.sourceName.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor={`${headCode}-gross`}>
          Gross amount
          <input
            id={`${headCode}-gross`}
            inputMode="decimal"
            placeholder="1200000.00"
            aria-invalid={Boolean(errors.grossAmount)}
            {...register('grossAmount')}
          />
          {errors.grossAmount?.message ? (
            <span className="field-error" role="alert">
              {errors.grossAmount.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor={`${headCode}-exempt`}>
          Exempt amount
          <input
            id={`${headCode}-exempt`}
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={Boolean(errors.exemptAmount)}
            {...register('exemptAmount')}
          />
          {errors.exemptAmount?.message ? (
            <span className="field-error" role="alert">
              {errors.exemptAmount.message}
            </span>
          ) : null}
        </label>
        {headCode === 'SALARY' ? (
          <>
            <label className="field" htmlFor={`${headCode}-employer`}>
              Employer
              <input
                id={`${headCode}-employer`}
                maxLength={120}
                aria-invalid={Boolean(errors.employerName)}
                {...register('employerName')}
              />
              {errors.employerName?.message ? (
                <span className="field-error" role="alert">
                  {errors.employerName.message}
                </span>
              ) : null}
            </label>
            <label className="field" htmlFor={`${headCode}-ptax`}>
              Professional tax (recorded amount)
              <input
                id={`${headCode}-ptax`}
                inputMode="decimal"
                placeholder="2400.00"
                aria-invalid={Boolean(errors.professionalTax)}
                {...register('professionalTax')}
              />
              {errors.professionalTax?.message ? (
                <span className="field-error" role="alert">
                  {errors.professionalTax.message}
                </span>
              ) : null}
            </label>
          </>
        ) : null}
        <label className="field" htmlFor={`${headCode}-reference`}>
          Source reference
          <input
            id={`${headCode}-reference`}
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
        <label className="field field-wide" htmlFor={`${headCode}-description`}>
          Note
          <input
            id={`${headCode}-description`}
            maxLength={500}
            aria-invalid={Boolean(errors.description)}
            {...register('description')}
          />
          {errors.description?.message ? (
            <span className="field-error" role="alert">
              {errors.description.message}
            </span>
          ) : null}
        </label>
      </div>
      <p className="small muted">
        Amounts are recorded as entered. The workspace does not compute a taxable amount or tax.
      </p>
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : item ? 'Save changes' : 'Add item'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function IncomeItemsEditor({
  caseId,
  headCode,
  title,
  hint,
  items,
  locked,
  onChanged,
}: {
  caseId: string;
  headCode: EditableIncomeHead;
  title: string;
  hint: string;
  items: IncomeItem[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [editor, setEditor] = useState<{ item: IncomeItem | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const rows = items.filter((item) => item.headCode === headCode);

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
      setNotice('Income item removed.');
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
          <h3>{title}</h3>
          <p className="small muted">{hint}</p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add {title.toLowerCase()}
          </button>
        ) : null}
      </div>

      {locked ? <p className="notice">This case is locked; income items are read-only.</p> : null}

      {rows.length === 0 ? (
        <p className="muted">No {title.toLowerCase()} recorded yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Gross</th>
                <th scope="col">Exempt</th>
                <th scope="col">Taxable</th>
                <th scope="col">Reference</th>
                {!locked ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td>{item.sourceName ?? item.subheadCode ?? '—'}</td>
                  <td className="numeric">{item.grossAmount}</td>
                  <td className="numeric">{item.exemptAmount}</td>
                  <td className="numeric">{item.taxableAmount ?? '—'}</td>
                  <td>{item.sourceReference ?? '—'}</td>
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
      )}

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
        <IncomeItemForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          headCode={headCode}
          item={editor.item}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            setNotice(message);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

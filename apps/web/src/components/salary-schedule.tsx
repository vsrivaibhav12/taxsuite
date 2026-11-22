'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText } from '../lib/workbench';
import {
  MANUAL_ENTRY_REFERENCE,
  SALARY_EXEMPT_AMOUNT,
  buildSalaryPatch,
  buildSalaryPayload,
  salaryItemFormSchema,
  salaryProvenance,
  type SalaryItemFormValues,
} from '../lib/salary-schemas';

type IncomeItem = components['schemas']['IncomeItem'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function defaultsFor(item: IncomeItem | null): SalaryItemFormValues {
  return {
    employerName: detail(item?.details?.employerName) || item?.sourceName || '',
    grossAmount: item?.grossAmount ?? '',
    professionalTax: detail(item?.details?.professionalTax),
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    description: item?.description ?? '',
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This salary item changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; salary items cannot change.');
  }
  return problemText(response);
}

function SalaryItemForm({
  caseId,
  item,
  documents,
  onSaved,
  onCancel,
}: {
  caseId: string;
  item: IncomeItem | null;
  documents: SourceDocument[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<SalaryItemFormValues>({
    resolver: zodResolver(salaryItemFormSchema),
    defaultValues: defaultsFor(item),
  });
  const selectedDocumentId = watch('sourceDocumentId');

  async function persist(values: SalaryItemFormValues): Promise<void> {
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
            body: JSON.stringify(buildSalaryPatch(values)),
          })
        : await apiFetch(`${API}/tax-cases/${caseId}/income-items`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(buildSalaryPayload(values)),
          });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved(item ? 'Salary item updated.' : 'Salary item added.');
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
      aria-label={item ? 'Edit salary' : 'Add salary'}
    >
      <div className="income-form-grid">
        <label className="field" htmlFor="salary-employer">
          Employer
          <input
            id="salary-employer"
            autoFocus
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
        <label className="field" htmlFor="salary-gross">
          Gross salary
          <input
            id="salary-gross"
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
        <label className="field" htmlFor="salary-professional-tax">
          Professional tax (recorded amount)
          <input
            id="salary-professional-tax"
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
        <label className="field" htmlFor="salary-exempt">
          Exempt salary
          <input id="salary-exempt" value={SALARY_EXEMPT_AMOUNT} readOnly disabled />
          <span className="small muted">
            Fixed at zero: the current model has no salary-exemption field, and a non-zero amount
            makes the preview raise a blocker instead of guessing.
          </span>
        </label>
        <label className="field" htmlFor="salary-document">
          Source document
          <select id="salary-document" {...register('sourceDocumentId')}>
            <option value="">No source document — manual entry</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.filename} · {document.documentType} · {document.status}
              </option>
            ))}
          </select>
          {errors.sourceDocumentId?.message ? (
            <span className="field-error" role="alert">
              {errors.sourceDocumentId.message}
            </span>
          ) : null}
          <span className="small muted">
            {selectedDocumentId
              ? 'The item cites this document; the document is not confirmed or interpreted here.'
              : 'No document selected: this item is recorded as a manual entry.'}
          </span>
          {documents.length === 0 ? (
            <span className="small muted">This case has no documents to link yet.</span>
          ) : null}
        </label>
        <label className="field" htmlFor="salary-reference">
          Source reference
          <input
            id="salary-reference"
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
        <label className="field field-wide" htmlFor="salary-note">
          Note
          <input
            id="salary-note"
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
        Amounts are recorded as entered. The workspace does not compute a taxable salary, apply an
        exemption or confirm a fact.
      </p>
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : item ? 'Save salary' : 'Add salary'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function SalarySchedule({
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
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const rows = items.filter((item) => item.headCode === 'SALARY');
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
      setNotice('Salary item removed.');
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
          <h3>Salary schedule</h3>
          <p className="small muted">
            One entry per employer: gross salary, an optional recorded professional-tax amount and
            the evidence for the figure. Pay components are not split here.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add salary
          </button>
        ) : null}
      </div>

      {locked ? <p className="notice">This case is locked; salary items are read-only.</p> : null}

      {rows.length === 0 ? (
        <p className="muted">
          No salary recorded yet. Until a salary item exists the preview reports salary as missing
          information; it never assumes an amount.
        </p>
      ) : (
        <>
          {withoutDocument.length > 0 ? (
            <p className="notice">
              {withoutDocument.length === 1
                ? 'One salary item has no linked document and is recorded as a manual entry.'
                : `${withoutDocument.length} salary items have no linked document and are recorded as manual entries.`}
            </p>
          ) : null}
          {rows.length > 1 ? (
            <p className="notice">
              More than one employer is recorded. The preview raises a multiple-employer warning
              instead of merging the entries silently.
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Employer</th>
                  <th scope="col">Gross salary</th>
                  <th scope="col">Professional tax</th>
                  <th scope="col">Exempt</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td>{detail(item.details?.employerName) || item.sourceName || '—'}</td>
                    <td className="numeric">{item.grossAmount}</td>
                    <td className="numeric">{detail(item.details?.professionalTax) || '—'}</td>
                    <td className="numeric">{item.exemptAmount}</td>
                    <td>
                      {salaryProvenance(item)}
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
        </>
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
        <SalaryItemForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          documents={documents}
          onCancel={() => setEditor(null)}
          onSaved={(message) => {
            setEditor(null);
            setNotice(message);
            onChanged();
          }}
        />
      ) : null}

      <div className="wizard-subsection">
        <h3>Salary components not recorded in this schedule</h3>
        <ul>
          <li>
            <strong>Pay components</strong> — basic pay, dearness allowance, house rent allowance,
            leave travel allowance, bonuses and other allowances are not separate fields. The
            internal model consumes one gross salary figure per employer.
          </li>
          <li>
            <strong>Salary exemptions</strong> — there is no exemption field. Exempt salary is fixed
            at 0.00 because a non-zero amount is reported by the preview as unsupported rather than
            interpreted.
          </li>
          <li>
            <strong>Perquisites and profits in lieu of salary</strong> — not modelled. Include them
            in the gross figure only when the source document reports them there, and use the note
            to record what is included.
          </li>
          <li>
            <strong>Relief under section 89</strong> — not modelled by the current engine.
          </li>
          <li>
            <strong>Foreign-currency salary</strong> — the API can carry a foreign-currency object,
            but this schedule and the engine do not convert it. Enter the rupee amount as reported.
          </li>
          <li>
            <strong>Standard deduction and professional-tax cap</strong> — applied only by a
            computation run from released rules, never in this form.
          </li>
        </ul>
        <p className="small muted">
          The salary schedule records declarations with provenance. Nothing here confirms a fact,
          computes a taxable salary or produces a tax result.
        </p>
      </div>
    </div>
  );
}

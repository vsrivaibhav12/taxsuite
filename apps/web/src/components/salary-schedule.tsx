'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import {
  MANUAL_ENTRY_REFERENCE,
  SALARY_EXEMPT_AMOUNT,
  buildSalaryPayload,
  exemptionClaimTotalPaise,
  exemptionClaimsFromDetails,
  salaryItemFormSchema,
  salaryPatchForChanges,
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
    exemptionClaims: exemptionClaimsFromDetails(item?.details?.exemptionClaims),
  };
}

function normalized(values: SalaryItemFormValues): SalaryItemFormValues {
  return {
    employerName: values.employerName.trim(),
    grossAmount: values.grossAmount.trim(),
    professionalTax: values.professionalTax.trim(),
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    description: values.description.trim(),
    exemptionClaims: values.exemptionClaims.map((claim) => ({
      label: claim.label.trim(),
      claimedAmount: claim.claimedAmount.trim(),
      sourceReference: claim.sourceReference.trim(),
    })),
  };
}

function paiseText(paise: bigint): string {
  return `${paise / 100n}.${(paise % 100n).toString().padStart(2, '0')}`;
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
  const [version, setVersion] = useState(item?.version ?? 0);
  const [saveState, setSaveState] = useState<
    'idle' | 'pending' | 'saving' | 'saved' | 'invalid' | 'conflict' | 'error'
  >('idle');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    formState: { errors },
  } = useForm<SalaryItemFormValues>({
    resolver: zodResolver(salaryItemFormSchema),
    defaultValues: defaultsFor(item),
  });
  const selectedDocumentId = watch('sourceDocumentId');
  const claimFields = useFieldArray({ control, name: 'exemptionClaims' });

  const itemId = item?.id ?? null;
  const versionRef = useRef(item?.version ?? 0);
  const snapshotRef = useRef<SalaryItemFormValues | null>(
    item ? normalized(defaultsFor(item)) : null,
  );
  const exemptNeedsResetRef = useRef(
    (item?.exemptAmount ?? SALARY_EXEMPT_AMOUNT) !== SALARY_EXEMPT_AMOUNT,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const scheduleRef = useRef<() => void>(() => {});
  const onAutosavedRef = useRef(onAutosaved);
  useEffect(() => {
    onAutosavedRef.current = onAutosaved;
  }, [onAutosaved]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!itemId || !snapshotRef.current) return true;
    if (savingRef.current) {
      pendingRef.current = true;
      return false;
    }
    const parsed = salaryItemFormSchema.safeParse(getValues());
    if (!parsed.success) {
      setSaveState('invalid');
      setSaveMessage('Fix the highlighted fields before the change can be saved.');
      return false;
    }
    const values = parsed.data;
    let patch = salaryPatchForChanges(snapshotRef.current, values);
    if (exemptNeedsResetRef.current) {
      patch = { ...(patch ?? {}), exemptAmount: SALARY_EXEMPT_AMOUNT };
    }
    if (!patch) {
      setSaveState('saved');
      return true;
    }
    savingRef.current = true;
    setSaveState('saving');
    setSaveMessage(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/income-items/${itemId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/merge-patch+json',
          'if-match': `"${versionRef.current}"`,
        },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        if (response.status === 412) {
          setSaveState('conflict');
          setSaveMessage(
            'This salary item changed in another session, so the change was not saved.',
          );
        } else if (response.status === 409) {
          setSaveState('error');
          setSaveMessage('This case is locked; the change was not saved.');
        } else {
          setSaveState('error');
          setSaveMessage(await problemText(response));
        }
        return false;
      }
      const record = (await response.json()) as IncomeItem;
      versionRef.current = record.version;
      setVersion(record.version);
      snapshotRef.current = values;
      exemptNeedsResetRef.current = false;
      setSaveState('saved');
      onAutosavedRef.current();
      return true;
    } catch (failure) {
      setSaveState('error');
      setSaveMessage(textOf(failure));
      return false;
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        scheduleRef.current();
      }
    }
  }, [caseId, getValues, itemId]);

  const schedule = useCallback(() => {
    if (!itemId) return;
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    setSaveState('pending');
    setSaveMessage(null);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, 800);
  }, [flush, itemId]);
  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  useEffect(() => {
    if (!itemId) return;
    const subscription = watch(() => schedule());
    return () => {
      subscription.unsubscribe();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [itemId, schedule, watch]);

  useEffect(() => {
    const unsaved =
      saveState === 'pending' ||
      saveState === 'saving' ||
      saveState === 'invalid' ||
      saveState === 'error' ||
      saveState === 'conflict';
    if (!itemId || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [itemId, saveState]);

  async function persist(values: SalaryItemFormValues): Promise<void> {
    if (itemId) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      await flush();
      return;
    }
    if (creating) return;
    setCreating(true);
    setServerError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/income-items`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildSalaryPayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Salary item added.');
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
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (savingRef.current || (await flush())) onCancel();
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
      <fieldset className="wizard-subsection">
        <legend>Exemption claims (recorded only, not computed)</legend>
        <p className="small muted">
          No approved rule supports a salary exemption. A claim recorded here is stored with its
          provenance, marked RECORD_ONLY / NOT_COMPUTED, never reduces the taxable salary, and makes
          a preview stop with a blocker instead of being applied or ignored.
        </p>
        {claimFields.fields.map((field, index) => (
          <div className="income-form-grid" key={field.id}>
            <label className="field" htmlFor={`exemption-label-${index}`}>
              Exemption as stated
              <input
                id={`exemption-label-${index}`}
                maxLength={120}
                aria-invalid={Boolean(errors.exemptionClaims?.[index]?.label)}
                {...register(`exemptionClaims.${index}.label` as const)}
              />
              {errors.exemptionClaims?.[index]?.label?.message ? (
                <span className="field-error" role="alert">
                  {errors.exemptionClaims[index]?.label?.message}
                </span>
              ) : null}
            </label>
            <label className="field" htmlFor={`exemption-amount-${index}`}>
              Claimed amount
              <input
                id={`exemption-amount-${index}`}
                inputMode="decimal"
                placeholder="120000.00"
                aria-invalid={Boolean(errors.exemptionClaims?.[index]?.claimedAmount)}
                {...register(`exemptionClaims.${index}.claimedAmount` as const)}
              />
              {errors.exemptionClaims?.[index]?.claimedAmount?.message ? (
                <span className="field-error" role="alert">
                  {errors.exemptionClaims[index]?.claimedAmount?.message}
                </span>
              ) : null}
            </label>
            <label className="field" htmlFor={`exemption-reference-${index}`}>
              Source reference
              <input
                id={`exemption-reference-${index}`}
                maxLength={300}
                {...register(`exemptionClaims.${index}.sourceReference` as const)}
              />
            </label>
            <div className="field">
              <span className="small muted">RECORD_ONLY · NOT_COMPUTED</span>
              <button type="button" className="link" onClick={() => claimFields.remove(index)}>
                Remove claim
              </button>
            </div>
          </div>
        ))}
        {errors.exemptionClaims?.message ? (
          <p className="problem" role="alert">
            {errors.exemptionClaims.message}
          </p>
        ) : null}
        {claimFields.fields.length < 10 ? (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              claimFields.append({ label: '', claimedAmount: '', sourceReference: '' })
            }
          >
            Add exemption claim
          </button>
        ) : null}
      </fieldset>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save. If you close the workspace with unsaved edits the browser asks for confirmation. The workspace does not compute a taxable salary or confirm a fact.'
          : 'Amounts are recorded as entered. The workspace does not compute a taxable salary, apply an exemption or confirm a fact.'}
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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add salary'}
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
  const [historyId, setHistoryId] = useState<string | null>(null);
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
          {rows.some((row) => exemptionClaimTotalPaise(row.details?.exemptionClaims) > 0n) ? (
            <p className="notice">
              An exemption claim is recorded. It is not applied to the salary, and a preview stops
              with a blocker until the claim is removed or an approved rule supports it.
            </p>
          ) : null}
          {new Set(rows.map((row) => detail(row.details?.employerName) || row.sourceName)).size >
          1 ? (
            <p className="notice">
              More than one employer is recorded. No approved rule defines how to aggregate salary
              across employers, so a preview stops with a blocker instead of merging the entries.
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Employer</th>
                  <th scope="col">Gross salary</th>
                  <th scope="col">Professional tax</th>
                  <th scope="col">Exemption claims (record only)</th>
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
                    <td className="numeric">
                      {exemptionClaimTotalPaise(item.details?.exemptionClaims) > 0n
                        ? `${paiseText(exemptionClaimTotalPaise(item.details?.exemptionClaims))} · RECORD_ONLY · NOT_COMPUTED`
                        : '—'}
                    </td>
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

                heading={
                  detail(historyItem.details?.employerName) ||
                  historyItem.sourceName ||
                  'salary entry'
                }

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
        <SalaryItemForm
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
        <h3>Salary components not recorded in this schedule</h3>
        <ul>
          <li>
            <strong>Pay components</strong> — basic pay, dearness allowance, house rent allowance,
            leave travel allowance, bonuses and other allowances are not separate fields. The
            internal model consumes one gross salary figure per employer.
          </li>
          <li>
            <strong>Salary exemptions</strong> — exempt salary is fixed at 0.00. A claim can be
            recorded above for the record only (RECORD_ONLY / NOT_COMPUTED); it is never applied,
            and a preview stops with a blocker while one exists.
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

'use client';

import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { useItemAutosave } from '../lib/use-item-autosave';
import { RevisionHistory } from './revision-history';
import { problemText } from '../lib/workbench';
import {
  BUSINESS_EXEMPT_AMOUNT,
  BUSINESS_SCHEMES,
  FINANCIAL_FIELDS,
  OWNERSHIP_OPTIONS,
  buildBusinessPayload,
  businessDefaults,
  businessFormSchema,
  businessPatchForChanges,
  businessProvenance,
  schemeForItem,
  schemeOf,
  type BusinessFormValues,
} from '../lib/business-schemas';

type IncomeItem = components['schemas']['IncomeItem'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalized(values: BusinessFormValues): BusinessFormValues {
  return {
    ...values,
    businessName: values.businessName.trim(),
    natureOfBusiness: values.natureOfBusiness.trim(),
    receiptsDigital: values.receiptsDigital.trim(),
    receiptsOther: values.receiptsOther.trim(),
    declaredIncome: values.declaredIncome.trim(),
    financials: Object.fromEntries(
      FINANCIAL_FIELDS.map((field) => [field.key, values.financials[field.key].trim()]),
    ) as BusinessFormValues['financials'],
    vehicles: values.vehicles.map((vehicle) => ({
      registrationNo: vehicle.registrationNo.trim(),
      ownership: vehicle.ownership,
      grossWeightKg: vehicle.grossWeightKg.trim(),
      months: vehicle.months.trim(),
    })),
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    description: values.description.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This business entry changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; business entries cannot change.');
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

function BusinessForm({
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
  const defaults: BusinessFormValues = businessDefaults(item ?? {});
  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    formState: { errors },
  } = useForm<BusinessFormValues>({
    resolver: zodResolver(businessFormSchema),
    defaultValues: defaults,
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'vehicles' });
  const scheme = schemeOf(watch('scheme'));
  const isGoods = scheme?.code === 'S44AE';
  const itemId = item?.id ?? null;

  const { saveState, saveMessage, version, flush, settle } = useItemAutosave<BusinessFormValues>({
    collectionUrl: `${API}/tax-cases/${caseId}/income-items`,
    itemId,
    initialVersion: item?.version ?? 0,
    initialValues: item ? normalized(businessDefaults(item)) : null,
    getValues: () => normalized(getValues()),
    parse: (values) => {
      const parsed = businessFormSchema.safeParse(values);
      return parsed.success ? { success: true, data: parsed.data } : { success: false };
    },
    patchFor: businessPatchForChanges,
    subscribe: (listener) => {
      const subscription = watch(() => listener());
      return () => subscription.unsubscribe();
    },
    onAutosaved,
    conflictMessage: 'This business entry changed in another session, so the change was not saved.',
    lockedMessage: 'This case is locked; the change was not saved.',
  });

  async function persist(values: BusinessFormValues): Promise<void> {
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
        body: JSON.stringify(buildBusinessPayload(normalized(values))),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('Business entry added.');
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
      aria-label={item ? 'Edit business entry' : 'Add business entry'}
    >
      <div className="income-form-grid">
        <Field id="biz-scheme" label="Presumptive scheme" error={errors.scheme?.message}>
          <select id="biz-scheme" {...register('scheme')}>
            {BUSINESS_SCHEMES.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="biz-name"
          label="Business or profession name"
          error={errors.businessName?.message}
        >
          <input id="biz-name" autoFocus maxLength={75} {...register('businessName')} />
        </Field>
        <Field id="biz-nature" label="Business code" error={errors.natureOfBusiness?.message}>
          <input
            id="biz-nature"
            inputMode="numeric"
            maxLength={5}
            placeholder={scheme?.natureHint}
            aria-invalid={Boolean(errors.natureOfBusiness)}
            {...register('natureOfBusiness')}
          />
        </Field>
        {isGoods ? null : (
          <>
            <Field
              id="biz-digital"
              label={`${scheme?.receiptsLabel ?? 'Receipts'} by cheque, draft or electronic mode`}
              error={errors.receiptsDigital?.message}
            >
              <input
                id="biz-digital"
                inputMode="decimal"
                placeholder="2000000.00"
                {...register('receiptsDigital')}
              />
            </Field>
            <Field
              id="biz-other"
              label={`${scheme?.receiptsLabel ?? 'Receipts'} in cash or any other mode`}
              error={errors.receiptsOther?.message}
            >
              <input
                id="biz-other"
                inputMode="decimal"
                placeholder="500000.00"
                {...register('receiptsOther')}
              />
            </Field>
          </>
        )}
        <Field
          id="biz-declared"
          label="Higher income declared (optional)"
          error={errors.declaredIncome?.message}
        >
          <input id="biz-declared" inputMode="decimal" {...register('declaredIncome')} />
          <span className="small muted">
            Leave empty to take the deemed profit. A figure below the deemed profit needs books of
            account and is refused.
          </span>
        </Field>
        <label className="field" htmlFor="biz-exempt">
          Exempt amount
          <input id="biz-exempt" value={BUSINESS_EXEMPT_AMOUNT} readOnly disabled />
        </label>
      </div>

      {isGoods ? null : (
        <fieldset className="income-form-grid">
          <legend>Financial particulars as on 31 March</legend>
          <p className="small muted">
            The portal rejects reported turnover without sundry creditors, inventories, sundry
            debtors and cash in hand (shown with *); enter 0 where there is none.
          </p>
          {FINANCIAL_FIELDS.map((field) => (
            <Field
              key={field.key}
              id={`biz-fin-${field.key}`}
              label={`${field.label}${field.required ? ' *' : ''} (${field.side})`}
              error={errors.financials?.[field.key]?.message}
            >
              <input
                id={`biz-fin-${field.key}`}
                inputMode="decimal"
                {...register(`financials.${field.key}`)}
              />
            </Field>
          ))}
        </fieldset>
      )}

      {isGoods ? (
        <fieldset className="income-form-grid">
          <legend>Goods carriages (at most ten)</legend>
          {fields.map((field, index) => (
            <div key={field.id} className="income-form-grid">
              <Field
                id={`biz-veh-${index}-reg`}
                label="Registration number"
                error={errors.vehicles?.[index]?.registrationNo?.message}
              >
                <input
                  id={`biz-veh-${index}-reg`}
                  maxLength={11}
                  {...register(`vehicles.${index}.registrationNo`)}
                />
              </Field>
              <Field
                id={`biz-veh-${index}-own`}
                label="Owned, leased or hired"
                error={errors.vehicles?.[index]?.ownership?.message}
              >
                <select id={`biz-veh-${index}-own`} {...register(`vehicles.${index}.ownership`)}>
                  {OWNERSHIP_OPTIONS.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                id={`biz-veh-${index}-kg`}
                label="Gross vehicle weight (kg)"
                error={errors.vehicles?.[index]?.grossWeightKg?.message}
              >
                <input
                  id={`biz-veh-${index}-kg`}
                  inputMode="decimal"
                  placeholder="16000"
                  {...register(`vehicles.${index}.grossWeightKg`)}
                />
              </Field>
              <Field
                id={`biz-veh-${index}-months`}
                label="Months held in the year"
                error={errors.vehicles?.[index]?.months?.message}
              >
                <input
                  id={`biz-veh-${index}-months`}
                  inputMode="numeric"
                  maxLength={2}
                  {...register(`vehicles.${index}.months`)}
                />
              </Field>
              <button type="button" className="link" onClick={() => remove(index)}>
                Remove carriage
              </button>
            </div>
          ))}
          {errors.vehicles?.message ? (
            <span className="field-error" role="alert">
              {errors.vehicles.message}
            </span>
          ) : null}
          <button
            type="button"
            className="secondary"
            disabled={fields.length >= 10}
            onClick={() =>
              append({ registrationNo: '', ownership: 'OWN', grossWeightKg: '', months: '12' })
            }
          >
            Add goods carriage
          </button>
        </fieldset>
      ) : null}

      <div className="income-form-grid">
        <Field id="biz-document" label="Source document" error={errors.sourceDocumentId?.message}>
          <select id="biz-document" {...register('sourceDocumentId')}>
            <option value="">No source document - manual entry</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.filename} · {document.documentType} · {document.status}
              </option>
            ))}
          </select>
        </Field>
        <Field id="biz-reference" label="Source reference" error={errors.sourceReference?.message}>
          <input id="biz-reference" maxLength={300} {...register('sourceReference')} />
        </Field>
        <Field id="biz-note" label="Note" error={errors.description?.message} wide>
          <input id="biz-note" maxLength={500} {...register('description')} />
        </Field>
      </div>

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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add business'}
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

export function BusinessSchedule({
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

  const rows = items.filter((item) => item.headCode === 'BUSINESS_PROFESSION');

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
      setNotice('Business entry removed.');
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
          <h3>Presumptive business schedule</h3>
          <p className="small muted">
            Record each business or profession taxed under s.44AD, s.44ADA or s.44AE. The deemed
            profit is computed from the released rates; regular books of account and Form 3CD are
            not supported.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add business
          </button>
        ) : null}
      </div>

      <p className="notice" role="note">
        <strong>Computed from the released rules, not yet verified by the owner:</strong> limits,
        rates and the per-vehicle amounts come from release ACT1961.AY2026-27.R1 (assumptions A-028
        and A-029). Eligibility beyond those limits is not checked, so confirm that the assessee may
        use the scheme. The return is built as ITR-4.
      </p>

      {locked ? (
        <p className="notice">This case is locked; business entries are read-only.</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="muted">
          No business recorded yet. An empty schedule records no business entries rather than
          confirming nil business income.
        </p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table">
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Scheme</th>
                <th scope="col">Code</th>
                <th scope="col">Receipts</th>
                <th scope="col">Provenance</th>
                {!locked ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const scheme = schemeForItem(item);
                const vehicles = Array.isArray(item.details?.['vehicles'])
                  ? (item.details['vehicles'] as unknown[]).length
                  : 0;
                const nature =
                  typeof item.details?.['natureOfBusiness'] === 'string'
                    ? item.details['natureOfBusiness']
                    : '—';
                return (
                  <tr key={item.id}>
                    <td>{item.sourceName || '—'}</td>
                    <td>{scheme ? schemeOf(scheme)?.label : 'Unspecified'}</td>
                    <td>{nature}</td>
                    <td className="numeric">
                      {scheme === 'S44AE'
                        ? `${vehicles} ${vehicles === 1 ? 'carriage' : 'carriages'}`
                        : item.grossAmount}
                    </td>
                    <td>{businessProvenance(item)}</td>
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
      )}

      {historyId
        ? (() => {
            const historyItem = rows.find((entry) => entry.id === historyId);
            return historyItem ? (
              <RevisionHistory
                caseId={caseId}
                entityType="INCOME_ITEM"
                entityId={historyItem.id}
                heading={historyItem.sourceName || 'business entry'}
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
        <BusinessForm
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
    </div>
  );
}

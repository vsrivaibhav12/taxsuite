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
  HOUSE_PROPERTY_EXEMPT_AMOUNT,
  HOUSE_PROPERTY_SUBHEADS,
  MANUAL_ENTRY_REFERENCE,
  buildHousePropertyPayload,
  formatPaise,
  housePropertyFormSchema,
  housePropertyPatchForChanges,
  housePropertyProvenance,
  subheadForItem,
  subheadOf,
  sumDetailAmountPaise,
  sumGrossPaise,
  type HousePropertyFormValues,
} from '../lib/house-property-schemas';

type IncomeItem = components['schemas']['IncomeItem'];
type SourceDocument = components['schemas']['SourceDocument'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function detail(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function defaultsFor(item: IncomeItem | null): HousePropertyFormValues {
  const subhead = (item ? subheadForItem(item) : null) ?? 'LET_OUT';
  return {
    subheadCode: subhead,
    propertyName: detail(item?.details?.propertyName) || item?.sourceName || '',
    coOwnerSharePercent: detail(item?.details?.coOwnerSharePercent) || '100.00',
    grossAmount: item?.grossAmount ?? (subhead === 'SELF_OCCUPIED' ? '0.00' : ''),
    municipalTaxesPaid: detail(item?.details?.municipalTaxesPaid),
    housingLoanInterest: detail(item?.details?.housingLoanInterest),
    lenderReference: detail(item?.details?.lenderReference),
    sourceDocumentId: item?.sourceDocumentId ?? '',
    sourceReference: item?.sourceReference ?? MANUAL_ENTRY_REFERENCE,
    description: item?.description ?? '',
  };
}

function normalized(values: HousePropertyFormValues): HousePropertyFormValues {
  return {
    subheadCode: values.subheadCode,
    propertyName: values.propertyName.trim(),
    coOwnerSharePercent: values.coOwnerSharePercent.trim(),
    grossAmount: values.grossAmount.trim(),
    municipalTaxesPaid: values.municipalTaxesPaid.trim(),
    housingLoanInterest: values.housingLoanInterest.trim(),
    lenderReference: values.lenderReference.trim(),
    sourceDocumentId: values.sourceDocumentId.trim(),
    sourceReference: values.sourceReference.trim(),
    description: values.description.trim(),
  };
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This property entry changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; house property entries cannot change.');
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

function HousePropertyForm({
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
    setValue,
    formState: { errors },
  } = useForm<HousePropertyFormValues>({
    resolver: zodResolver(housePropertyFormSchema),
    defaultValues: defaultsFor(item),
  });
  const selectedDocumentId = watch('sourceDocumentId');
  const selectedSubhead = subheadOf(watch('subheadCode'));
  const itemId = item?.id ?? null;

  const { saveState, saveMessage, version, flush, settle } =
    useItemAutosave<HousePropertyFormValues>({
      collectionUrl: `${API}/tax-cases/${caseId}/income-items`,
      itemId,
      initialVersion: item?.version ?? 0,
      initialValues: item ? normalized(defaultsFor(item)) : null,
      getValues: () => getValues(),
      parse: (values) => {
        const parsed = housePropertyFormSchema.safeParse(values);
        return parsed.success ? { success: true, data: parsed.data } : { success: false };
      },
      patchFor: housePropertyPatchForChanges,
      subscribe: (listener) => {
        const subscription = watch(() => listener());
        return () => subscription.unsubscribe();
      },
      onAutosaved,
      conflictMessage:
        'This property entry changed in another session, so the change was not saved.',
      lockedMessage: 'This case is locked; the change was not saved.',
    });

  async function persist(values: HousePropertyFormValues): Promise<void> {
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
        body: JSON.stringify(buildHousePropertyPayload(values)),
      });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved('House property entry added.');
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
      aria-label={item ? 'Edit house property' : 'Add house property'}
    >
      <div className="income-form-grid">
        <Field id="hp-subhead" label="Occupancy type" error={errors.subheadCode?.message}>
          <select
            id="hp-subhead"
            {...register('subheadCode', {
              onChange: (event) => {
                if (
                  event.target.value === 'SELF_OCCUPIED' &&
                  getValues('grossAmount').trim() === ''
                ) {
                  setValue('grossAmount', '0.00', { shouldValidate: true, shouldDirty: true });
                }
              },
            })}
          >
            {HOUSE_PROPERTY_SUBHEADS.map((subhead) => (
              <option key={subhead.code} value={subhead.code}>
                {subhead.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="hp-property-name"
          label="Property label / address"
          error={errors.propertyName?.message}
        >
          <input
            id="hp-property-name"
            autoFocus
            maxLength={120}
            placeholder="Flat 402, Sea View Apartments"
            aria-invalid={Boolean(errors.propertyName)}
            {...register('propertyName')}
          />
        </Field>
        <Field
          id="hp-coowner"
          label="Assessee co-owner share (%)"
          error={errors.coOwnerSharePercent?.message}
        >
          <input
            id="hp-coowner"
            inputMode="decimal"
            placeholder="100.00"
            aria-invalid={Boolean(errors.coOwnerSharePercent)}
            {...register('coOwnerSharePercent')}
          />
        </Field>
        <Field
          id="hp-gross"
          label={selectedSubhead?.grossLabel ?? 'Gross rent / annual value'}
          error={errors.grossAmount?.message}
        >
          <input
            id="hp-gross"
            inputMode="decimal"
            placeholder={selectedSubhead?.code === 'SELF_OCCUPIED' ? '0.00' : '480000.00'}
            aria-invalid={Boolean(errors.grossAmount)}
            {...register('grossAmount')}
          />
        </Field>
        <Field
          id="hp-municipal-tax"
          label="Municipal taxes paid (recorded)"
          error={errors.municipalTaxesPaid?.message}
        >
          <input
            id="hp-municipal-tax"
            inputMode="decimal"
            placeholder="18500.00"
            aria-invalid={Boolean(errors.municipalTaxesPaid)}
            {...register('municipalTaxesPaid')}
          />
        </Field>
        <Field
          id="hp-loan-interest"
          label="Housing loan interest s.24(b) (recorded)"
          error={errors.housingLoanInterest?.message}
        >
          <input
            id="hp-loan-interest"
            inputMode="decimal"
            placeholder="200000.00"
            aria-invalid={Boolean(errors.housingLoanInterest)}
            {...register('housingLoanInterest')}
          />
        </Field>
        <Field
          id="hp-lender"
          label="Lender / loan reference (optional)"
          error={errors.lenderReference?.message}
        >
          <input
            id="hp-lender"
            maxLength={120}
            placeholder="HDFC Home Loan XXXX8912"
            aria-invalid={Boolean(errors.lenderReference)}
            {...register('lenderReference')}
          />
        </Field>
        <label className="field" htmlFor="hp-exempt">
          Exempt amount
          <input id="hp-exempt" value={HOUSE_PROPERTY_EXEMPT_AMOUNT} readOnly disabled />
          <span className="small muted">
            Fixed at zero: s.24(a) 30% deduction and s.24(b) interest caps are not computed here.
          </span>
        </label>
        <Field id="hp-document" label="Source document" error={errors.sourceDocumentId?.message}>
          <select id="hp-document" {...register('sourceDocumentId')}>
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
        <Field id="hp-reference" label="Source reference" error={errors.sourceReference?.message}>
          <input
            id="hp-reference"
            maxLength={300}
            aria-invalid={Boolean(errors.sourceReference)}
            {...register('sourceReference')}
          />
        </Field>
        <Field id="hp-note" label="Note" error={errors.description?.message} wide>
          <input
            id="hp-note"
            maxLength={500}
            aria-invalid={Boolean(errors.description)}
            {...register('description')}
          />
        </Field>
      </div>
      <p className="small muted">
        {item
          ? 'Edits save automatically about a second after you stop typing, through the versioned API; Save now forces an immediate save. Neither s.24(a) nor s.24(b) is calculated here.'
          : 'Figures are recorded as entered with provenance. Neither s.24(a) 30% deduction nor s.24(b) interest caps are calculated here.'}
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
          {item ? 'Save now' : creating ? 'Adding…' : 'Add property'}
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

export function HousePropertySchedule({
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

  const rows = items.filter((item) => item.headCode === 'HOUSE_PROPERTY');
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
      setNotice('House property entry removed.');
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
          <h3>House property schedule</h3>
          <p className="small muted">
            Record each property with occupancy type, co-owner share, gross rent or annual value,
            municipal taxes paid, and housing-loan interest with provenance.
          </p>
        </div>
        {!locked && !editor ? (
          <button type="button" className="secondary" onClick={() => setEditor({ item: null })}>
            Add property
          </button>
        ) : null}
      </div>

      <p className="notice" role="note">
        <strong>Awaiting approved House Property rule release (R2 / R7):</strong> Section 24(a) 30%
        standard deduction, Section 24(b) interest caps (including New Regime s.115BAC self-occupied
        disallowance), and loss set-off limits are not computed until an approved House Property
        rule release exists. Preview and final computation runs stop with a blocker when House
        Property entries are present rather than guessing.
      </p>

      {locked ? (
        <p className="notice">This case is locked; house property entries are read-only.</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="muted">
          No house property recorded yet. An empty schedule records no property entries rather than
          confirming nil house property income.
        </p>
      ) : (
        <>
          {withoutDocument.length > 0 ? (
            <p className="notice">
              {withoutDocument.length === 1
                ? 'One property entry has no linked document and is recorded as a manual entry.'
                : `${withoutDocument.length} property entries have no linked document and are recorded as manual entries.`}
            </p>
          ) : null}
          <div className="table-scroll">
            <table className="trace-table">
              <thead>
                <tr>
                  <th scope="col">Property</th>
                  <th scope="col">Occupancy</th>
                  <th scope="col">Co-owner %</th>
                  <th scope="col">Gross rent / value</th>
                  <th scope="col">Municipal taxes</th>
                  <th scope="col">Loan interest</th>
                  <th scope="col">Provenance</th>
                  {!locked ? <th scope="col">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const subhead = subheadForItem(item);
                  const subheadLabel = subhead ? subheadOf(subhead)?.label : 'Unspecified';
                  const taxes = detail(item.details?.municipalTaxesPaid);
                  const interest = detail(item.details?.housingLoanInterest);
                  const share = detail(item.details?.coOwnerSharePercent);
                  return (
                    <tr key={item.id}>
                      <td>{detail(item.details?.propertyName) || item.sourceName || '—'}</td>
                      <td>{subheadLabel}</td>
                      <td className="numeric">{share ? `${share}%` : '—'}</td>
                      <td className="numeric">{item.grossAmount}</td>
                      <td className="numeric">{taxes || '—'}</td>
                      <td className="numeric">{interest || '—'}</td>
                      <td>
                        {housePropertyProvenance(item)}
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
          <ul className="small muted" aria-label="Recorded house property figures (uncomputed)">
            <li>
              Recorded gross rent / annual value: {formatPaise(sumGrossPaise(rows))} across{' '}
              {rows.length} {rows.length === 1 ? 'property' : 'properties'}
            </li>
            <li>
              Recorded municipal taxes:{' '}
              {formatPaise(sumDetailAmountPaise(rows, 'municipalTaxesPaid'))} (not netted)
            </li>
            <li>
              Recorded housing loan interest:{' '}
              {formatPaise(sumDetailAmountPaise(rows, 'housingLoanInterest'))} (24(b) caps not
              applied)
            </li>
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
                heading={
                  detail(historyItem.details?.propertyName) ||
                  historyItem.sourceName ||
                  'house property entry'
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
        <HousePropertyForm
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
        <h3>What this schedule does not compute</h3>
        <ul>
          <li>
            <strong>Section 23 &amp; 24(a)</strong> — Net Annual Value and the 30% standard
            deduction are not computed here; gross rent and municipal taxes are stored separately.
          </li>
          <li>
            <strong>Section 24(b) &amp; s.115BAC</strong> — interest caps (₹2,00,000 Old Regime
            self-occupied / ₹0 New Regime self-occupied) and pre-construction amortization await an
            approved House Property rule release.
          </li>
          <li>
            <strong>Inter-head set-off cap (s.71(3A))</strong> — ₹2,00,000 house property loss
            set-off limit is not calculated in the browser.
          </li>
        </ul>
      </div>
    </div>
  );
}

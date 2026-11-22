'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText } from '../lib/workbench';
import { loadReleases } from '../lib/preview';
import {
  buildElectionPatch,
  buildElectionPayload,
  electionFormSchema,
  type ElectionDefinition,
  type ElectionFormValues,
} from '../lib/election-schemas';

type TaxElection = components['schemas']['TaxElection'];

const API = '/api/v1';

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function saveError(status: number, response: Response): Promise<string> {
  if (status === 412) {
    return Promise.resolve(
      'This election changed in another session. Reload the workspace before saving again.',
    );
  }
  if (status === 409) {
    return Promise.resolve('This case is locked; this election cannot change.');
  }
  return problemText(response);
}

function valueText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function ElectionForm({
  caseId,
  item,
  definitions,
  onSaved,
  onCancel,
}: {
  caseId: string;
  item: TaxElection | null;
  definitions: ElectionDefinition[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(item?.electionCode ?? definitions[0]?.electionCode ?? '');
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const definition = definitions.find((entry) => entry.electionCode === code) ?? null;
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ElectionFormValues>({
    resolver: zodResolver(electionFormSchema),
    defaultValues: {
      selectedValue: valueText(item?.selectedValue) || (definition?.values[0]?.selectedValue ?? ''),
      effectiveFrom: item?.effectiveFrom ?? '',
      sourceReference: item?.sourceReference ?? 'Manual entry',
    },
  });

  async function persist(values: ElectionFormValues): Promise<void> {
    if (saving) return;
    setSaving(true);
    setServerError(null);
    try {
      const response = item
        ? await apiFetch(`${API}/tax-cases/${caseId}/elections/${item.id}`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/merge-patch+json',
              'if-match': `"${item.version}"`,
            },
            body: JSON.stringify(buildElectionPatch(values)),
          })
        : await apiFetch(`${API}/tax-cases/${caseId}/elections`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(buildElectionPayload(code, values)),
          });
      if (!response.ok) {
        setServerError(await saveError(response.status, response));
        return;
      }
      onSaved(item ? 'Election updated.' : 'Election recorded.');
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
      aria-label={item ? 'Edit election' : 'Add election'}
    >
      <div className="income-form-grid">
        {item ? (
          <p className="field field-wide">
            Election <code>{item.electionCode}</code> is fixed once recorded; remove and re-add it
            to record a different election.
          </p>
        ) : (
          <label className="field" htmlFor="election-code">
            Election
            <select
              id="election-code"
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value)}
            >
              {definitions.map((entry) => (
                <option key={entry.electionCode} value={entry.electionCode}>
                  {entry.electionCode}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field" htmlFor="election-value">
          Selected value
          <input
            id="election-value"
            list="election-value-options"
            maxLength={100}
            autoComplete="off"
            aria-invalid={Boolean(errors.selectedValue)}
            {...register('selectedValue')}
          />
          <datalist id="election-value-options">
            {(definition?.values ?? []).map((value) => (
              <option key={value.selectedValue} value={value.selectedValue} />
            ))}
          </datalist>
          {errors.selectedValue?.message ? (
            <span className="field-error" role="alert">
              {errors.selectedValue.message}
            </span>
          ) : null}
        </label>
        <label className="field" htmlFor="election-effective-from">
          Effective from
          <input
            id="election-effective-from"
            type="date"
            aria-invalid={Boolean(errors.effectiveFrom)}
            {...register('effectiveFrom')}
          />
          {errors.effectiveFrom?.message ? (
            <span className="field-error" role="alert">
              {errors.effectiveFrom.message}
            </span>
          ) : null}
        </label>
        <label className="field field-wide" htmlFor="election-reference">
          Source reference
          <input
            id="election-reference"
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
        {definition && definition.values.length > 0
          ? `The release declares these values: ${definition.values
              .map((value) => value.selectedValue)
              .join(', ')}. `
          : ''}
        Recording an election declares it; the regime applied to a run is resolved from the release
        instructions, never chosen because its computed tax is lower.
      </p>
      {serverError ? (
        <p className="problem" role="alert">
          {serverError}
        </p>
      ) : null}
      <div className="wizard-inline-actions">
        <button type="submit" className="primary" disabled={saving || code === ''}>
          {saving ? 'Saving…' : item ? 'Save changes' : 'Record election'}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ElectionsEditor({
  caseId,
  framework,
  items,
  locked,
  onChanged,
}: {
  caseId: string;
  framework: string;
  items: TaxElection[];
  locked: boolean;
  onChanged: () => void;
}) {
  const [definitions, setDefinitions] = useState<ElectionDefinition[] | null>(null);
  const [definitionsError, setDefinitionsError] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ item: TaxElection | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!framework) {
      setDefinitions([]);
      return;
    }
    loadReleases(framework)
      .then((releases) => {
        if (!cancelled) setDefinitions(releases[0]?.elections ?? []);
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        setDefinitions([]);
        setDefinitionsError(textOf(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [framework]);

  async function remove(item: TaxElection): Promise<void> {
    if (deletingId) return;
    setDeletingId(item.id);
    setRowError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/elections/${item.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${item.version}"` },
      });
      if (!response.ok) {
        setRowError(await saveError(response.status, response));
        return;
      }
      setConfirmDeleteId(null);
      setNotice('Election removed.');
      onChanged();
    } catch (failure) {
      setRowError(textOf(failure));
    } finally {
      setDeletingId(null);
    }
  }

  const canAdd = !locked && !editor && definitions !== null && definitions.length > 0;

  return (
    <div className="income-editor">
      <div className="income-editor-head">
        <div>
          <h3>Elections recorded</h3>
          <p className="small muted">
            Each election records the declared value, its source and, where known, the date it takes
            effect.
          </p>
        </div>
        {!locked && !editor ? (
          <button
            type="button"
            className="secondary"
            onClick={() => setEditor({ item: null })}
            disabled={!canAdd}
          >
            Add election
          </button>
        ) : null}
      </div>

      {locked ? <p className="notice">This case is locked; elections are read-only.</p> : null}
      {definitionsError ? (
        <p className="problem" role="alert">
          The release election definitions could not be loaded: {definitionsError}
        </p>
      ) : null}
      {!locked && definitions !== null && definitions.length === 0 ? (
        <p className="notice">
          No election definitions are available for this case&apos;s framework, so no election can
          be recorded here rather than guessing a value.
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="muted">No elections recorded yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table">
            <thead>
              <tr>
                <th scope="col">Election</th>
                <th scope="col">Selected value</th>
                <th scope="col">Effective</th>
                <th scope="col">Source</th>
                {!locked ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((election) => (
                <tr key={election.id}>
                  <td>
                    <code>{election.electionCode}</code>
                  </td>
                  <td>{valueText(election.selectedValue) || '—'}</td>
                  <td>{election.effectiveFrom ?? 'not stated'}</td>
                  <td>{election.sourceReference ?? '—'}</td>
                  {!locked ? (
                    <td>
                      {confirmDeleteId === election.id ? (
                        <>
                          <button
                            type="button"
                            className="link"
                            onClick={() => void remove(election)}
                            disabled={deletingId === election.id}
                          >
                            {deletingId === election.id ? 'Removing…' : 'Confirm remove'}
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
                            onClick={() => setEditor({ item: election })}
                            disabled={editor !== null}
                          >
                            Edit
                          </button>{' '}
                          <button
                            type="button"
                            className="link"
                            onClick={() => setConfirmDeleteId(election.id)}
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

      {editor && definitions ? (
        <ElectionForm
          key={editor.item?.id ?? 'new'}
          caseId={caseId}
          item={editor.item}
          definitions={definitions}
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

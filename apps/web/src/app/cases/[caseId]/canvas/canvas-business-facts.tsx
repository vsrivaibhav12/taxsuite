'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import {
  BUSINESS_FACTS,
  BUSINESS_FACT_GROUP_LABELS,
  factPayload,
  factState,
  isValidAnswer,
  unansweredRequired,
  type BusinessFactDefinition,
} from '../../../../lib/business-facts';
import type { CanvasData } from '../../../../lib/canvas-data';
import { problemText } from '../../../../lib/workbench';

type TaxFact = components['schemas']['TaxFact'];

const API = '/api/v1';
const GROUPS = Object.keys(BUSINESS_FACT_GROUP_LABELS) as BusinessFactDefinition['group'][];

/**
 * The answers an ITR-3 draft needs that no ledger holds: closing stock, the accounting method and
 * the audit and filing-status questions. Each answer is saved as a proposed fact and then confirmed
 * by the preparer making the entry; the draft reads confirmed facts only (R12). Nothing here
 * computes tax.
 */
export function CanvasBusinessFacts({ data }: { data: CanvasData }) {
  const caseId = data.taxCase.id;
  const editable = data.taxCase.status !== 'CANCELLED';
  const base = `${API}/tax-cases/${caseId}/facts`;

  const [facts, setFacts] = useState<TaxFact[]>([]);
  const [entry, setEntry] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await apiFetch(base);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    setFacts(((await response.json()) as { items: TaxFact[] }).items);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    const changes = BUSINESS_FACTS.flatMap((definition) => {
      const value = entry[definition.code];
      if (value === undefined || value === '') return [];
      if (factState(facts, definition.code).confirmed === value) return [];
      return [{ definition, value }];
    });
    const invalid = changes.find(({ definition, value }) => !isValidAnswer(definition, value));
    if (invalid) {
      setError(`${invalid.definition.label}: enter a valid answer.`);
      return;
    }
    if (changes.length === 0) {
      setMessage('Nothing changed.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let saved = 0;
      for (const { definition, value } of changes) {
        const created = await apiFetch(base, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(factPayload(definition, value)),
        });
        if (!created.ok) {
          setError(`${definition.label}: ${await problemText(created)}`);
          break;
        }
        const fact = (await created.json()) as TaxFact;
        const confirmed = await apiFetch(`${base}/${fact.id}/confirm`, { method: 'POST' });
        if (!confirmed.ok) {
          setError(
            `${definition.label} was saved as a proposal but not confirmed: ${await problemText(confirmed)}`,
          );
          break;
        }
        saved += 1;
      }
      if (saved > 0) {
        setMessage(
          `Confirmed ${saved} answer(s). Take a new input snapshot before computing again.`,
        );
        setEntry({});
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  const missing = unansweredRequired(facts).filter(
    (definition) => (entry[definition.code] ?? '') === '',
  );

  return (
    <section aria-label="Business questions">
      <h3>Business questions (ITR-3)</h3>
      <p className="canvas-faint canvas-small">
        These answers go on the ITR-3 draft. Required questions without an answer show as gaps
        there.
      </p>
      {error ? (
        <p role="alert" className="canvas-small">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="canvas-small">
          {message}
        </p>
      ) : null}
      {GROUPS.map((group) => (
        <fieldset key={group} className="canvas-fieldset">
          <legend>{BUSINESS_FACT_GROUP_LABELS[group]}</legend>
          {BUSINESS_FACTS.filter((definition) => definition.group === group).map((definition) => {
            const state = factState(facts, definition.code);
            const value = entry[definition.code] ?? state.confirmed ?? '';
            return (
              <label key={definition.code} className="canvas-small" style={{ display: 'block' }}>
                {definition.label}
                {definition.required ? '' : ' (optional)'}{' '}
                {definition.kind === 'choice' ? (
                  <select
                    aria-label={definition.label}
                    value={value}
                    disabled={!editable || busy}
                    onChange={(event) =>
                      setEntry((current) => ({ ...current, [definition.code]: event.target.value }))
                    }
                  >
                    <option value="">Not answered</option>
                    {(definition.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={definition.label}
                    inputMode="decimal"
                    className="canvas-num"
                    value={value}
                    placeholder="0.00"
                    disabled={!editable || busy}
                    onChange={(event) =>
                      setEntry((current) => ({ ...current, [definition.code]: event.target.value }))
                    }
                  />
                )}
                {state.proposed ? (
                  <span className="canvas-faint">
                    {' '}
                    · proposal {state.proposed.value} unconfirmed
                  </span>
                ) : null}
              </label>
            );
          })}
        </fieldset>
      ))}
      <button
        type="button"
        className="canvas-drawer-btn canvas-primary"
        disabled={!editable || busy}
        onClick={() => void save()}
      >
        Save and confirm answers
      </button>
      <p className="canvas-faint canvas-small">
        {missing.length === 0
          ? 'Every required question has an answer.'
          : `${missing.length} required question(s) still unanswered.`}
      </p>
    </section>
  );
}

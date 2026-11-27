'use client';

import { useCallback, useEffect, useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../lib/api';
import { problemText } from '../lib/workbench';
import { formatDateTime } from '../lib/format-date';

type Package = components['schemas']['ReturnReviewPackage'];

/**
 * Frozen review packages of a case. Freezing stores the exact draft, encrypted,
 * so a reviewer reads a fixed artefact. Nothing here files or exports anything.
 */
export function ReturnPackagePanel({
  caseId,
  runId,
  canFreeze,
}: {
  caseId: string;
  runId: string;
  canFreeze: boolean;
}) {
  const [items, setItems] = useState<Package[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await apiFetch(`/api/v1/tax-cases/${caseId}/return-packages`);
    if (!response.ok) {
      setError(await problemText(response));
      return;
    }
    setItems(((await response.json()) as { items: Package[] }).items);
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function freeze() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch(
        `/api/v1/tax-cases/${caseId}/calculations/${runId}/return-packages`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
      );
      if (!response.ok) {
        setError(await problemText(response));
        return;
      }
      const created = (await response.json()) as Package;
      setNotice(
        response.status === 201
          ? `Frozen as version ${created.version}.`
          : `This exact draft is already frozen as version ${created.version}.`,
      );
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Frozen review packages">
      <h2>Frozen review packages</h2>
      <p className="lede">
        Freeze the draft so a reviewer reads a fixed copy. Any change to the draft makes a new
        version; earlier reviews do not carry over. A review here records that the payload was read
        — it is not a filing approval.
      </p>
      {canFreeze ? (
        <p>
          <button type="button" onClick={() => void freeze()} disabled={busy}>
            {busy ? 'Freezing…' : 'Freeze this draft for review'}
          </button>
        </p>
      ) : (
        <p className="muted">
          Freezing needs a role that can read identity data, so it is not offered here.
        </p>
      )}
      {notice ? (
        <p className="state state-accepted" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      {items === null ? (
        <p className="muted">Loading packages…</p>
      ) : items.length === 0 ? (
        <p className="muted">No draft has been frozen for this case yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="trace-table" aria-label="Frozen packages">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Frozen</th>
                <th scope="col">Status</th>
                <th scope="col">Payload hash</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <a href={`/cases/${caseId}/return-packages/${item.id}`}>v{item.version}</a>
                  </th>
                  <td>{formatDateTime(item.createdAt)}</td>
                  <td>
                    {item.superseded
                      ? 'Superseded'
                      : item.activeReview
                        ? 'Reviewed'
                        : 'Awaiting review'}
                  </td>
                  <td className="small">
                    <code>{item.payloadSha256.slice(0, 16)}…</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

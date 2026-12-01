'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../../../../lib/api';
import { loadFirmMembers, loadSession, type SessionSummary } from '../../../../lib/session-cache';
import { CanvasIntimationImport } from './canvas-intimation-import';
import { DRAWER_LABELS } from '../../../../lib/canvas';
import type { CanvasData } from '../../../../lib/canvas-data';
import {
  NOTICE_STATUSES,
  buildNoticeCreatePayload,
  buildNoticePatchPayload,
  canEditCaseNotices,
  canEditNoticesForRoles,
  emptyNoticeFormValues,
  noticeStatusLabel,
  noticeStatusTone,
  noticeToFormValues,
  sortNoticesForDisplay,
  toggleDocumentSelection,
  validateNoticeForm,
  type CaseNotice,
  type CaseNoticePage,
  type FirmMember,
  type NoticeFormValues,
  type NoticeStatus,
} from '../../../../lib/notices';
import { dueDateLabel, problemText, shortId, utcTimestamp } from '../../../../lib/workbench';

const API = '/api/v1';

interface AuthMeSession {
  roles?: string[];
}

export function CanvasNoticesDrawer({ data, onClose }: { data: CanvasData; onClose: () => void }) {
  const caseId = data.taxCase.id;
  const caseEditable = canEditCaseNotices(data.taxCase.status);

  const [notices, setNotices] = useState<CaseNotice[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<NoticeStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [members, setMembers] = useState<FirmMember[]>([]);
  const [roles, setRoles] = useState<readonly string[] | null>(null);

  const [mode, setMode] = useState<'view' | 'create'>('view');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<NoticeFormValues>(() => emptyNoticeFormValues());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadSeqRef = useRef(0);

  const roleReadOnly = roles !== null && !canEditNoticesForRoles(roles);
  const canWrite = caseEditable && !roleReadOnly;

  const sortedNotices = useMemo(() => sortNoticesForDisplay(notices), [notices]);
  const selected = useMemo(
    () => notices.find((item) => item.id === selectedId) ?? null,
    [notices, selectedId],
  );

  const knownDocumentIds = useMemo(
    () => new Set(data.documents.map((doc) => doc.id)),
    [data.documents],
  );
  const unknownDraftDocIds = useMemo(
    () => draft.documentIds.filter((id) => !knownDocumentIds.has(id)),
    [draft.documentIds, knownDocumentIds],
  );

  const loadNotices = useCallback(
    async (filter: NoticeStatus | 'ALL', cursor?: string | null) => {
      const seq = ++loadSeqRef.current;
      const isAppend = Boolean(cursor);
      if (isAppend) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const params = new URLSearchParams({ limit: '100' });
        if (filter !== 'ALL') params.set('status', filter);
        if (cursor) params.set('cursor', cursor);
        const response = await apiFetch(`${API}/tax-cases/${caseId}/notices?${params.toString()}`);
        if (seq !== loadSeqRef.current) return;
        if (!response.ok) {
          if (!isAppend) {
            setNotices([]);
            setNextCursor(null);
          }
          setLoadError(await problemText(response));
          return;
        }
        const page = (await response.json()) as CaseNoticePage;
        if (seq !== loadSeqRef.current) return;
        setNextCursor(page.nextCursor ?? null);
        setNotices((current) => {
          if (!isAppend) return page.items;
          const byId = new Map(current.map((item) => [item.id, item]));
          for (const item of page.items) byId.set(item.id, item);
          return [...byId.values()];
        });
      } catch (failure) {
        if (seq !== loadSeqRef.current) return;
        if (!isAppend) {
          setNotices([]);
          setNextCursor(null);
        }
        setLoadError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [caseId],
  );

  useEffect(() => {
    setMode('view');
    setSelectedId(null);
    setDraft(emptyNoticeFormValues());
    setError(null);
    setStaleConflict(false);
    setStatusMsg(null);
    setConfirmDelete(false);
  }, [caseId]);

  useEffect(() => {
    void loadNotices(statusFilter);
  }, [loadNotices, statusFilter]);

  useEffect(() => {
    let cancelled = false;
    void loadFirmMembers<FirmMember>().then((body) => {
      if (!cancelled && body && Array.isArray(body.items)) setMembers(body.items);
    });
    void loadSession<AuthMeSession & SessionSummary>().then((body) => {
      if (!cancelled && body && Array.isArray(body.roles)) setRoles(body.roles);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function selectNotice(notice: CaseNotice) {
    setMode('view');
    setSelectedId(notice.id);
    setDraft(noticeToFormValues(notice));
    setError(null);
    setStaleConflict(false);
    setStatusMsg(null);
    setConfirmDelete(false);
  }

  function startCreate() {
    setMode('create');
    setSelectedId(null);
    setDraft(emptyNoticeFormValues());
    setError(null);
    setStaleConflict(false);
    setStatusMsg(null);
    setConfirmDelete(false);
  }

  function cancelCreate() {
    setMode('view');
    setDraft(emptyNoticeFormValues());
    setError(null);
    setStaleConflict(false);
    setConfirmDelete(false);
  }

  async function reloadFromConflict() {
    setError(null);
    setStaleConflict(false);
    setConfirmDelete(false);
    await loadNotices(statusFilter);
    if (selectedId) {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/notices/${selectedId}`);
      if (response.ok) {
        const fresh = (await response.json()) as CaseNotice;
        setNotices((current) => {
          const exists = current.some((item) => item.id === fresh.id);
          return exists
            ? current.map((item) => (item.id === fresh.id ? fresh : item))
            : [fresh, ...current];
        });
        setDraft(noticeToFormValues(fresh));
        setStatusMsg('Reloaded latest notice version.');
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || busy) return;

    const validated = validateNoticeForm(draft);
    if (!validated.ok) {
      setError(validated.message);
      return;
    }

    setBusy(true);
    setError(null);
    setStaleConflict(false);
    setStatusMsg(null);

    try {
      if (mode === 'create') {
        const payload = buildNoticeCreatePayload(validated.data);
        const response = await apiFetch(`${API}/tax-cases/${caseId}/notices`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          setError(await problemText(response));
          return;
        }
        const created = (await response.json()) as CaseNotice;
        setNotices((current) => [created, ...current.filter((item) => item.id !== created.id)]);
        setMode('view');
        setSelectedId(created.id);
        setDraft(noticeToFormValues(created));
        setStatusMsg('Notice recorded.');
        return;
      }

      if (!selected) return;
      const patch = buildNoticePatchPayload(selected, validated.data);
      if (patch === null) {
        setStatusMsg('No changes to save.');
        return;
      }

      const response = await apiFetch(`${API}/tax-cases/${caseId}/notices/${selected.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/merge-patch+json',
          'if-match': `"${selected.version}"`,
        },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        if (response.status === 412) {
          setStaleConflict(true);
        }
        setError(await problemText(response));
        return;
      }
      const updated = (await response.json()) as CaseNotice;
      setNotices((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setDraft(noticeToFormValues(updated));
      setConfirmDelete(false);
      setStatusMsg('Notice updated.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!canWrite || !selected || busy) return;
    setBusy(true);
    setError(null);
    setStaleConflict(false);
    setStatusMsg(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${caseId}/notices/${selected.id}`, {
        method: 'DELETE',
        headers: { 'if-match': `"${selected.version}"` },
      });
      if (!response.ok) {
        if (response.status === 412) {
          setStaleConflict(true);
        }
        setError(await problemText(response));
        return;
      }
      const deletedId = selected.id;
      setNotices((current) => current.filter((item) => item.id !== deletedId));
      setSelectedId(null);
      setDraft(emptyNoticeFormValues());
      setConfirmDelete(false);
      setStatusMsg('Notice removed.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  const showForm = mode === 'create' || selected !== null;
  const selectedAssigneeMissing =
    selected?.assigneeUserId &&
    !members.some((member) => member.userId === selected.assigneeUserId);

  return (
    <div className="canvas-drawer-body">
      <header>
        <div>
          <h2>{DRAWER_LABELS.notices}</h2>
          <p className="canvas-faint canvas-small">Active-case workflow register only.</p>
        </div>
        <button type="button" className="canvas-drawer-btn" onClick={onClose}>
          Close <kbd>Esc</kbd>
        </button>
      </header>

      <p className="canvas-banner">
        Workflow-only register. Records notice details, due dates, status, assignee, notes, and
        linked case documents. No demand calculation, adjustment interpretation, reply drafting, or
        client/portal send occurs here.
      </p>

      {!caseEditable ? (
        <p className="canvas-banner canvas-banner-bad" role="status">
          This case is cancelled; notices are read-only.
        </p>
      ) : null}

      {roleReadOnly ? (
        <p className="canvas-hint" role="status">
          Your role ({roles?.join(', ')}) has read-only access to notices.
        </p>
      ) : null}

      {statusMsg ? (
        <p className="canvas-banner" role="status">
          {statusMsg}
        </p>
      ) : null}

      {loadError ? (
        <div className="canvas-banner canvas-banner-bad" role="alert">
          {loadError}
        </div>
      ) : null}

      {caseEditable ? (
        <CanvasIntimationImport
          caseId={caseId}
          canWrite={canWrite}
          onRecorded={(created) =>
            setNotices((current) => [created, ...current.filter((item) => item.id !== created.id)])
          }
        />
      ) : null}

      <div className="canvas-factreview">
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <label className="canvas-field">
            Filter by status
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as NoticeStatus | 'ALL')}
            >
              <option value="ALL">All statuses</option>
              {NOTICE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {noticeStatusLabel(status)}
                </option>
              ))}
            </select>
          </label>
          <p className="canvas-faint canvas-small" role="status" style={{ margin: 0 }}>
            {loading
              ? 'Loading notices…'
              : `${sortedNotices.length} notice${sortedNotices.length === 1 ? '' : 's'}`}
          </p>
          {canWrite ? (
            <button
              type="button"
              className="canvas-drawer-btn canvas-primary"
              disabled={busy}
              onClick={startCreate}
            >
              Record notice
            </button>
          ) : null}
        </div>

        {!loading && sortedNotices.length === 0 ? (
          <p className="canvas-faint">No workflow notices recorded for this case yet.</p>
        ) : null}

        {sortedNotices.length > 0 ? (
          <ul className="canvas-factlist">
            {sortedNotices.map((notice) => {
              const isSelected = mode === 'view' && notice.id === selectedId;
              return (
                <li key={notice.id}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    className={isSelected ? 'canvas-factrow selected' : 'canvas-factrow'}
                    onClick={() => selectNotice(notice)}
                  >
                    <span>
                      <strong>{notice.noticeTypeLabel}</strong>{' '}
                      <span className="canvas-faint canvas-small">
                        {notice.referenceNumber ?? 'No reference'}
                      </span>
                    </span>
                    <span className="canvas-faint canvas-small">
                      {dueDateLabel(notice.dueDate)} · {notice.assigneeDisplayName ?? 'Unassigned'}
                    </span>
                    <span
                      className="canvas-faint canvas-small"
                      data-tone={noticeStatusTone(notice.status)}
                    >
                      {noticeStatusLabel(notice.status)} · {notice.documentIds.length} doc
                      {notice.documentIds.length === 1 ? '' : 's'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {nextCursor ? (
          <p style={{ margin: 0 }}>
            <button
              type="button"
              className="canvas-drawer-btn"
              disabled={loadingMore}
              onClick={() => void loadNotices(statusFilter, nextCursor)}
            >
              {loadingMore ? 'Loading more…' : 'Load more'}
            </button>
          </p>
        ) : null}

        {showForm ? (
          <div className="canvas-factform">
            <h3>{mode === 'create' ? 'Record workflow notice' : 'Notice workflow details'}</h3>
            {mode === 'view' && selected ? (
              <p className="canvas-faint canvas-small">
                Version {selected.version} · Updated {utcTimestamp(selected.updatedAt)}
              </p>
            ) : null}
            <form onSubmit={(event) => void handleSubmit(event)}>
              <fieldset disabled={!canWrite || busy}>
                <label className="canvas-field">
                  Notice type / section *
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="e.g. 143(1) Intimation, 139(9)"
                    value={draft.noticeTypeLabel}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, noticeTypeLabel: event.target.value }))
                    }
                  />
                </label>

                <label className="canvas-field">
                  Reference / DIN
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Optional notice reference or DIN"
                    value={draft.referenceNumber}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, referenceNumber: event.target.value }))
                    }
                  />
                </label>

                <label className="canvas-field">
                  Received date
                  <input
                    type="date"
                    value={draft.receivedDate}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, receivedDate: event.target.value }))
                    }
                  />
                </label>

                <label className="canvas-field">
                  Due date
                  <input
                    type="date"
                    value={draft.dueDate}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, dueDate: event.target.value }))
                    }
                  />
                </label>

                <label className="canvas-field">
                  Status
                  <select
                    value={draft.status}
                    onChange={(event) =>
                      setDraft((prev) => ({
                        ...prev,
                        status: event.target.value as NoticeStatus,
                      }))
                    }
                  >
                    {NOTICE_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {noticeStatusLabel(status)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="canvas-field">
                  Assignee
                  <select
                    value={draft.assigneeUserId}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, assigneeUserId: event.target.value }))
                    }
                  >
                    <option value="">Unassigned</option>
                    {selectedAssigneeMissing && selected?.assigneeUserId ? (
                      <option value={selected.assigneeUserId}>
                        {selected.assigneeDisplayName ?? shortId(selected.assigneeUserId)}
                      </option>
                    ) : null}
                    {members.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.displayName} ({member.role})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="canvas-field">
                  <span>Linked case documents</span>
                  {data.documents.length === 0 && unknownDraftDocIds.length === 0 ? (
                    <span className="canvas-faint canvas-small">
                      No documents uploaded for this case.
                    </span>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {data.documents.map((doc) => (
                        <label
                          key={doc.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: 400,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={draft.documentIds.includes(doc.id)}
                            onChange={() =>
                              setDraft((prev) => ({
                                ...prev,
                                documentIds: toggleDocumentSelection(prev.documentIds, doc.id),
                              }))
                            }
                          />
                          {doc.filename} ({doc.documentType})
                        </label>
                      ))}
                      {unknownDraftDocIds.map((docId) => (
                        <label
                          key={docId}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: 400,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={draft.documentIds.includes(docId)}
                            onChange={() =>
                              setDraft((prev) => ({
                                ...prev,
                                documentIds: toggleDocumentSelection(prev.documentIds, docId),
                              }))
                            }
                          />
                          Linked document ({shortId(docId)})
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <label className="canvas-field">
                  Notes
                  <textarea
                    rows={3}
                    maxLength={4000}
                    placeholder="Operational workflow notes only"
                    value={draft.notes}
                    onChange={(event) =>
                      setDraft((prev) => ({ ...prev, notes: event.target.value }))
                    }
                  />
                </label>

                {error ? (
                  <div className="canvas-banner canvas-banner-bad" role="alert">
                    <p style={{ margin: 0 }}>{error}</p>
                    {staleConflict ? (
                      <p style={{ margin: '8px 0 0' }}>
                        <span>Reload the latest notice version before retrying. </span>
                        <button
                          type="button"
                          className="canvas-drawer-btn"
                          onClick={() => void reloadFromConflict()}
                        >
                          Reload notices
                        </button>
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {canWrite ? (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {mode === 'create' ? (
                      <>
                        <button
                          type="submit"
                          className="canvas-drawer-btn canvas-primary"
                          disabled={busy}
                        >
                          {busy ? 'Saving…' : 'Save notice'}
                        </button>
                        <button
                          type="button"
                          className="canvas-drawer-btn"
                          disabled={busy}
                          onClick={cancelCreate}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="submit"
                          className="canvas-drawer-btn canvas-primary"
                          disabled={busy}
                        >
                          {busy ? 'Saving…' : 'Save changes'}
                        </button>
                        {!confirmDelete ? (
                          <button
                            type="button"
                            className="canvas-drawer-btn"
                            disabled={busy}
                            onClick={() => setConfirmDelete(true)}
                          >
                            Delete notice
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="canvas-drawer-btn canvas-primary"
                              disabled={busy}
                              onClick={() => void handleDelete()}
                            >
                              {busy ? 'Deleting…' : 'Confirm delete'}
                            </button>
                            <button
                              type="button"
                              className="canvas-drawer-btn"
                              disabled={busy}
                              onClick={() => setConfirmDelete(false)}
                            >
                              Cancel delete
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                ) : null}
              </fieldset>
            </form>
          </div>
        ) : null}
      </div>
    </div>
  );
}

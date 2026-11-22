'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { problemText } from './workbench';

export type AutosaveState =
  'idle' | 'pending' | 'saving' | 'saved' | 'invalid' | 'conflict' | 'error';

const DEBOUNCE_MS = 800;

interface Versioned {
  version: number;
}

/**
 * Debounced, serialised server autosave for one existing schedule record, as
 * used by the salary schedule: only changed fields are sent (computed against
 * the last saved values), each PATCH carries the record's current `If-Match`,
 * and a save that arrives while another is in flight is queued rather than
 * raced. Nothing is written to browser storage.
 */
export function useItemAutosave<V>(args: {
  /** Absolute collection URL, for example `/api/v1/tax-cases/{id}/income-items`. */
  collectionUrl: string;
  itemId: string | null;
  initialVersion: number;
  /** Normalised values the record currently holds on the server, or null for a new record. */
  initialValues: V | null;
  getValues: () => V;
  parse: (values: V) => { success: true; data: V } | { success: false };
  patchFor: (previous: V, next: V) => Record<string, unknown> | null;
  /** Register a form-change listener; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Called after a successful autosave so the parent can reload. */
  onAutosaved: () => void;
  /** Extra fields forced into the next PATCH (for example resetting a legacy value). */
  forcedPatch?: () => Record<string, unknown> | null;
  /** Called once the forced patch was saved. */
  onForcedPatchSaved?: () => void;
  conflictMessage: string;
  lockedMessage: string;
}) {
  const { collectionUrl, itemId } = args;
  const [version, setVersion] = useState(args.initialVersion);
  const [saveState, setSaveState] = useState<AutosaveState>('idle');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const versionRef = useRef(args.initialVersion);
  const snapshotRef = useRef<V | null>(args.initialValues);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const scheduleRef = useRef<() => void>(() => {});
  const argsRef = useRef(args);
  useEffect(() => {
    argsRef.current = args;
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!itemId || snapshotRef.current === null) return true;
    if (savingRef.current) {
      pendingRef.current = true;
      return false;
    }
    const current = argsRef.current;
    const parsed = current.parse(current.getValues());
    if (!parsed.success) {
      setSaveState('invalid');
      setSaveMessage('Fix the highlighted fields before the change can be saved.');
      return false;
    }
    const values = parsed.data;
    let patch = current.patchFor(snapshotRef.current, values);
    const forced = current.forcedPatch?.() ?? null;
    if (forced) patch = { ...(patch ?? {}), ...forced };
    if (!patch) {
      setSaveState('saved');
      return true;
    }
    savingRef.current = true;
    setSaveState('saving');
    setSaveMessage(null);
    try {
      const response = await apiFetch(`${collectionUrl}/${itemId}`, {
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
          setSaveMessage(current.conflictMessage);
        } else if (response.status === 409) {
          setSaveState('error');
          setSaveMessage(current.lockedMessage);
        } else {
          setSaveState('error');
          setSaveMessage(await problemText(response));
        }
        return false;
      }
      const record = (await response.json()) as Versioned;
      versionRef.current = record.version;
      setVersion(record.version);
      snapshotRef.current = values;
      if (forced) current.onForcedPatchSaved?.();
      setSaveState('saved');
      current.onAutosaved();
      return true;
    } catch (failure) {
      setSaveState('error');
      setSaveMessage(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        scheduleRef.current();
      }
    }
  }, [collectionUrl, itemId]);

  const schedule = useCallback(() => {
    if (!itemId) return;
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    clearTimer();
    setSaveState('pending');
    setSaveMessage(null);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, DEBOUNCE_MS);
  }, [clearTimer, flush, itemId]);
  useEffect(() => {
    scheduleRef.current = schedule;
  }, [schedule]);

  useEffect(() => {
    if (!itemId) return;
    const unsubscribe = argsRef.current.subscribe(() => schedule());
    return () => {
      unsubscribe();
      clearTimer();
    };
  }, [clearTimer, itemId, schedule]);

  // Ask for confirmation if the page is left while a change is not on the server.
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

  /** Flushes a pending change before the editor closes; resolves true when nothing is unsaved. */
  const settle = useCallback(async (): Promise<boolean> => {
    clearTimer();
    if (savingRef.current) return true;
    return flush();
  }, [clearTimer, flush]);

  return { version, saveState, saveMessage, flush, settle, clearTimer };
}

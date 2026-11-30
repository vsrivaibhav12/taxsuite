'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { AutosaveController, type AutosaveSnapshot } from './autosave-controller';
import { problemText } from './workbench';

/**
 * React binding for `AutosaveController`, used by every schedule form. The
 * controller owns the debounce, If-Match, serialisation, 412 and disposal rules;
 * this hook only creates one per record, forwards form changes to it, mirrors its
 * state for rendering and asks the browser to confirm before leaving with an
 * unsaved change. Nothing is written to browser storage.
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
  const [snapshot, setSnapshot] = useState<AutosaveSnapshot>({
    status: 'idle',
    message: null,
    version: args.initialVersion,
  });
  const controllerRef = useRef<AutosaveController<V> | null>(null);
  const argsRef = useRef(args);
  useEffect(() => {
    argsRef.current = args;
  });

  useEffect(() => {
    const initial = argsRef.current.initialValues;
    if (!itemId || initial === null) return;
    setSnapshot({ status: 'idle', message: null, version: argsRef.current.initialVersion });
    const controller = new AutosaveController<V>({
      url: `${collectionUrl}/${itemId}`,
      version: argsRef.current.initialVersion,
      saved: initial,
      getValues: () => argsRef.current.getValues(),
      parse: (values) => argsRef.current.parse(values),
      patchFor: (previous, next) => argsRef.current.patchFor(previous, next),
      forcedPatch: () => argsRef.current.forcedPatch?.() ?? null,
      onForcedPatchSaved: () => argsRef.current.onForcedPatchSaved?.(),
      request: apiFetch,
      readProblem: problemText,
      onChange: setSnapshot,
      onSaved: () => argsRef.current.onAutosaved(),
      messages: {
        conflict: argsRef.current.conflictMessage,
        locked: argsRef.current.lockedMessage,
      },
    });
    controllerRef.current = controller;
    const unsubscribe = argsRef.current.subscribe(() => controller.notifyChange());
    return () => {
      unsubscribe();
      controller.dispose();
      controllerRef.current = null;
    };
  }, [collectionUrl, itemId]);

  // The record was changed elsewhere (Quick Entry, a full schedule edit): adopt its new version so
  // the next keystroke does not send a stale If-Match and trap the cell in a 412. A cell holding an
  // unsaved edit is left alone, so a real conflict is still reported.
  const { initialVersion, initialValues } = args;
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || initialValues === null) return;
    const current = controller.snapshot;
    if (initialVersion <= current.version) return;
    if (['pending', 'saving', 'invalid', 'error'].includes(current.status)) return;
    controller.rebase(initialVersion, initialValues);
  }, [initialVersion, initialValues]);

  // Ask for confirmation if the page is left while a change is not on the server.
  const unsaved = ['pending', 'saving', 'invalid', 'error', 'conflict'].includes(snapshot.status);
  useEffect(() => {
    if (!itemId || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [itemId, unsaved]);

  const flush = useCallback(
    async (): Promise<boolean> => (await controllerRef.current?.flush()) ?? true,
    [],
  );
  /** Flushes before an editor closes; resolves true when it is safe to close. */
  const settle = useCallback(
    async (): Promise<boolean> => (await controllerRef.current?.settle()) ?? true,
    [],
  );

  return {
    version: snapshot.version,
    saveState: snapshot.status,
    saveMessage: snapshot.message,
    flush,
    settle,
  };
}

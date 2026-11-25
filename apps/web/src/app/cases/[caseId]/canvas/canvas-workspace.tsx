'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import {
  anchorSections,
  DRAWER_AVAILABILITY,
  DRAWER_LABELS,
  DRAWER_MODE,
  parseNavCommand,
  sectionTone,
  type DrawerId,
} from '../../../../lib/canvas';
import { loadCanvasData, type CanvasData } from '../../../../lib/canvas-data';
import { applyQuickEntry } from '../../../../lib/quick-entry-apply';
import { CanvasDrawer } from './canvas-drawers';
import { CanvasRail } from './canvas-rail';
import { CanvasSheet } from './canvas-sheet';

const TOP_DRAWERS: DrawerId[] = ['queue', 'ais', 'notices', 'portal', 'review', 'ops'];
const LOCKED = new Set(['APPROVED', 'RETURN_PREPARED', 'FILED', 'CLOSED', 'CANCELLED']);

function initials(name: string | undefined): string {
  const parts = (name ?? '?').trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function CanvasWorkspace({ caseId }: { caseId: string }) {
  const [data, setData] = useState<CanvasData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [stale, setStale] = useState(false);
  const [drawer, setDrawer] = useState<DrawerId | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const commandRef = useRef<HTMLInputElement>(null);
  const lastRunId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadCanvasData(caseId)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError(null);
        // A new run clears the stale marker; a reload with the same runs keeps it.
        const newest = next.runs[0]?.id ?? null;
        if (newest !== lastRunId.current) setStale(false);
        lastRunId.current = newest;
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'Load failed.');
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, reloadKey]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Every schedule save lands here: reload from the server and mark the run stale.
  const onChanged = useCallback(() => {
    setStale(true);
    setToast('Saved. The tax figures are stale until you recompute from Explain.');
    setReloadKey((key) => key + 1);
  }, []);

  const openDrawer = useCallback((id: DrawerId) => {
    if (!DRAWER_AVAILABILITY[id].ready) {
      setHint(`${DRAWER_LABELS[id]}: ${DRAWER_AVAILABILITY[id].reason}`);
      return;
    }
    setHint(null);
    setDrawer((current) => (current === id ? null : id));
  }, []);

  const scrollToSection = useCallback((id: string) => {
    document.getElementById(`sheet-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        commandRef.current?.focus();
      } else if (event.key === '/' && !typing) {
        event.preventDefault();
        commandRef.current?.focus();
      } else if (event.key === 'Escape') {
        setDrawer(null);
        setSwitcherOpen(false);
        setCommand('');
        setHint(null);
      } else if (event.altKey && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        openDrawer('ais');
      } else if (event.altKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        openDrawer('explain');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDrawer]);

  async function runCommand() {
    const parsed = parseNavCommand(command);
    if (parsed.kind === 'drawer') {
      openDrawer(parsed.drawer);
      setCommand('');
    } else if (parsed.kind === 'section') {
      scrollToSection(parsed.sectionId);
      setCommand('');
    } else if (parsed.kind === 'entry' && data) {
      const result = await applyQuickEntry(command, {
        caseId,
        locked: LOCKED.has(data.taxCase.status),
        deductions: data.deductions,
        credits: data.credits,
      });
      if (result.ok) {
        setHint(null);
        setCommand('');
        setStale(true);
        setToast(`${result.message} Tax figures are stale until you recompute from Explain.`);
        setReloadKey((key) => key + 1);
      } else {
        setHint(result.message);
        setReloadKey((key) => key + 1);
      }
    } else if (command.trim()) {
      setHint('Command not recognised. Nothing was changed.');
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST', redirectOnUnauthorized: false });
    } catch {
      // An expired cookie still ends on the sign-in page.
    }
    window.location.assign('/sign-in?loggedOut=1');
  }

  const sections = useMemo(
    () => anchorSections(data?.taxCase.caseSetup?.incomeSourceCategories),
    [data],
  );
  const clientsById = useMemo(
    () => new Map((data?.clients ?? []).map((item) => [item.id, item])),
    [data],
  );

  if (error) {
    return (
      <div className="canvas-shell canvas-center">
        <p role="alert">Case unavailable: {error}</p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="canvas-shell canvas-center">
        <p role="status">Loading the case…</p>
      </div>
    );
  }

  const { taxCase, client, readiness } = data;
  const locked = LOCKED.has(taxCase.status);
  const split = drawer !== null && DRAWER_MODE[drawer] === 'split';
  const wide = drawer !== null && DRAWER_MODE[drawer] === 'wide';
  const badge: Partial<Record<DrawerId, number>> = {
    queue: data.assignedCases.length,
    ais: data.documents.length,
    portal: data.packages.length,
  };

  return (
    <div className="canvas-shell" data-split={split ? 'true' : 'false'}>
      <header className="canvas-bar">
        <div className="canvas-logo" aria-label="SVMD TaxSuite">
          ✓
        </div>
        <strong className="canvas-brand">TaxSuite</strong>
        <div className="canvas-switcher">
          <button
            type="button"
            className="canvas-switcher-btn"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((open) => !open)}
          >
            <span className="canvas-avatar">{initials(client?.displayName)}</span>
            <span className="canvas-switcher-text">
              <strong>{client?.displayName ?? 'Client'}</strong>
              <span className="canvas-mono canvas-faint">
                {client?.panMasked ?? '—'} · {taxCase.itrFormCode ?? 'ITR —'}
              </span>
            </span>
            <span className="canvas-fw">
              {taxCase.periodCode} · {taxCase.framework === 'ACT_2025' ? 'Act 2025' : 'Act 1961'}
            </span>
          </button>
          {switcherOpen ? (
            <ul className="canvas-menu" aria-label="Switch case">
              {data.assignedCases.length === 0 ? (
                <li className="canvas-faint">No other assigned cases.</li>
              ) : null}
              {data.assignedCases.map((candidate) => {
                const owner = clientsById.get(candidate.clientId);
                return (
                  <li key={candidate.id}>
                    <a href={`/cases/${candidate.id}/canvas`}>
                      {owner?.displayName ?? 'Client'}{' '}
                      <span className="canvas-mono">{owner?.panMasked ?? '—'}</span>{' '}
                      <span className="canvas-faint">
                        {candidate.periodCode} ·{' '}
                        {candidate.framework === 'ACT_2025' ? 'Act 2025' : 'Act 1961'}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div className="canvas-search">
          <span aria-hidden="true">⌕</span>
          <input
            ref={commandRef}
            id="quick-cmd-input"
            className="canvas-cmd"
            value={command}
            placeholder='Jump or enter: "portal", "salary", "80d 25k", "adv 25000"'
            aria-label="Quick entry and jump"
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runCommand();
            }}
          />
          <kbd>/</kbd>
        </div>
        <nav className="canvas-drawers" aria-label="Drawers">
          {TOP_DRAWERS.map((id) => {
            const available = DRAWER_AVAILABILITY[id];
            const count = badge[id];
            return (
              <button
                key={id}
                type="button"
                className="canvas-drawer-btn"
                aria-pressed={drawer === id}
                aria-disabled={!available.ready}
                title={available.ready ? DRAWER_LABELS[id] : available.reason}
                onClick={() => openDrawer(id)}
              >
                {DRAWER_LABELS[id]}
                {count ? <span className="canvas-count">{count}</span> : null}
              </button>
            );
          })}
          <button
            type="button"
            className="canvas-drawer-btn"
            aria-pressed={drawer === 'explain'}
            onClick={() => openDrawer('explain')}
          >
            Explain
          </button>
        </nav>
        <button
          type="button"
          className="canvas-drawer-btn"
          onClick={() => void signOut()}
          disabled={signingOut}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </header>

      <div className="canvas-body">
        <nav className="canvas-anchor" aria-label="Return sections" data-collapsed={split}>
          <p className="canvas-eyebrow">Sections</p>
          <p className="canvas-faint canvas-small">
            Readiness: {readiness ? readiness.overall.replaceAll('_', ' ').toLowerCase() : '—'}
          </p>
          <ul>
            {sections.map((section) => {
              const tone = sectionTone(section.id, readiness?.items);
              return (
                <li key={section.id}>
                  <button type="button" onClick={() => scrollToSection(section.id)}>
                    {section.head ? (
                      <i className={`canvas-dot canvas-dot-${section.head}`} />
                    ) : null}
                    <span>{section.label}</span>
                    <i className="canvas-status" data-tone={tone ?? 'none'} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="canvas-faint canvas-small">
            Heads come from the recorded case setup. Adding a head is a case-setup change.
          </p>
        </nav>

        <CanvasSheet
          data={data}
          sections={sections}
          locked={locked}
          hint={hint}
          onChanged={onChanged}
          onProfileSaved={(profile, etag) =>
            setData((current) => (current ? { ...current, profile, profileEtag: etag } : current))
          }
          onOpenDock={() => openDrawer('ais')}
        />

        {split && drawer ? (
          <aside className="canvas-dock" aria-label={DRAWER_LABELS[drawer]}>
            <CanvasDrawer
              id={drawer}
              data={data}
              locked={locked}
              onClose={() => setDrawer(null)}
              onChanged={onChanged}
            />
          </aside>
        ) : null}

        <CanvasRail
          taxCase={taxCase}
          runs={data.runs}
          readiness={readiness}
          stale={stale}
          onExplain={() => openDrawer('explain')}
        />
      </div>

      {wide && drawer ? (
        <div className="canvas-overlay" role="dialog" aria-label={DRAWER_LABELS[drawer]}>
          <CanvasDrawer
            id={drawer}
            data={data}
            locked={locked}
            onClose={() => setDrawer(null)}
            onChanged={onChanged}
          />
        </div>
      ) : null}

      {toast ? (
        <p className="canvas-toast" role="status">
          {toast}
        </p>
      ) : null}
    </div>
  );
}

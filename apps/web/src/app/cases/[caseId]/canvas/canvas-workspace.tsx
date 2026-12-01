'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import { loadSession } from '../../../../lib/session-cache';
import {
  addableHeads,
  anchorSections,
  CONDITIONAL_HEAD_LABELS,
  DRAWER_AVAILABILITY,
  DRAWER_LABELS,
  DRAWER_MODE,
  parseNavCommand,
  sectionTone,
  type DrawerId,
  type IncomeHead,
} from '../../../../lib/canvas';
import { loadCanvasData, type CanvasData } from '../../../../lib/canvas-data';
import { previewCommand } from '../../../../lib/command-preview';
import { memberName } from '../../../../lib/case-intake';
import { applyQuickEntry } from '../../../../lib/quick-entry-apply';
import { nextInQueue, reviewQueue } from '../../../../lib/triage';
import { problemText } from '../../../../lib/workbench';
import { CanvasCaseAdvance } from './canvas-case-advance';
import { CanvasDrawer } from './canvas-drawers';
import { CanvasRail } from './canvas-rail';
import { CanvasSession } from './canvas-session';
import { CanvasSheet } from './canvas-sheet';
import { CanvasVerifyViewer } from './canvas-verify-viewer';
import { SourceLookupContext } from './verify-context';
import { VERIFY_OPEN_EVENT, type SourceLocation } from '../../../../lib/verify-source';

const TOP_DRAWERS: DrawerId[] = ['ais', 'portal', 'review', 'queue', 'notices', 'books', 'ops'];
const SHORT_DRAWER_LABELS: Readonly<Record<DrawerId, string>> = Object.freeze({
  ais: 'Evidence',
  portal: 'Portal',
  review: 'Review',
  queue: 'Queue',
  notices: 'Notices',
  ops: 'Ops',
  explain: 'Explain',
  books: 'Books',
});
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
  // Verify Mode pins a client document beside the live sheet. `nonce` lets the same place be asked twice.
  const [verify, setVerify] = useState<{
    on: boolean;
    location: SourceLocation | null;
    nonce: number;
  }>({ on: false, location: null, nonce: 0 });
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadSession().then((value) => {
      if (!cancelled && value) setUserId(value.userId);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [command, setCommand] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [exceptionsOnly, setExceptionsOnly] = useState(false);
  const [altRegime, setAltRegime] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [addingHead, setAddingHead] = useState(false);
  const commandRef = useRef<HTMLInputElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);
  const lastRunId = useRef<string | null>(null);
  const dataRef = useRef<CanvasData | null>(null);
  // Set by a schedule save so the next reload skips the lists a save cannot change.
  const lightReload = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const previous = dataRef.current;
    const reusable =
      lightReload.current &&
      previous !== null &&
      previous.taxCase.id === caseId &&
      !previous.failed.some((label) =>
        ['Assigned cases', 'Clients', 'Firm members'].includes(label),
      );
    lightReload.current = false;
    void loadCanvasData(caseId, reusable ? previous : undefined)
      .then((next) => {
        if (cancelled) return;
        dataRef.current = next;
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
    lightReload.current = true;
    setStale(true);
    setToast('Saved. The tax figures are stale until you recompute from Explain.');
    setReloadKey((key) => key + 1);
  }, []);

  const openDrawer = useCallback((id: DrawerId, toggle = true) => {
    if (!DRAWER_AVAILABILITY[id].ready) {
      setHint(`${DRAWER_LABELS[id]}: ${DRAWER_AVAILABILITY[id].reason}`);
      return;
    }
    setHint(null);
    // The AIS dock and Verify Mode both take the space beside the sheet; only one at a time.
    if (DRAWER_MODE[id] === 'split') setVerify((current) => ({ ...current, on: false }));
    setDrawer((current) => (toggle && current === id ? null : id));
  }, []);

  const toggleVerify = useCallback(() => {
    setVerify((current) => ({ ...current, on: !current.on, location: null }));
    setDrawer((current) => (current && DRAWER_MODE[current] === 'split' ? null : current));
  }, []);

  const showDrawer = useCallback((id: DrawerId) => openDrawer(id, false), [openDrawer]);

  // `?drawer=ais` (or review, explain, portal, queue, notices, ops) deep-links straight to a drawer.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!data || deepLinked.current) return;
    deepLinked.current = true;
    const wanted = new URLSearchParams(window.location.search).get('drawer');
    if (wanted && wanted in DRAWER_LABELS) showDrawer(wanted as DrawerId);
  }, [data, showDrawer]);

  const scrollToSection = useCallback((id: string) => {
    document.getElementById(`sheet-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  /**
   * Scrolls to and focuses a sheet address: an input with a matching `data-field`
   * (for example `deduction.SEC_80D.claimedAmount`) or a whole card (`section:<id>`).
   * The slide-over closes first; the target gets a short highlight. Returns false when
   * nothing on the sheet carries that address, so callers can say so.
   */
  const focusField = useCallback((key: string): boolean => {
    const target = key.startsWith('section:')
      ? document.getElementById(`sheet-${key.slice('section:'.length)}`)
      : document.querySelector<HTMLElement>(`[data-field="${CSS.escape(key)}"]`);
    if (!target) return false;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (target instanceof HTMLInputElement) target.focus({ preventScroll: true });
    target.classList.add('flash-highlight');
    window.setTimeout(() => target.classList.remove('flash-highlight'), 900);
    return true;
  }, []);
  const pendingFocus = useRef<string | null>(null);

  // After a quick-entry reload, flash the cell that was written.
  useEffect(() => {
    if (!data || !pendingFocus.current) return;
    const key = pendingFocus.current;
    pendingFocus.current = null;
    window.setTimeout(() => focusField(key), 100);
  }, [data, focusField]);

  useEffect(() => {
    if (!data) return;
    const scrollFromHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#sheet-')) {
        scrollToSection(hash.slice('#sheet-'.length));
      }
    };
    scrollFromHash();
    window.addEventListener('hashchange', scrollFromHash);
    return () => window.removeEventListener('hashchange', scrollFromHash);
  }, [data, scrollToSection]);

  useEffect(() => {
    if (!switcherOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    }
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [switcherOpen]);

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
      } else if (event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setExceptionsOnly((current) => !current);
      } else if (event.altKey && event.key.toLowerCase() === 'r') {
        // Flips the live figures to the other regime. It never changes the recorded election.
        event.preventDefault();
        setAltRegime((current) => !current);
      } else if (event.altKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        openDrawer('explain');
      } else if (event.altKey && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        toggleVerify();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDrawer, toggleVerify]);

  // A source tag asks to open its document at the recorded place.
  useEffect(() => {
    function onVerify(event: Event) {
      const location = (event as CustomEvent<SourceLocation>).detail;
      if (!location?.documentId) return;
      setVerify((current) => ({ on: true, location, nonce: current.nonce + 1 }));
      setDrawer((current) => (current && DRAWER_MODE[current] === 'split' ? null : current));
    }
    window.addEventListener(VERIFY_OPEN_EVENT, onVerify);
    return () => window.removeEventListener(VERIFY_OPEN_EVENT, onVerify);
  }, []);

  // A source tag on a figure can ask for a drawer (for example the documents) to be opened.
  useEffect(() => {
    function onOpen(event: Event) {
      const drawerId = (event as CustomEvent<string>).detail;
      if (drawerId === 'ais') openDrawer('ais');
    }
    window.addEventListener('taxsuite:open-drawer', onOpen);
    return () => window.removeEventListener('taxsuite:open-drawer', onOpen);
  }, [openDrawer]);

  async function runCommand() {
    const parsed = parseNavCommand(command);
    if (parsed.kind === 'drawer') {
      showDrawer(parsed.drawer);
      setCommand('');
    } else if (parsed.kind === 'section') {
      scrollToSection(parsed.sectionId);
      setCommand('');
    } else if (parsed.kind === 'entry' && data) {
      const result = await applyQuickEntry(command, {
        caseId,
        framework: data.taxCase.framework,
        locked: LOCKED.has(data.taxCase.status),
        deductions: data.deductions,
        credits: data.credits,
        income: data.income,
      });
      if (result.ok) {
        setHint(null);
        setCommand('');
        setStale(true);
        pendingFocus.current = result.fieldKey ?? null;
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

  async function addHead(head: IncomeHead) {
    if (!data || locked || addingHead) return;
    setAddingHead(true);
    try {
      const current = data.taxCase.caseSetup?.incomeSourceCategories ?? [];
      const response = await apiFetch(`/api/v1/tax-cases/${caseId}/case-setup`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...(data.taxCaseEtag ? { 'if-match': data.taxCaseEtag } : {}),
        },
        body: JSON.stringify({
          schemaVersion: 1,
          incomeSourceCategories: [...new Set([...current, head])],
        }),
      });
      if (!response.ok) {
        setHint(
          response.status === 412
            ? 'The case changed since it loaded. Retry the add.'
            : response.status === 409
              ? 'This case is locked; case setup cannot change.'
              : await problemText(response),
        );
        return;
      }
      setHint(null);
      setToast(`${CONDITIONAL_HEAD_LABELS[head]} added to the case setup.`);
      setReloadKey((key) => key + 1);
    } catch (failure) {
      setHint(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setAddingHead(false);
    }
  }

  // A raw user id is never shown: if the member list could not be read, say only that someone is assigned.
  const teamName = (userId: string | null | undefined) =>
    data && data.members.length > 0
      ? memberName(data.members, userId ?? null)
      : userId
        ? 'Assigned'
        : 'Unassigned';

  const commandPreview = previewCommand(command, data?.taxCase.framework);

  const sections = useMemo(() => {
    const heads = data?.taxCase.caseSetup?.incomeSourceCategories;
    // Loss balances apply across heads: show the card when any is recorded or a head that can
    // produce a loss is enabled.
    const showLosses =
      (data?.losses.length ?? 0) > 0 ||
      Boolean(heads?.some((head) => head === 'CAPITAL_GAINS' || head === 'HOUSE_PROPERTY'));
    return anchorSections(heads, { showLosses });
  }, [data]);
  const clientsById = useMemo(
    () => new Map((data?.clients ?? []).map((item) => [item.id, item])),
    [data],
  );

  if (error) {
    return (
      <main id="main-content" className="canvas-shell canvas-center">
        <h1>Case unavailable</h1>
        <p role="alert">{error}</p>
        <a href="/">← Work dashboard</a>
      </main>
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
  // Cases a reviewer could open next; never one the user prepared (maker-checker).
  const queue = reviewQueue(data.assignedCases, userId);
  const nextReview = nextInQueue(queue, taxCase.id);
  const locked = LOCKED.has(taxCase.status);
  const split = drawer !== null && DRAWER_MODE[drawer] === 'split';
  const wide = drawer !== null && DRAWER_MODE[drawer] === 'wide';
  const badge: Partial<Record<DrawerId, number>> = {
    queue: data.assignedCases.length,
    ais: data.documents.length,
    portal: data.packages.length,
  };

  return (
    <div
      className="canvas-shell"
      data-split={split ? 'true' : 'false'}
      data-verify={verify.on ? 'true' : 'false'}
    >
      <header className="canvas-bar">
        <div className="canvas-logo" aria-label="SVMD TaxSuite">
          ✓
        </div>
        <strong className="canvas-brand">TaxSuite</strong>
        <div className="canvas-switcher" ref={switcherRef}>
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
              {nextReview ? (
                <li>
                  <a href={`/cases/${nextReview.id}/canvas`} data-testid="next-review">
                    Next in review queue ({queue.length}) →
                  </a>
                </li>
              ) : null}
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
          {commandPreview ? (
            <p
              className={`canvas-preview canvas-preview-${commandPreview.tone}`}
              role="status"
              data-testid="command-preview"
            >
              {commandPreview.text}
            </p>
          ) : null}
        </div>
        <CanvasCaseAdvance
          caseId={taxCase.id}
          status={taxCase.status}
          etag={data.taxCaseEtag}
          submission={data.readiness?.submission ?? null}
          onAdvanced={() => {
            setToast(null);
            setReloadKey((key) => key + 1);
          }}
          onShowBlockers={() => showDrawer('review')}
        />
        <button
          type="button"
          className="canvas-drawer-btn canvas-verify-toggle"
          aria-pressed={verify.on}
          title="Pin a client document beside the sheet (Alt+V)"
          onClick={toggleVerify}
        >
          Verify
        </button>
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
                aria-label={DRAWER_LABELS[id]}
                title={available.ready ? DRAWER_LABELS[id] : available.reason}
                onClick={() => openDrawer(id)}
              >
                <span aria-hidden="true">{SHORT_DRAWER_LABELS[id]}</span>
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
        <CanvasSession />
      </header>

      <SourceLookupContext.Provider value={{ taxFacts: data.facts }}>
        <div className="canvas-body">
          {verify.on ? (
            <CanvasVerifyViewer
              documents={data.documents}
              target={{ location: verify.location, nonce: verify.nonce }}
              onClose={toggleVerify}
            />
          ) : null}
          <nav className="canvas-anchor" aria-label="Return sections" data-collapsed={split}>
            <p className="canvas-eyebrow">Sections</p>
            <p className="canvas-faint canvas-small">
              Readiness: {readiness ? readiness.overall.replaceAll('_', ' ').toLowerCase() : '—'}
            </p>
            <button
              type="button"
              className="canvas-toggle"
              aria-pressed={exceptionsOnly}
              title="Show only sections that need attention (Alt+F)"
              onClick={() => setExceptionsOnly((current) => !current)}
            >
              Review only <span>{exceptionsOnly ? 'ON' : 'OFF'}</span>
            </button>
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
            <dl className="canvas-team" aria-label="Case team">
              <div>
                <dt>Preparer</dt>
                <dd>{teamName(taxCase.assignedPreparerId)}</dd>
              </div>
              <div>
                <dt>Reviewer</dt>
                <dd>{teamName(taxCase.assignedReviewerId)}</dd>
              </div>
            </dl>
            <p className="canvas-faint canvas-small">
              Heads come from the recorded case setup. Adding a head is a case-setup change.
            </p>
            {addableHeads(data.taxCase.caseSetup?.incomeSourceCategories).length > 0 ? (
              <div className="canvas-addheads">
                {addableHeads(data.taxCase.caseSetup?.incomeSourceCategories).map((head) => (
                  <button
                    key={head}
                    type="button"
                    className="canvas-drawer-btn"
                    disabled={locked || addingHead}
                    onClick={() => void addHead(head)}
                  >
                    + {CONDITIONAL_HEAD_LABELS[head]}
                  </button>
                ))}
              </div>
            ) : null}
          </nav>

          <CanvasSheet
            data={data}
            stale={stale}
            altRegime={altRegime}
            sections={sections}
            locked={locked}
            hint={hint}
            exceptionsOnly={exceptionsOnly}
            onChanged={onChanged}
            onProfileSaved={(profile, etag) =>
              setData((current) => (current ? { ...current, profile, profileEtag: etag } : current))
            }
            onOpenDock={() => showDrawer('ais')}
            onOpenExplain={() => showDrawer('explain')}
          />

          {split && drawer ? (
            <aside className="canvas-dock" aria-label={DRAWER_LABELS[drawer]}>
              <CanvasDrawer
                id={drawer}
                data={data}
                locked={locked}
                onClose={() => setDrawer(null)}
                onChanged={onChanged}
                onCaseAdvanced={() => {
                  setToast(null);
                  setReloadKey((key) => key + 1);
                }}
                onOpenDrawer={showDrawer}
                onJumpToSection={scrollToSection}
                onFocusField={(key) => {
                  if (!focusField(key)) setHint('No sheet field carries that address.');
                }}
              />
            </aside>
          ) : null}

          <CanvasRail
            taxCase={taxCase}
            runs={data.runs}
            readiness={readiness}
            stale={stale}
            packages={data.packages}
            data={data}
            onExplain={() => showDrawer('explain')}
            onNavigate={(target) => {
              if (target.kind === 'drawer') {
                showDrawer(target.drawer);
                return;
              }
              setDrawer(null);
              focusField(`section:${target.sectionId}`);
            }}
          />
        </div>
      </SourceLookupContext.Provider>

      {wide && drawer ? (
        <div
          className="canvas-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={DRAWER_LABELS[drawer]}
        >
          <CanvasDrawer
            id={drawer}
            data={data}
            locked={locked}
            onClose={() => setDrawer(null)}
            onChanged={onChanged}
            onCaseAdvanced={() => {
              setToast(null);
              setReloadKey((key) => key + 1);
            }}
            onOpenDrawer={showDrawer}
            onJumpToSection={scrollToSection}
            onFocusField={(key) => {
              if (!focusField(key)) setHint('No sheet field carries that address.');
            }}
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

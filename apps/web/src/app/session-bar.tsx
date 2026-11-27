'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { safeReturnTo } from '../lib/return-to';
import { sessionViewState, type SessionDescriptor } from '../lib/session-state';
import { canCreateCase } from '../lib/case-intake';

interface SessionInfo extends SessionDescriptor {
  roles: string[];
}

type LoadState = 'checking' | 'loaded';

const CONTROL_ROLES = ['ADMIN', 'PARTNER', 'REVIEWER', 'TAX_PREPARER'];

function initials(roles: string[]): string {
  const first = roles[0]?.replace(/[^A-Z]/gi, '') ?? 'U';
  return first.slice(0, 2).toUpperCase();
}

/**
 * Unified application chrome and the only sign-out control. The canvas keeps its
 * own case chrome, so this shell is hidden there by CSS.
 */
export function SessionBar() {
  const [path, setPath] = useState('');
  const [loadState, setLoadState] = useState<LoadState>('checking');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setPath(`${window.location.pathname}${window.location.search}`);
    let cancelled = false;
    void apiFetch('/api/v1/auth/me', { redirectOnUnauthorized: false })
      .then(async (response) => {
        if (cancelled) return;
        setSession(response.ok ? ((await response.json()) as SessionInfo) : null);
        setLoadState('loaded');
      })
      .catch(() => {
        if (!cancelled) {
          setSession(null);
          setLoadState('loaded');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!path || path.startsWith('/sign-in') || loadState === 'checking') return null;

  async function signOut() {
    setSigningOut(true);
    try {
      await apiFetch('/api/v1/auth/logout', {
        method: 'POST',
        redirectOnUnauthorized: false,
      });
    } catch {
      // An expired cookie still ends up on the sign-in page.
    }
    window.location.assign('/sign-in?loggedOut=1');
  }

  if (!session) {
    return (
      <nav className="app-topbar session-bar" aria-label="Session">
        <a className="app-brand" href="/">
          <span className="app-logo" aria-hidden="true">
            S
          </span>
          <span>TaxSuite</span>
        </a>
        <span className="app-topbar-spacer" />
        <a
          className="primary button-link"
          href={`/sign-in?returnTo=${encodeURIComponent(safeReturnTo(path))}`}
        >
          Sign in
        </a>
      </nav>
    );
  }

  const mfaRequired = sessionViewState(session) === 'mfa_required';
  const canOpenControl = session.roles.some((role) => CONTROL_ROLES.includes(role));
  const showNewCase = canCreateCase(session.roles) && !path.startsWith('/cases/new');

  return (
    <>
      <nav className="app-topbar session-bar" aria-label="Session">
        <a className="app-brand" href="/">
          <span className="app-logo" aria-hidden="true">
            S
          </span>
          <span>TaxSuite</span>
        </a>
        <span className="app-nav-group">
          <a className="app-nav-link" href="/">
            Work
          </a>
          {canOpenControl ? (
            <a className="app-nav-link" href="/control">
              Control plane
            </a>
          ) : null}
        </span>
        <span className="app-topbar-spacer" />
        <span
          className={mfaRequired ? 'app-session-status app-session-warning' : 'app-session-status'}
          role={mfaRequired ? 'status' : undefined}
          title={
            mfaRequired
              ? 'Restricted actions stay blocked until this session satisfies multi-factor authentication.'
              : undefined
          }
        >
          {mfaRequired ? 'MFA required · ' : ''}
          {session.roles.join(', ')}
        </span>
        <span className="app-avatar" title={session.roles.join(', ')}>
          {initials(session.roles)}
        </span>
        {showNewCase ? (
          <a className="primary button-link" href="/cases/new">
            + New tax case
          </a>
        ) : null}
        <button
          className="secondary"
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </nav>
      {mfaRequired ? (
        <p className="app-mfa-banner" role="status">
          Multi-factor authentication is required for this role. Restricted actions remain blocked
          for this session.
        </p>
      ) : null}
    </>
  );
}

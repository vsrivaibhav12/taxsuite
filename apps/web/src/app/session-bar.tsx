'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { safeReturnTo } from '../lib/return-to';
import { sessionViewState, type SessionDescriptor } from '../lib/session-state';

interface SessionInfo extends SessionDescriptor {
  roles: string[];
}

type LoadState = 'checking' | 'loaded';

/**
 * Session indicator and the only sign-out control. It never renders on the
 * sign-in page, and it keeps the current path as the post-login destination.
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
        if (response.ok) {
          setSession((await response.json()) as SessionInfo);
        } else {
          setSession(null);
        }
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
      <nav className="session-bar" aria-label="Session">
        <a href={`/sign-in?returnTo=${encodeURIComponent(safeReturnTo(path))}`}>Sign in</a>
      </nav>
    );
  }

  if (sessionViewState(session) === 'mfa_required') {
    return (
      <nav className="session-bar session-bar-warning" aria-label="Session">
        <span role="status">
          MFA required — signed in as {session.roles.join(', ')}. Restricted actions stay blocked
          until this session satisfies multi-factor authentication.
        </span>
        <button className="link" type="button" onClick={() => void signOut()} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </nav>
    );
  }

  return (
    <nav className="session-bar" aria-label="Session">
      <span>
        Signed in as {session.roles.join(', ')}
        {session.mfaRequired ? ' · MFA' : ''}
      </span>
      {session.roles.some((role) =>
        ['ADMIN', 'PARTNER', 'REVIEWER', 'TAX_PREPARER'].includes(role),
      ) ? (
        <a href="/control">Control plane</a>
      ) : null}
      <button className="link" type="button" onClick={() => void signOut()} disabled={signingOut}>
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </nav>
  );
}

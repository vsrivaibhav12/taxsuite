'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { safeReturnTo } from '../lib/return-to';

interface SessionInfo {
  roles: string[];
  mfaSatisfied: boolean;
}

type SessionState = 'checking' | 'anonymous' | 'authenticated';

/**
 * Session indicator and the only sign-out control. It never renders on the
 * sign-in page, and it keeps the current path as the post-login destination.
 */
export function SessionBar() {
  const [path, setPath] = useState('');
  const [state, setState] = useState<SessionState>('checking');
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
          setState('authenticated');
        } else {
          setState('anonymous');
        }
      })
      .catch(() => {
        if (!cancelled) setState('anonymous');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!path || path.startsWith('/sign-in') || state === 'checking') return null;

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

  if (state === 'anonymous' || !session) {
    return (
      <nav className="session-bar" aria-label="Session">
        <a href={`/sign-in?returnTo=${encodeURIComponent(safeReturnTo(path))}`}>Sign in</a>
      </nav>
    );
  }

  return (
    <nav className="session-bar" aria-label="Session">
      <span>
        Signed in as {session.roles.join(', ')}
        {session.mfaSatisfied ? ' · MFA' : ' · MFA not satisfied'}
      </span>
      <button className="link" type="button" onClick={() => void signOut()} disabled={signingOut}>
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </nav>
  );
}

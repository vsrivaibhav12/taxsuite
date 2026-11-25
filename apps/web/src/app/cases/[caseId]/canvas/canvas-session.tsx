'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../lib/api';
import { sessionViewState, type SessionDescriptor } from '../../../../lib/session-state';

interface SessionInfo extends SessionDescriptor {
  roles: string[];
}

const CONTROL_ROLES = ['ADMIN', 'PARTNER', 'REVIEWER', 'TAX_PREPARER'];

/**
 * Session block of the command bar. The canvas hides the global session bar, so
 * everything that bar carries moves here: roles, the MFA-required warning (a
 * reviewer without MFA must be able to see why approvals are blocked), the
 * control-plane link and sign out.
 */
export function CanvasSession() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void apiFetch('/api/v1/auth/me', { redirectOnUnauthorized: false })
      .then(async (response) => {
        if (!cancelled && response.ok) setSession((await response.json()) as SessionInfo);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST', redirectOnUnauthorized: false });
    } catch {
      // An expired cookie still ends on the sign-in page.
    }
    window.location.assign('/sign-in?loggedOut=1');
  }

  const mfaBlocked = session ? sessionViewState(session) === 'mfa_required' : false;

  return (
    <div className="canvas-session">
      {session ? (
        <span
          className={mfaBlocked ? 'canvas-warn' : 'canvas-faint canvas-small'}
          role={mfaBlocked ? 'alert' : undefined}
          title={
            mfaBlocked
              ? 'Multi-factor authentication is required for this role. Restricted actions stay blocked until this session satisfies it.'
              : undefined
          }
        >
          {mfaBlocked ? 'MFA required · ' : ''}
          {session.roles.join(', ')}
        </span>
      ) : null}
      {session?.roles.some((role) => CONTROL_ROLES.includes(role)) ? (
        <a href="/control" className="canvas-small">
          Control plane
        </a>
      ) : null}
      <button
        type="button"
        className="canvas-drawer-btn"
        onClick={() => void signOut()}
        disabled={signingOut}
      >
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}

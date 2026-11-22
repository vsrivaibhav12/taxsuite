export interface SessionDescriptor {
  roles: string[];
  mfaSatisfied: boolean;
  mfaRequired: boolean;
}

export type SessionViewState = 'authenticated' | 'mfa_required';

/**
 * The server decides which roles need MFA; the client only decides how to
 * present that decision. A pending-MFA session is never treated as anonymous
 * and never as fully authorised.
 */
export function sessionViewState(session: SessionDescriptor): SessionViewState {
  return session.mfaRequired && !session.mfaSatisfied ? 'mfa_required' : 'authenticated';
}

import { describe, expect, it } from 'vitest';
import { sessionViewState } from './session-state';

describe('sessionViewState', () => {
  it('treats a session with satisfied MFA as authenticated', () => {
    expect(
      sessionViewState({ roles: ['TAX_PREPARER'], mfaSatisfied: true, mfaRequired: false }),
    ).toBe('authenticated');
  });

  it('keeps a role that does not require MFA authenticated', () => {
    expect(sessionViewState({ roles: ['AUDITOR'], mfaSatisfied: false, mfaRequired: false })).toBe(
      'authenticated',
    );
  });

  it('reports a reviewer session without a second factor as MFA required', () => {
    expect(sessionViewState({ roles: ['REVIEWER'], mfaSatisfied: false, mfaRequired: true })).toBe(
      'mfa_required',
    );
  });
});

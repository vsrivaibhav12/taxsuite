import { describe, expect, it } from 'vitest';
import {
  AuthUnavailableError,
  UnconfiguredAuthProvider,
  hasRole,
  type AuthenticatedPrincipal,
} from './principal';

const principal: AuthenticatedPrincipal = {
  userId: '11111111-1111-4111-8111-111111111111',
  firmId: '22222222-2222-4222-8222-222222222222',
  roles: ['TAX_PREPARER', 'REVIEWER'],
};

describe('authentication boundary', () => {
  it('fails closed when no provider has been selected', async () => {
    const provider = new UnconfiguredAuthProvider();
    expect(provider.providerName).toBe('unconfigured');
    await expect(provider.authenticate({ token: 'anything' })).rejects.toBeInstanceOf(
      AuthUnavailableError,
    );
  });

  it('reports role membership', () => {
    expect(hasRole(principal, 'TAX_PREPARER')).toBe(true);
    expect(hasRole(principal, 'ADMIN')).toBe(false);
  });
});

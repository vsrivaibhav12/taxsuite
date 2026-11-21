import type { UUID } from '@taxsuite/domain';

/** Mirrors firm_memberships.role_code in database/001_initial_schema.sql. */
export type RoleCode = 'ADMIN' | 'PARTNER' | 'TAX_PREPARER' | 'REVIEWER' | 'AUDITOR' | 'READ_ONLY';

export interface AuthenticatedPrincipal {
  userId: UUID;
  firmId: UUID;
  roles: readonly RoleCode[];
  displayName?: string;
  /** External identity-provider subject. Never used for authorization by itself. */
  idpSubject?: string;
  /** True only when the provider returned accepted MFA evidence (ADR-022). */
  mfaSatisfied?: boolean;
}

export interface AuthCredentials {
  /** Opaque bearer token from the chosen identity provider. Never logged or stored. */
  token: string;
}

/**
 * Provider-independent boundary. Keycloak/OIDC is the selected provider
 * (ADR-021); no Keycloak type crosses this interface.
 */
export interface AuthProvider {
  readonly providerName: string;
  authenticate(credentials: AuthCredentials): Promise<AuthenticatedPrincipal | null>;
}

export class AuthUnavailableError extends Error {
  constructor(message = 'No authentication provider has been configured') {
    super(message);
    this.name = 'AuthUnavailableError';
  }
}

/** Fails closed until the owner selects a provider. */
export class UnconfiguredAuthProvider implements AuthProvider {
  readonly providerName = 'unconfigured';

  async authenticate(_credentials: AuthCredentials): Promise<AuthenticatedPrincipal | null> {
    throw new AuthUnavailableError();
  }
}

export function hasRole(principal: AuthenticatedPrincipal, role: RoleCode): boolean {
  return principal.roles.includes(role);
}

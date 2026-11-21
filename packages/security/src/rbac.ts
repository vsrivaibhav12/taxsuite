import type { AuthenticatedPrincipal, RoleCode } from './principal';

export type Permission =
  | 'client:read'
  | 'client:write'
  | 'case:read'
  | 'case:write'
  | 'document:read'
  | 'document:write'
  | 'fact:confirm'
  | 'calculation:run'
  | 'package:approve'
  | 'package:download'
  | 'filing:record'
  | 'audit:read'
  | 'admin:manage';

const READ_ONLY: readonly Permission[] = Object.freeze([
  'client:read',
  'case:read',
  'document:read',
  'audit:read',
]);

const PREPARER: readonly Permission[] = Object.freeze([
  ...READ_ONLY,
  'client:write',
  'case:write',
  'document:write',
  'fact:confirm',
  'calculation:run',
  'package:download',
]);

const REVIEWER: readonly Permission[] = Object.freeze([
  ...READ_ONLY,
  'fact:confirm',
  'package:approve',
  'package:download',
  'filing:record',
]);

/**
 * ADMIN deliberately excludes `package:approve` (ADR-024): administrative
 * privilege must not confer return-approval authority. An administrator who
 * must approve also needs an explicit REVIEWER or PARTNER membership.
 */
const ADMIN: readonly Permission[] = Object.freeze([
  ...new Set<Permission>([...PREPARER, 'admin:manage']),
]);

const PARTNER: readonly Permission[] = Object.freeze([
  ...new Set<Permission>([...PREPARER, ...REVIEWER, 'admin:manage']),
]);

/** Owner-approved matrix (ADR-021–ADR-026). */
export const ROLE_PERMISSIONS: Readonly<Record<RoleCode, readonly Permission[]>> = Object.freeze({
  READ_ONLY,
  AUDITOR: READ_ONLY,
  TAX_PREPARER: PREPARER,
  REVIEWER,
  PARTNER,
  ADMIN,
});

/**
 * MFA is mandatory for administrators and for every role that can approve a
 * return. "APPROVER" is not a separate role code: it denotes REVIEWER or
 * PARTNER, the roles that hold `package:approve` (ADR-022).
 */
export const MFA_REQUIRED_ROLES: readonly RoleCode[] = Object.freeze([
  'ADMIN',
  'REVIEWER',
  'PARTNER',
]);

export function requiresMfa(roles: readonly RoleCode[]): boolean {
  return roles.some((role) => MFA_REQUIRED_ROLES.includes(role));
}

export class AuthorizationError extends Error {
  constructor(
    readonly code: 'INSUFFICIENT_ROLE',
    message: string,
  ) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

export function can(principal: AuthenticatedPrincipal, permission: Permission): boolean {
  return principal.roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}

export function assertAuthorized(principal: AuthenticatedPrincipal, permission: Permission): void {
  if (!can(principal, permission)) {
    throw new AuthorizationError(
      'INSUFFICIENT_ROLE',
      `Role(s) ${principal.roles.join(', ') || '(none)'} cannot perform ${permission}`,
    );
  }
}

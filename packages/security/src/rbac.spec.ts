import { describe, expect, it } from 'vitest';
import type { AuthenticatedPrincipal, RoleCode } from './principal';
import {
  AuthorizationError,
  MFA_REQUIRED_ROLES,
  ROLE_PERMISSIONS,
  assertAuthorized,
  can,
  requiresMfa,
} from './rbac';

function principalWith(...roles: RoleCode[]): AuthenticatedPrincipal {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    firmId: '22222222-2222-4222-8222-222222222222',
    roles,
  };
}

describe('role permission matrix', () => {
  it('lets a preparer work on cases but not approve packages', () => {
    const preparer = principalWith('TAX_PREPARER');
    expect(can(preparer, 'client:write')).toBe(true);
    expect(can(preparer, 'calculation:run')).toBe(true);
    expect(can(preparer, 'package:approve')).toBe(false);
    expect(can(preparer, 'admin:manage')).toBe(false);
  });

  it('lets a reviewer approve but not edit client data', () => {
    const reviewer = principalWith('REVIEWER');
    expect(can(reviewer, 'package:approve')).toBe(true);
    expect(can(reviewer, 'filing:record')).toBe(true);
    expect(can(reviewer, 'client:write')).toBe(false);
    expect(can(reviewer, 'document:write')).toBe(false);
  });

  it('keeps auditor and read-only roles read-only', () => {
    for (const role of ['AUDITOR', 'READ_ONLY'] as const) {
      expect(can(principalWith(role), 'audit:read')).toBe(true);
      expect(can(principalWith(role), 'case:write')).toBe(false);
      expect(can(principalWith(role), 'package:approve')).toBe(false);
    }
  });

  it('grants administration only to partner and admin', () => {
    expect(can(principalWith('PARTNER'), 'admin:manage')).toBe(true);
    expect(can(principalWith('ADMIN'), 'admin:manage')).toBe(true);
    expect(can(principalWith('TAX_PREPARER'), 'admin:manage')).toBe(false);
  });

  it('does not let an administrator approve returns by default', () => {
    const admin = principalWith('ADMIN');
    expect(can(admin, 'admin:manage')).toBe(true);
    expect(can(admin, 'package:approve')).toBe(false);
    expect(can(admin, 'filing:record')).toBe(false);
    expect(can(principalWith('PARTNER'), 'package:approve')).toBe(true);
  });

  it('requires MFA for administrators and every approver role', () => {
    expect(MFA_REQUIRED_ROLES).toEqual(['ADMIN', 'REVIEWER', 'PARTNER']);
    expect(requiresMfa(['ADMIN'])).toBe(true);
    expect(requiresMfa(['REVIEWER'])).toBe(true);
    expect(requiresMfa(['PARTNER'])).toBe(true);
    expect(requiresMfa(['TAX_PREPARER'])).toBe(false);
    expect(requiresMfa(['AUDITOR'])).toBe(false);
    expect(requiresMfa(['TAX_PREPARER', 'REVIEWER'])).toBe(true);
    expect(Object.isFrozen(MFA_REQUIRED_ROLES)).toBe(true);
  });

  it('unions permissions when a principal holds several roles', () => {
    const dual = principalWith('TAX_PREPARER', 'REVIEWER');
    expect(can(dual, 'client:write')).toBe(true);
    expect(can(dual, 'package:approve')).toBe(true);
  });

  it('covers every role code in the database constraint', () => {
    const roles: RoleCode[] = [
      'ADMIN',
      'PARTNER',
      'TAX_PREPARER',
      'REVIEWER',
      'AUDITOR',
      'READ_ONLY',
    ];
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual([...roles].sort());
    expect(Object.isFrozen(ROLE_PERMISSIONS)).toBe(true);
  });

  it('denies and explains an unauthorized action', () => {
    const auditor = principalWith('AUDITOR');
    expect(() => assertAuthorized(auditor, 'package:approve')).toThrow(AuthorizationError);
    expect(() => assertAuthorized(auditor, 'package:approve')).toThrow(/cannot perform/);
    expect(() => assertAuthorized(auditor, 'audit:read')).not.toThrow();
  });
});

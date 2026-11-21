import { describe, expect, it } from 'vitest';
import type { AuthenticatedPrincipal } from './principal';
import {
  ApprovalError,
  approvePackage,
  assertApprovalStillValid,
  type ReviewablePackage,
} from './maker-checker';

const PREPARER: AuthenticatedPrincipal = {
  userId: '11111111-1111-4111-8111-111111111111',
  firmId: '22222222-2222-4222-8222-222222222222',
  roles: ['TAX_PREPARER'],
};

const REVIEWER: AuthenticatedPrincipal = {
  userId: '44444444-4444-4444-8444-444444444444',
  firmId: PREPARER.firmId,
  roles: ['REVIEWER'],
};

const HASH = 'a'.repeat(64);

function pendingPackage(overrides: Partial<ReviewablePackage> = {}): ReviewablePackage {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    status: 'PENDING_APPROVAL',
    preparedBy: PREPARER.userId,
    payloadSha256: HASH,
    ...overrides,
  };
}

describe('maker-checker approval', () => {
  it('records approval bound to the exact payload hash', () => {
    const approved = approvePackage(REVIEWER, pendingPackage(), '2026-11-15T10:00:00Z');

    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedBy).toBe(REVIEWER.userId);
    expect(approved.approvedPayloadSha256).toBe(HASH);
    expect(approved.approvedAt).toBe('2026-11-15T10:00:00Z');
    expect(Object.isFrozen(approved)).toBe(true);
  });

  it('rejects approval by a role without package:approve', () => {
    expect(() => approvePackage(PREPARER, pendingPackage(), '2026-11-15T10:00:00Z')).toThrow(
      ApprovalError,
    );
  });

  it('rejects self-approval even when the preparer also reviews', () => {
    const dual: AuthenticatedPrincipal = { ...PREPARER, roles: ['TAX_PREPARER', 'REVIEWER'] };
    const ownPackage = pendingPackage({ preparedBy: dual.userId });

    expect(() => approvePackage(dual, ownPackage, '2026-11-15T10:00:00Z')).toThrow(
      /cannot approve their own package/,
    );
  });

  it('rejects approval of a package that is not pending', () => {
    for (const status of ['DRAFT', 'APPROVED', 'REJECTED'] as const) {
      expect(() =>
        approvePackage(REVIEWER, pendingPackage({ status }), '2026-11-15T10:00:00Z'),
      ).toThrow(ApprovalError);
    }
  });

  it('invalidates approval when the payload changes afterwards', () => {
    const approved = approvePackage(REVIEWER, pendingPackage(), '2026-11-15T10:00:00Z');

    expect(() => assertApprovalStillValid(approved, HASH)).not.toThrow();
    expect(() => assertApprovalStillValid(approved, 'b'.repeat(64))).toThrow(/new approval/);
  });

  it('refuses to validate an unapproved package', () => {
    expect(() => assertApprovalStillValid(pendingPackage(), HASH)).toThrow(ApprovalError);
  });
});

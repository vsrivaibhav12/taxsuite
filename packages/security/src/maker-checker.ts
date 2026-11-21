import type { UUID } from '@taxsuite/domain';
import type { AuthenticatedPrincipal } from './principal';
import { can } from './rbac';

export type PackageStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface ReviewablePackage {
  id: UUID;
  status: PackageStatus;
  preparedBy: UUID;
  payloadSha256: string;
  approvedPayloadSha256?: string;
  approvedBy?: UUID;
  approvedAt?: string;
}

export class ApprovalError extends Error {
  constructor(
    readonly code: 'INSUFFICIENT_ROLE' | 'SELF_APPROVAL' | 'INVALID_STATE' | 'PAYLOAD_CHANGED',
    message: string,
  ) {
    super(message);
    this.name = 'ApprovalError';
  }
}

/**
 * A reviewer may not approve their own preparation, and the package must be in
 * PENDING_APPROVAL. The approval binds the exact payload hash (R13).
 */
export function approvePackage(
  principal: AuthenticatedPrincipal,
  pkg: ReviewablePackage,
  approvedAt: string,
): ReviewablePackage {
  if (!can(principal, 'package:approve')) {
    throw new ApprovalError(
      'INSUFFICIENT_ROLE',
      `Role(s) ${principal.roles.join(', ') || '(none)'} cannot approve a return package`,
    );
  }
  if (principal.userId === pkg.preparedBy) {
    throw new ApprovalError('SELF_APPROVAL', 'The preparer cannot approve their own package');
  }
  if (pkg.status !== 'PENDING_APPROVAL') {
    throw new ApprovalError(
      'INVALID_STATE',
      `Package ${pkg.id} is ${pkg.status}, expected PENDING_APPROVAL`,
    );
  }
  return Object.freeze({
    ...pkg,
    status: 'APPROVED',
    approvedPayloadSha256: pkg.payloadSha256,
    approvedBy: principal.userId,
    approvedAt,
  });
}

/**
 * Any later change to the payload invalidates the earlier approval; a new
 * approval is required rather than mutating the signed package.
 */
export function assertApprovalStillValid(
  pkg: ReviewablePackage,
  currentPayloadSha256: string,
): void {
  if (pkg.status !== 'APPROVED') {
    throw new ApprovalError('INVALID_STATE', `Package ${pkg.id} is not approved`);
  }
  if (pkg.approvedPayloadSha256 !== currentPayloadSha256) {
    throw new ApprovalError(
      'PAYLOAD_CHANGED',
      `Package ${pkg.id} payload changed after approval; a new approval is required`,
    );
  }
}

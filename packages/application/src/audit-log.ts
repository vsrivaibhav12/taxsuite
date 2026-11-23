import type { UUID } from '@taxsuite/domain';

/**
 * One append-only audit record. Never include a secret, a PAN, a bank account
 * number or any other identifier value: record hashes, versions, key ids and
 * field names only.
 */
export interface AuditEventInput {
  actorId: UUID | null;
  caseId?: UUID | null;
  entityType: string;
  entityId?: UUID | null;
  actionCode: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  correlationId?: string;
}

/** Writes an audit event that has no database change of its own, such as a decrypt. */
export interface AuditLog {
  record(input: AuditEventInput & { firmId: UUID }): Promise<void>;
}

/** Action codes for identity, decrypt and return-package events. */
export const AUDIT_ACTIONS = Object.freeze({
  IDENTITY_RECORDED: 'IDENTITY_RECORDED',
  IDENTITY_UPDATED: 'IDENTITY_UPDATED',
  /** Identity values and PAN were decrypted on the server; `reason` names the purpose. */
  IDENTITY_REVEALED: 'IDENTITY_REVEALED',
  PACKAGE_FROZEN: 'PACKAGE_FROZEN',
  PACKAGE_PAYLOAD_REVEALED: 'PACKAGE_PAYLOAD_REVEALED',
  PACKAGE_REVIEWED: 'PACKAGE_REVIEWED',
  PACKAGE_FILING_APPROVAL_REFUSED: 'PACKAGE_FILING_APPROVAL_REFUSED',
});

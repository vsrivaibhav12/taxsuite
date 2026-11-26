import type { DecimalString, UUID } from '@taxsuite/domain';
import type { AuditLog } from './audit-log';
import { ServiceError, type ActorContext } from './errors';

const MONEY_PATTERN = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
const UDIN_PATTERN = /^[A-Za-z0-9]{5,30}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const BILLING_STATUSES = [
  'QUOTED',
  'BILLED',
  'PARTIALLY_COLLECTED',
  'COLLECTED',
  'WRITTEN_OFF',
] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export const UDIN_AUDIT_FORMS = ['FORM_3CA', 'FORM_3CB', 'FORM_3CD'] as const;
export type UdinAuditForm = (typeof UDIN_AUDIT_FORMS)[number];

export interface BillingEngagementInput {
  clientId: UUID;
  caseId?: UUID | null;
  engagementScope: string;
  invoiceReference?: string | null;
  quotedAmount?: string;
  billedAmount?: string;
  collectedAmount?: string;
  status?: BillingStatus;
}

export type BillingEngagementPatch = Partial<Omit<BillingEngagementInput, 'clientId'>>;

export interface BillingEngagementRecord {
  id: UUID;
  clientId: UUID;
  caseId: UUID | null;
  clientName: string;
  panMasked: string | null;
  engagementScope: string;
  invoiceReference: string | null;
  quotedAmount: DecimalString;
  billedAmount: DecimalString;
  collectedAmount: DecimalString;
  /** Derived server-side as billed - collected in SQL numeric arithmetic (R6). */
  outstandingAmount: DecimalString;
  status: BillingStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BillingEngagementInsert {
  firmId: UUID;
  clientId: UUID;
  caseId: UUID | null;
  engagementScope: string;
  invoiceReference: string | null;
  quotedAmount: DecimalString;
  billedAmount: DecimalString;
  collectedAmount: DecimalString;
  status: BillingStatus;
  actorId: UUID;
}

export interface BillingEngagementUpdate {
  firmId: UUID;
  engagementId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
}

export interface FilingRegisterRowRecord {
  filingRecordId: UUID;
  returnPackageId: UUID;
  packageVersion: number;
  caseId: UUID;
  clientId: UUID;
  clientName: string;
  panMasked: string | null;
  formCode: string;
  filingStatus: string;
  acknowledgementNumber: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface UdinEntryInput {
  clientId: UUID;
  caseId?: UUID | null;
  udin: string;
  auditForm: UdinAuditForm;
  signedOn: string;
  partnerUserId: UUID;
}

export type UdinEntryPatch = Partial<Omit<UdinEntryInput, 'clientId'>>;

export interface UdinEntryRecord {
  id: UUID;
  clientId: UUID;
  caseId: UUID | null;
  clientName: string;
  panMasked: string | null;
  udin: string;
  auditForm: UdinAuditForm;
  signedOn: string;
  partnerUserId: UUID;
  partnerName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UdinEntryInsert {
  firmId: UUID;
  clientId: UUID;
  caseId: UUID | null;
  udin: string;
  auditForm: UdinAuditForm;
  signedOn: string;
  partnerUserId: UUID;
  actorId: UUID;
}

export interface UdinEntryUpdate {
  firmId: UUID;
  entryId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
}

export interface PracticeOpsPageQuery {
  clientId?: string;
  status?: string;
  cursor?: string;
  limit?: number;
}

export interface BillingEngagementPage {
  items: BillingEngagementRecord[];
  nextCursor: string | null;
}

export interface FilingRegisterPage {
  items: FilingRegisterRowRecord[];
  nextCursor: string | null;
}

export interface UdinEntryPage {
  items: UdinEntryRecord[];
  nextCursor: string | null;
}

export interface PracticeOpsRepository {
  clientExists(firmId: UUID, clientId: UUID): Promise<boolean>;
  caseExistsForClient(firmId: UUID, caseId: UUID, clientId: UUID): Promise<boolean>;
  memberRole(firmId: UUID, userId: UUID): Promise<string | null>;

  listBillingEngagements(
    firmId: UUID,
    query: { clientId?: string; status?: string; cursor?: string; limit: number },
  ): Promise<BillingEngagementPage>;
  findBillingEngagement(firmId: UUID, engagementId: UUID): Promise<BillingEngagementRecord | null>;
  insertBillingEngagement(input: BillingEngagementInsert): Promise<BillingEngagementRecord>;
  updateBillingEngagement(input: BillingEngagementUpdate): Promise<BillingEngagementRecord | null>;
  deleteBillingEngagement(
    firmId: UUID,
    engagementId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  listFilingRegister(
    firmId: UUID,
    query: { clientId?: string; cursor?: string; limit: number },
  ): Promise<FilingRegisterPage>;

  listUdinEntries(
    firmId: UUID,
    query: { clientId?: string; cursor?: string; limit: number },
  ): Promise<UdinEntryPage>;
  findUdinEntry(firmId: UUID, entryId: UUID): Promise<UdinEntryRecord | null>;
  insertUdinEntry(input: UdinEntryInsert): Promise<UdinEntryRecord>;
  updateUdinEntry(input: UdinEntryUpdate): Promise<UdinEntryRecord | null>;
  deleteUdinEntry(firmId: UUID, entryId: UUID, expectedVersion: number): Promise<boolean>;
}

function badField(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

function moneyField(value: unknown, field: string): DecimalString {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be a non-negative decimal string with at most 2 decimals`);
  }
  return value;
}

function requireText(value: unknown, field: string, max = 300): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    badField(`/${field}`, `${field} must be non-empty text of at most ${max} characters`);
  }
  return value.trim();
}

function optionalText(value: unknown, field: string, max = 300): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    badField(`/${field}`, `${field} must be text of at most ${max} characters`);
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function optionalUuid(value: unknown, field: string): UUID | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be a UUID`);
  }
  return value;
}

function requireUuid(value: unknown, field: string): UUID {
  const parsed = optionalUuid(value, field);
  if (!parsed) badField(`/${field}`, `${field} is required`);
  return parsed;
}

function isoDate(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be a valid YYYY-MM-DD date`);
  }
  const match = DATE_PATTERN.exec(value);
  if (!match) badField(`/${field}`, `${field} must be a valid YYYY-MM-DD date`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    badField(`/${field}`, `${field} must be a valid calendar date`);
  }
  return value;
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    badField('/limit', 'limit must be an integer between 1 and 100');
  }
  return limit;
}

/** Exact paise representation of a validated money string; no IEEE-754 anywhere (R6). */
export function moneyToMinorUnits(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  const paise = (fraction + '00').slice(0, 2);
  return BigInt(whole) * 100n + BigInt(paise);
}

export class PracticeOpsService {
  constructor(
    private readonly repository: PracticeOpsRepository,
    private readonly audit: AuditLog,
  ) {}

  private async requireClient(actor: ActorContext, clientId: UUID): Promise<void> {
    if (!(await this.repository.clientExists(actor.firmId, clientId))) {
      throw new ServiceError('NOT_FOUND', 'Client not found in this firm');
    }
  }

  private async requireCaseForClient(
    actor: ActorContext,
    caseId: UUID | null,
    clientId: UUID,
  ): Promise<void> {
    if (!caseId) return;
    if (!(await this.repository.caseExistsForClient(actor.firmId, caseId, clientId))) {
      throw new ServiceError('NOT_FOUND', 'Tax case not found for this client in this firm');
    }
  }

  private async requirePartnerMember(actor: ActorContext, partnerUserId: UUID): Promise<void> {
    const role = await this.repository.memberRole(actor.firmId, partnerUserId);
    if (role !== 'PARTNER') {
      badField(
        '/partnerUserId',
        'partnerUserId must be a firm member with the PARTNER role in this firm',
      );
    }
  }

  /** collected may not exceed billed; enforced here, not in SQL (see migration 017 header). */
  private requireCollectible(billedAmount: string, collectedAmount: string): void {
    if (moneyToMinorUnits(collectedAmount) > moneyToMinorUnits(billedAmount)) {
      badField(
        '/collectedAmount',
        'collectedAmount may not exceed billedAmount; record an advance under a higher billed amount instead',
      );
    }
  }

  async listBillingEngagements(
    actor: ActorContext,
    query: PracticeOpsPageQuery = {},
  ): Promise<BillingEngagementPage> {
    if (query.status !== undefined && !BILLING_STATUSES.includes(query.status as BillingStatus)) {
      badField('/status', 'status is not a billing status');
    }
    return this.repository.listBillingEngagements(actor.firmId, {
      ...(query.clientId !== undefined ? { clientId: query.clientId } : {}),
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: clampLimit(query.limit),
    });
  }

  async getBillingEngagement(
    actor: ActorContext,
    engagementId: UUID,
  ): Promise<BillingEngagementRecord> {
    const record = await this.repository.findBillingEngagement(actor.firmId, engagementId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Billing engagement not found in this firm');
    return record;
  }

  async createBillingEngagement(
    actor: ActorContext,
    input: BillingEngagementInput,
  ): Promise<BillingEngagementRecord> {
    const clientId = requireUuid(input.clientId, 'clientId');
    await this.requireClient(actor, clientId);
    const caseId = optionalUuid(input.caseId, 'caseId');
    await this.requireCaseForClient(actor, caseId, clientId);
    const status = input.status ?? 'QUOTED';
    if (!BILLING_STATUSES.includes(status)) badField('/status', 'status is not a billing status');

    const quotedAmount = moneyField(input.quotedAmount ?? '0', 'quotedAmount');
    const billedAmount = moneyField(input.billedAmount ?? '0', 'billedAmount');
    const collectedAmount = moneyField(input.collectedAmount ?? '0', 'collectedAmount');
    this.requireCollectible(billedAmount, collectedAmount);

    const record = await this.repository.insertBillingEngagement({
      firmId: actor.firmId,
      clientId,
      caseId,
      engagementScope: requireText(input.engagementScope, 'engagementScope'),
      invoiceReference: optionalText(input.invoiceReference, 'invoiceReference', 120),
      quotedAmount,
      billedAmount,
      collectedAmount,
      status,
      actorId: actor.userId,
    });
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'billing_engagement',
      entityId: record.id,
      actionCode: 'CREATE',
      after: record,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return record;
  }

  async updateBillingEngagement(
    actor: ActorContext,
    engagementId: UUID,
    patch: BillingEngagementPatch,
    expectedVersion: number,
  ): Promise<BillingEngagementRecord> {
    const before = await this.getBillingEngagement(actor, engagementId);
    const changes: Record<string, unknown> = {};

    if (patch.caseId !== undefined) {
      const caseId = optionalUuid(patch.caseId, 'caseId');
      await this.requireCaseForClient(actor, caseId, before.clientId);
      changes.caseId = caseId;
    }
    if (patch.engagementScope !== undefined)
      changes.engagementScope = requireText(patch.engagementScope, 'engagementScope');
    if (patch.invoiceReference !== undefined)
      changes.invoiceReference = optionalText(patch.invoiceReference, 'invoiceReference', 120);
    if (patch.quotedAmount !== undefined)
      changes.quotedAmount = moneyField(patch.quotedAmount, 'quotedAmount');
    if (patch.billedAmount !== undefined)
      changes.billedAmount = moneyField(patch.billedAmount, 'billedAmount');
    if (patch.collectedAmount !== undefined)
      changes.collectedAmount = moneyField(patch.collectedAmount, 'collectedAmount');
    if (patch.status !== undefined) {
      if (!BILLING_STATUSES.includes(patch.status)) {
        badField('/status', 'status is not a billing status');
      }
      changes.status = patch.status;
    }

    this.requireCollectible(
      (changes.billedAmount as string | undefined) ?? before.billedAmount,
      (changes.collectedAmount as string | undefined) ?? before.collectedAmount,
    );

    if (Object.keys(changes).length === 0) return before;

    const updated = await this.repository.updateBillingEngagement({
      firmId: actor.firmId,
      engagementId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
    });
    if (!updated) {
      throw new ServiceError('PRECONDITION_FAILED', 'Billing engagement version is stale');
    }
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'billing_engagement',
      entityId: engagementId,
      actionCode: 'UPDATE',
      before,
      after: updated,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return updated;
  }

  async deleteBillingEngagement(
    actor: ActorContext,
    engagementId: UUID,
    expectedVersion: number,
  ): Promise<void> {
    const before = await this.getBillingEngagement(actor, engagementId);
    const deleted = await this.repository.deleteBillingEngagement(
      actor.firmId,
      engagementId,
      expectedVersion,
    );
    if (!deleted) {
      throw new ServiceError('PRECONDITION_FAILED', 'Billing engagement version is stale');
    }
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'billing_engagement',
      entityId: engagementId,
      actionCode: 'DELETE',
      before,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  async listFilingRegister(
    actor: ActorContext,
    query: PracticeOpsPageQuery = {},
  ): Promise<FilingRegisterPage> {
    return this.repository.listFilingRegister(actor.firmId, {
      ...(query.clientId !== undefined ? { clientId: query.clientId } : {}),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: clampLimit(query.limit),
    });
  }

  async listUdinEntries(
    actor: ActorContext,
    query: PracticeOpsPageQuery = {},
  ): Promise<UdinEntryPage> {
    return this.repository.listUdinEntries(actor.firmId, {
      ...(query.clientId !== undefined ? { clientId: query.clientId } : {}),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: clampLimit(query.limit),
    });
  }

  async getUdinEntry(actor: ActorContext, entryId: UUID): Promise<UdinEntryRecord> {
    const record = await this.repository.findUdinEntry(actor.firmId, entryId);
    if (!record) throw new ServiceError('NOT_FOUND', 'UDIN entry not found in this firm');
    return record;
  }

  async createUdinEntry(actor: ActorContext, input: UdinEntryInput): Promise<UdinEntryRecord> {
    const clientId = requireUuid(input.clientId, 'clientId');
    await this.requireClient(actor, clientId);
    const caseId = optionalUuid(input.caseId, 'caseId');
    await this.requireCaseForClient(actor, caseId, clientId);
    if (typeof input.udin !== 'string' || !UDIN_PATTERN.test(input.udin.trim())) {
      badField('/udin', 'udin must be 5-30 letters or digits');
    }
    if (!UDIN_AUDIT_FORMS.includes(input.auditForm)) {
      badField('/auditForm', 'auditForm is not a recorded audit form');
    }
    const partnerUserId = requireUuid(input.partnerUserId, 'partnerUserId');
    await this.requirePartnerMember(actor, partnerUserId);

    const record = await this.repository.insertUdinEntry({
      firmId: actor.firmId,
      clientId,
      caseId,
      udin: input.udin.trim(),
      auditForm: input.auditForm,
      signedOn: isoDate(input.signedOn, 'signedOn'),
      partnerUserId,
      actorId: actor.userId,
    });
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'udin_entry',
      entityId: record.id,
      actionCode: 'CREATE',
      after: record,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return record;
  }

  async updateUdinEntry(
    actor: ActorContext,
    entryId: UUID,
    patch: UdinEntryPatch,
    expectedVersion: number,
  ): Promise<UdinEntryRecord> {
    const before = await this.getUdinEntry(actor, entryId);
    const changes: Record<string, unknown> = {};

    if (patch.caseId !== undefined) {
      const caseId = optionalUuid(patch.caseId, 'caseId');
      await this.requireCaseForClient(actor, caseId, before.clientId);
      changes.caseId = caseId;
    }
    if (patch.udin !== undefined) {
      if (typeof patch.udin !== 'string' || !UDIN_PATTERN.test(patch.udin.trim())) {
        badField('/udin', 'udin must be 5-30 letters or digits');
      }
      changes.udin = patch.udin.trim();
    }
    if (patch.auditForm !== undefined) {
      if (!UDIN_AUDIT_FORMS.includes(patch.auditForm)) {
        badField('/auditForm', 'auditForm is not a recorded audit form');
      }
      changes.auditForm = patch.auditForm;
    }
    if (patch.signedOn !== undefined) changes.signedOn = isoDate(patch.signedOn, 'signedOn');
    if (patch.partnerUserId !== undefined) {
      const partnerUserId = requireUuid(patch.partnerUserId, 'partnerUserId');
      await this.requirePartnerMember(actor, partnerUserId);
      changes.partnerUserId = partnerUserId;
    }

    if (Object.keys(changes).length === 0) return before;

    const updated = await this.repository.updateUdinEntry({
      firmId: actor.firmId,
      entryId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'UDIN entry version is stale');
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'udin_entry',
      entityId: entryId,
      actionCode: 'UPDATE',
      before,
      after: updated,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return updated;
  }

  async deleteUdinEntry(
    actor: ActorContext,
    entryId: UUID,
    expectedVersion: number,
  ): Promise<void> {
    const before = await this.getUdinEntry(actor, entryId);
    const deleted = await this.repository.deleteUdinEntry(actor.firmId, entryId, expectedVersion);
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'UDIN entry version is stale');
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'udin_entry',
      entityId: entryId,
      actionCode: 'DELETE',
      before,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }
}

import type { DecimalString, UUID } from '@taxsuite/domain';
import type { WorkflowCase, WorkflowRepository } from './document-workflow';
import { ServiceError, type ActorContext } from './errors';
import { LOCKED_CASE_STATUSES } from './tax-inputs';

const CAPITAL_MONEY_PATTERN = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,4})?$/;
const CAPITAL_QUANTITY_PATTERN = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$/;
const LOSS_MONEY_PATTERN = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const CAPITAL_TRANSACTION_TYPES = [
  'ACQUISITION',
  'TRANSFER',
  'CORPORATE_ACTION',
  'OTHER',
] as const;
export type CapitalTransactionType = (typeof CAPITAL_TRANSACTION_TYPES)[number];

export const LOSS_VERIFIED_STATUSES = ['UNVERIFIED', 'VERIFIED', 'DISPUTED'] as const;
export type LossVerifiedStatus = (typeof LOSS_VERIFIED_STATUSES)[number];

export interface CapitalTransactionInput {
  assetClass: string;
  assetIdentifier?: string | null;
  transactionType: CapitalTransactionType;
  acquisitionDate?: string | null;
  transferDate?: string | null;
  quantity?: string | null;
  grossConsideration?: string | null;
  transferExpenses: string;
  acquisitionCost?: string | null;
  improvementCost: string;
  sttAmount: string;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
  details?: Record<string, unknown>;
}

export type CapitalTransactionPatch = Partial<CapitalTransactionInput>;

export interface CapitalTransactionRecord {
  id: UUID;
  caseId: UUID;
  assetClass: string;
  assetIdentifier: string | null;
  transactionType: CapitalTransactionType;
  acquisitionDate: string | null;
  transferDate: string | null;
  quantity: DecimalString | null;
  grossConsideration: DecimalString | null;
  transferExpenses: DecimalString;
  acquisitionCost: DecimalString | null;
  improvementCost: DecimalString;
  sttAmount: DecimalString;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CapitalTransactionInsert {
  firmId: UUID;
  caseId: UUID;
  assetClass: string;
  assetIdentifier: string | null;
  transactionType: CapitalTransactionType;
  acquisitionDate: string | null;
  transferDate: string | null;
  quantity: DecimalString | null;
  grossConsideration: DecimalString | null;
  transferExpenses: DecimalString;
  acquisitionCost: DecimalString | null;
  improvementCost: DecimalString;
  sttAmount: DecimalString;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  actorId: UUID;
}

export interface CapitalTransactionUpdate {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
  correlationId?: string;
}

export interface LossBalanceInput {
  lossHeadCode: string;
  lossTypeCode: string;
  originPeriodCode: string;
  openingAmount: string;
  utilisedAmount: string;
  closingAmount: string;
  carryForwardExpiryDate?: string | null;
  verifiedStatus?: LossVerifiedStatus;
  sourceReference?: string | null;
  details?: Record<string, unknown>;
}

export type LossBalancePatch = Partial<
  Omit<LossBalanceInput, 'lossHeadCode' | 'lossTypeCode' | 'originPeriodCode'>
>;

export interface LossBalanceEntry {
  id: UUID;
  sourceCaseId: UUID | null;
  lossHeadCode: string;
  lossTypeCode: string;
  originPeriodCode: string;
  openingAmount: DecimalString;
  utilisedAmount: DecimalString;
  closingAmount: DecimalString;
  carryForwardExpiryDate: string | null;
  verifiedStatus: LossVerifiedStatus;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LossBalanceInsert {
  firmId: UUID;
  caseId: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  sourceCaseId: UUID;
  lossHeadCode: string;
  lossTypeCode: string;
  originPeriodCode: string;
  openingAmount: DecimalString;
  utilisedAmount: DecimalString;
  closingAmount: DecimalString;
  carryForwardExpiryDate: string | null;
  verifiedStatus: LossVerifiedStatus;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  actorId: UUID;
}

export interface LossBalanceUpdate {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  originPeriodCode: string;
  patch: Record<string, unknown>;
  correlationId?: string;
}

export interface CapitalLossesPageQuery {
  cursor?: string;
  limit?: number;
}

export interface CapitalTransactionPage {
  items: CapitalTransactionRecord[];
  nextCursor: string | null;
}

export interface LossBalancePage {
  items: LossBalanceEntry[];
  nextCursor: string | null;
}

export interface CapitalLossesRepository {
  hasApprovedOrLockedReturnPackage(firmId: UUID, caseId: UUID): Promise<boolean>;

  listCapitalTransactions(
    firmId: UUID,
    caseId: UUID,
    query: { cursor?: string; limit: number },
  ): Promise<CapitalTransactionPage>;
  findCapitalTransaction(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<CapitalTransactionRecord | null>;
  insertCapitalTransaction(input: CapitalTransactionInsert): Promise<CapitalTransactionRecord>;
  updateCapitalTransaction(
    input: CapitalTransactionUpdate,
  ): Promise<CapitalTransactionRecord | null>;
  deleteCapitalTransaction(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  listLossBalances(
    firmId: UUID,
    caseId: UUID,
    query: { cursor?: string; limit: number },
  ): Promise<LossBalancePage>;
  findLossBalance(firmId: UUID, caseId: UUID, itemId: UUID): Promise<LossBalanceEntry | null>;
  insertLossBalance(input: LossBalanceInsert): Promise<LossBalanceEntry>;
  updateLossBalance(input: LossBalanceUpdate): Promise<LossBalanceEntry | null>;
  deleteLossBalance(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;
}

function badField(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

function decimalField(
  value: unknown,
  field: string,
  pattern: RegExp,
  precisionLabel: string,
): DecimalString {
  if (typeof value !== 'string' || !pattern.test(value)) {
    badField(`/${field}`, `${field} must be a non-negative decimal string with ${precisionLabel}`);
  }
  return value;
}

function capitalMoney(value: unknown, field: string): DecimalString {
  return decimalField(value, field, CAPITAL_MONEY_PATTERN, 'at most 4 decimals');
}

function optionalCapitalMoney(value: unknown, field: string): DecimalString | null {
  if (value === undefined || value === null) return null;
  return capitalMoney(value, field);
}

function optionalQuantity(value: unknown, field: string): DecimalString | null {
  if (value === undefined || value === null) return null;
  return decimalField(value, field, CAPITAL_QUANTITY_PATTERN, 'at most 8 decimals');
}

function lossMoney(value: unknown, field: string): DecimalString {
  return decimalField(value, field, LOSS_MONEY_PATTERN, 'at most 2 decimals');
}

function optionalIsoDate(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    badField(`/${field}`, `${field} must be a valid YYYY-MM-DD date`);
  }
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    badField(`/${field}`, `${field} must be a valid YYYY-MM-DD date`);
  }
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

function optionalText(value: unknown, field: string, max = 300): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    badField(`/${field}`, `${field} must be text of at most ${max} characters`);
  }
  return value;
}

function requireText(value: unknown, field: string, max = 300): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    badField(`/${field}`, `${field} must be non-empty text of at most ${max} characters`);
  }
  return value;
}

function requireCode(value: unknown, field: string): string {
  if (typeof value !== 'string' || !CODE_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be an upper/lower-case code of 2-64 characters`);
  }
  return value;
}

function optionalUuid(value: unknown, field: string): UUID | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be a UUID`);
  }
  return value;
}

function detailsOf(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    badField('/details', 'details must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    badField('/limit', 'limit must be an integer between 1 and 100');
  }
  return limit;
}

export class CapitalLossesService {
  constructor(
    private readonly repository: CapitalLossesRepository,
    private readonly workflow: WorkflowRepository,
  ) {}

  private async requireCase(
    actor: ActorContext,
    caseId: UUID,
    options: { editable: boolean },
  ): Promise<WorkflowCase> {
    const record = await this.workflow.findCase(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (options.editable) {
      if (LOCKED_CASE_STATUSES.has(record.status)) {
        throw new ServiceError(
          'CONFLICT',
          `Case ${record.id} is ${record.status} and no longer accepts input changes`,
        );
      }
      if (await this.repository.hasApprovedOrLockedReturnPackage(actor.firmId, caseId)) {
        throw new ServiceError(
          'CONFLICT',
          `Case ${record.id} has an approved or locked return package and no longer accepts input changes`,
        );
      }
    }
    return record;
  }

  private async requireDocument(
    actor: ActorContext,
    caseId: UUID,
    documentId: UUID | null,
  ): Promise<void> {
    if (!documentId) return;
    const document = await this.workflow.findDocument(actor.firmId, documentId);
    if (!document || document.caseId !== caseId) {
      throw new ServiceError('NOT_FOUND', 'Source document not found for this case');
    }
  }

  private async record(
    actor: ActorContext,
    caseId: UUID,
    entityType: 'CAPITAL_TRANSACTION' | 'LOSS_BALANCE',
    entityId: UUID,
    actionCode: 'CREATE' | 'UPDATE' | 'DELETE',
    before: unknown,
    after: unknown,
    evidence: { sourceDocumentId?: UUID | null; sourceReference?: string | null } = {},
  ): Promise<void> {
    await this.workflow.recordRevision({
      firmId: actor.firmId,
      caseId,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
      revision: {
        entityType,
        entityId,
        actionCode,
        before: before ?? null,
        after: after ?? null,
        ...(evidence.sourceDocumentId !== undefined
          ? { sourceDocumentId: evidence.sourceDocumentId }
          : {}),
        ...(evidence.sourceReference !== undefined
          ? { sourceReference: evidence.sourceReference }
          : {}),
      },
    });
    await this.workflow.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType,
      entityId,
      actionCode,
      before: before ?? null,
      after: after ?? null,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  async listCapitalTransactions(
    actor: ActorContext,
    caseId: UUID,
    query: CapitalLossesPageQuery = {},
  ): Promise<CapitalTransactionPage> {
    await this.requireCase(actor, caseId, { editable: false });
    return this.repository.listCapitalTransactions(actor.firmId, caseId, {
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: clampLimit(query.limit),
    });
  }

  async getCapitalTransaction(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
  ): Promise<CapitalTransactionRecord> {
    await this.requireCase(actor, caseId, { editable: false });
    const record = await this.repository.findCapitalTransaction(actor.firmId, caseId, itemId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Capital transaction not found in this case');
    return record;
  }

  async createCapitalTransaction(
    actor: ActorContext,
    caseId: UUID,
    input: CapitalTransactionInput,
  ): Promise<CapitalTransactionRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    if (!CAPITAL_TRANSACTION_TYPES.includes(input.transactionType)) {
      badField('/transactionType', 'transactionType is not supported');
    }
    const documentId = optionalUuid(input.sourceDocumentId, 'sourceDocumentId');
    await this.requireDocument(actor, caseId, documentId);

    const record = await this.repository.insertCapitalTransaction({
      firmId: actor.firmId,
      caseId,
      assetClass: requireText(input.assetClass, 'assetClass', 120),
      assetIdentifier: optionalText(input.assetIdentifier, 'assetIdentifier', 300),
      transactionType: input.transactionType,
      acquisitionDate: optionalIsoDate(input.acquisitionDate, 'acquisitionDate'),
      transferDate: optionalIsoDate(input.transferDate, 'transferDate'),
      quantity: optionalQuantity(input.quantity, 'quantity'),
      grossConsideration: optionalCapitalMoney(input.grossConsideration, 'grossConsideration'),
      transferExpenses: capitalMoney(input.transferExpenses, 'transferExpenses'),
      acquisitionCost: optionalCapitalMoney(input.acquisitionCost, 'acquisitionCost'),
      improvementCost: capitalMoney(input.improvementCost, 'improvementCost'),
      sttAmount: capitalMoney(input.sttAmount, 'sttAmount'),
      sourceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      details: detailsOf(input.details),
      version: 1,
      actorId: actor.userId,
    });
    await this.record(actor, caseId, 'CAPITAL_TRANSACTION', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async updateCapitalTransaction(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: CapitalTransactionPatch,
    expectedVersion: number,
  ): Promise<CapitalTransactionRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getCapitalTransaction(actor, caseId, itemId);
    const changes: Record<string, unknown> = {};

    if (patch.assetClass !== undefined)
      changes.assetClass = requireText(patch.assetClass, 'assetClass', 120);
    if (patch.assetIdentifier !== undefined)
      changes.assetIdentifier = optionalText(patch.assetIdentifier, 'assetIdentifier', 300);
    if (patch.transactionType !== undefined) {
      if (!CAPITAL_TRANSACTION_TYPES.includes(patch.transactionType)) {
        badField('/transactionType', 'transactionType is not supported');
      }
      changes.transactionType = patch.transactionType;
    }
    if (patch.acquisitionDate !== undefined)
      changes.acquisitionDate = optionalIsoDate(patch.acquisitionDate, 'acquisitionDate');
    if (patch.transferDate !== undefined)
      changes.transferDate = optionalIsoDate(patch.transferDate, 'transferDate');
    if (patch.quantity !== undefined)
      changes.quantity = optionalQuantity(patch.quantity, 'quantity');
    if (patch.grossConsideration !== undefined)
      changes.grossConsideration = optionalCapitalMoney(
        patch.grossConsideration,
        'grossConsideration',
      );
    if (patch.transferExpenses !== undefined)
      changes.transferExpenses = capitalMoney(patch.transferExpenses, 'transferExpenses');
    if (patch.acquisitionCost !== undefined)
      changes.acquisitionCost = optionalCapitalMoney(patch.acquisitionCost, 'acquisitionCost');
    if (patch.improvementCost !== undefined)
      changes.improvementCost = capitalMoney(patch.improvementCost, 'improvementCost');
    if (patch.sttAmount !== undefined)
      changes.sttAmount = capitalMoney(patch.sttAmount, 'sttAmount');
    if (patch.sourceDocumentId !== undefined) {
      const documentId = optionalUuid(patch.sourceDocumentId, 'sourceDocumentId');
      await this.requireDocument(actor, caseId, documentId);
      changes.sourceDocumentId = documentId;
    }
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.details !== undefined) changes.details = detailsOf(patch.details);

    if (Object.keys(changes).length === 0) return before;

    const updated = await this.repository.updateCapitalTransaction({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) {
      throw new ServiceError('PRECONDITION_FAILED', 'Capital transaction version is stale');
    }
    await this.record(actor, caseId, 'CAPITAL_TRANSACTION', itemId, 'UPDATE', before, updated, {
      sourceDocumentId: updated.sourceDocumentId,
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteCapitalTransaction(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<void> {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getCapitalTransaction(actor, caseId, itemId);
    const deleted = await this.repository.deleteCapitalTransaction(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) {
      throw new ServiceError('PRECONDITION_FAILED', 'Capital transaction version is stale');
    }
    await this.record(actor, caseId, 'CAPITAL_TRANSACTION', itemId, 'DELETE', before, null, {
      sourceDocumentId: before.sourceDocumentId,
      sourceReference: before.sourceReference,
    });
  }

  async listLossBalances(
    actor: ActorContext,
    caseId: UUID,
    query: CapitalLossesPageQuery = {},
  ): Promise<LossBalancePage> {
    await this.requireCase(actor, caseId, { editable: false });
    return this.repository.listLossBalances(actor.firmId, caseId, {
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
      limit: clampLimit(query.limit),
    });
  }

  async getLossBalance(actor: ActorContext, caseId: UUID, itemId: UUID): Promise<LossBalanceEntry> {
    await this.requireCase(actor, caseId, { editable: false });
    const record = await this.repository.findLossBalance(actor.firmId, caseId, itemId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Loss balance not found in this case');
    return record;
  }

  async createLossBalance(
    actor: ActorContext,
    caseId: UUID,
    input: LossBalanceInput,
  ): Promise<LossBalanceEntry> {
    const taxCase = await this.requireCase(actor, caseId, { editable: true });
    const verifiedStatus = input.verifiedStatus ?? 'UNVERIFIED';
    if (!LOSS_VERIFIED_STATUSES.includes(verifiedStatus)) {
      badField('/verifiedStatus', 'verifiedStatus is not supported');
    }

    const record = await this.repository.insertLossBalance({
      firmId: actor.firmId,
      caseId,
      clientId: taxCase.clientId,
      taxPeriodId: taxCase.taxPeriodId,
      sourceCaseId: taxCase.id,
      lossHeadCode: requireCode(input.lossHeadCode, 'lossHeadCode'),
      lossTypeCode: requireCode(input.lossTypeCode, 'lossTypeCode'),
      originPeriodCode: requireText(input.originPeriodCode, 'originPeriodCode', 64),
      openingAmount: lossMoney(input.openingAmount, 'openingAmount'),
      utilisedAmount: lossMoney(input.utilisedAmount, 'utilisedAmount'),
      closingAmount: lossMoney(input.closingAmount, 'closingAmount'),
      carryForwardExpiryDate: optionalIsoDate(
        input.carryForwardExpiryDate,
        'carryForwardExpiryDate',
      ),
      verifiedStatus,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      details: detailsOf(input.details),
      version: 1,
      actorId: actor.userId,
    });
    await this.record(actor, caseId, 'LOSS_BALANCE', record.id, 'CREATE', null, record, {
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async updateLossBalance(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: LossBalancePatch,
    expectedVersion: number,
  ): Promise<LossBalanceEntry> {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getLossBalance(actor, caseId, itemId);
    const changes: Record<string, unknown> = {};

    if (patch.openingAmount !== undefined)
      changes.openingAmount = lossMoney(patch.openingAmount, 'openingAmount');
    if (patch.utilisedAmount !== undefined)
      changes.utilisedAmount = lossMoney(patch.utilisedAmount, 'utilisedAmount');
    if (patch.closingAmount !== undefined)
      changes.closingAmount = lossMoney(patch.closingAmount, 'closingAmount');
    if (patch.carryForwardExpiryDate !== undefined)
      changes.carryForwardExpiryDate = optionalIsoDate(
        patch.carryForwardExpiryDate,
        'carryForwardExpiryDate',
      );
    if (patch.verifiedStatus !== undefined) {
      if (!LOSS_VERIFIED_STATUSES.includes(patch.verifiedStatus)) {
        badField('/verifiedStatus', 'verifiedStatus is not supported');
      }
      changes.verifiedStatus = patch.verifiedStatus;
    }
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.details !== undefined) changes.details = detailsOf(patch.details);

    if (Object.keys(changes).length === 0) return before;

    const updated = await this.repository.updateLossBalance({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      originPeriodCode: before.originPeriodCode,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'Loss balance version is stale');
    await this.record(actor, caseId, 'LOSS_BALANCE', itemId, 'UPDATE', before, updated, {
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteLossBalance(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<void> {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getLossBalance(actor, caseId, itemId);
    const deleted = await this.repository.deleteLossBalance(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'Loss balance version is stale');
    await this.record(actor, caseId, 'LOSS_BALANCE', itemId, 'DELETE', before, null, {
      sourceReference: before.sourceReference,
    });
  }
}

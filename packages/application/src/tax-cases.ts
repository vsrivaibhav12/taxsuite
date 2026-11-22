import type { CasePurpose, CaseStatus, LawFramework, PeriodKind, UUID } from '@taxsuite/domain';
import { ServiceError, type ActorContext } from './errors';

export interface TaxPeriodRecord {
  id: UUID;
  framework: LawFramework;
  periodKind: PeriodKind;
  periodCode: string;
  periodStart: string;
  periodEnd: string;
  assessmentYearLabel: string | null;
  taxYearLabel: string | null;
  isOpenForNewCases: boolean;
}

export interface TaxCaseRecord {
  id: UUID;
  firmId: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  periodCode: string;
  framework: LawFramework;
  purpose: CasePurpose;
  status: CaseStatus;
  itrFormCode: string | null;
  selectedRegimeCode: string | null;
  assignedPreparerId: UUID | null;
  assignedReviewerId: UUID | null;
  caseReference: string | null;
  dueDate: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Full-precision database opening instant used for keyset paging. */
  openedAtToken: string;
}

export interface NewTaxCaseRecord {
  firmId: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  purpose: CasePurpose;
  assignedPreparerId: UUID | null;
  assignedReviewerId: UUID | null;
  createdBy: UUID;
}

export interface TaxCasePatchRecord {
  status?: CaseStatus;
  itrFormCode?: string;
  selectedRegimeCode?: string;
  assignedPreparerId?: UUID;
  assignedReviewerId?: UUID;
  dueDate?: string;
}

export type CaseAssignmentRole = 'preparer' | 'reviewer' | 'either';

export interface TaxCaseListQuery {
  clientId?: UUID;
  periodCode?: string;
  status?: CaseStatus;
  /** When set, only cases where this user holds the requested assignment role. */
  assigneeId?: UUID;
  assigneeRole?: CaseAssignmentRole;
  cursor?: string;
  limit: number;
}

export interface TaxCasePage {
  rows: TaxCaseRecord[];
  nextCursor: string | null;
}

/** Persistence port. Implementations must scope every statement to `firmId`. */
export interface TaxCaseRepository {
  create(input: NewTaxCaseRecord): Promise<TaxCaseRecord>;
  findById(firmId: UUID, caseId: UUID): Promise<TaxCaseRecord | null>;
  list(firmId: UUID, query: TaxCaseListQuery): Promise<TaxCasePage>;
  /** Returns null when no row matched the id or the expected version. */
  update(
    firmId: UUID,
    caseId: UUID,
    patch: TaxCasePatchRecord,
    expectedVersion: number,
  ): Promise<TaxCaseRecord | null>;
  findPeriodByCode(periodCode: string): Promise<TaxPeriodRecord | null>;
  clientExists(firmId: UUID, clientId: UUID): Promise<boolean>;
  hasActiveMembership(firmId: UUID, userId: UUID, roles: readonly string[]): Promise<boolean>;
}

export interface TaxCaseCreateInput {
  clientId: UUID;
  periodCode: string;
  purpose: CasePurpose;
  assignedPreparerId?: UUID;
  assignedReviewerId?: UUID;
}

export interface TaxCasePatchInput {
  status?: CaseStatus;
  itrFormCode?: string;
  selectedRegimeCode?: string;
  assignedPreparerId?: UUID;
  assignedReviewerId?: UUID;
  dueDate?: string;
}

export interface TaxCaseView {
  id: UUID;
  clientId: UUID;
  periodCode: string;
  framework: LawFramework;
  purpose: CasePurpose;
  status: CaseStatus;
  itrFormCode: string | null;
  selectedRegimeCode: string | null;
  assignedPreparerId: UUID | null;
  assignedReviewerId: UUID | null;
  caseReference: string | null;
  dueDate: string | null;
  version: number;
  createdAt: string;
  etag: string;
}

export interface TaxCasePageView {
  items: TaxCaseView[];
  nextCursor: string | null;
}

/**
 * Product workflow transitions only. Approval (APPROVED), filing (FILED) and
 * closure are driven by their own audited workflows, never by a case PATCH.
 */
export const CASE_STATUS_TRANSITIONS: Readonly<Record<CaseStatus, readonly CaseStatus[]>> =
  Object.freeze({
    DRAFT: ['COLLECTING', 'ON_HOLD', 'CANCELLED'],
    COLLECTING: ['PROCESSING', 'CLARIFICATION', 'ON_HOLD', 'CANCELLED'],
    PROCESSING: ['READY_FOR_REVIEW', 'CLARIFICATION', 'ON_HOLD', 'CANCELLED'],
    CLARIFICATION: ['COLLECTING', 'PROCESSING', 'ON_HOLD', 'CANCELLED'],
    READY_FOR_REVIEW: ['UNDER_REVIEW', 'CLARIFICATION', 'ON_HOLD', 'CANCELLED'],
    UNDER_REVIEW: ['READY_FOR_REVIEW', 'CLARIFICATION', 'ON_HOLD', 'CANCELLED'],
    ON_HOLD: ['COLLECTING', 'CANCELLED'],
    APPROVED: [],
    RETURN_PREPARED: [],
    FILED: [],
    CLOSED: [],
    CANCELLED: [],
  });

const LOCKED_STATUSES: readonly CaseStatus[] = Object.freeze([
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'CANCELLED',
]);

const PREPARER_ROLES: readonly string[] = Object.freeze(['TAX_PREPARER', 'PARTNER', 'ADMIN']);
/** ADMIN is excluded: administrative rights do not confer approval authority (ADR-024). */
const REVIEWER_ROLES: readonly string[] = Object.freeze(['REVIEWER', 'PARTNER']);

const CASE_PURPOSES: readonly CasePurpose[] = Object.freeze([
  'ORIGINAL',
  'BELATED',
  'REVISED',
  'UPDATED',
  'RECTIFICATION',
  'REASSESSMENT',
  'OTHER',
]);

const CASE_STATUSES: readonly CaseStatus[] = Object.freeze([
  'DRAFT',
  'COLLECTING',
  'PROCESSING',
  'CLARIFICATION',
  'READY_FOR_REVIEW',
  'UNDER_REVIEW',
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'ON_HOLD',
  'CANCELLED',
]);

const CASE_ASSIGNMENT_ROLES: readonly CaseAssignmentRole[] = Object.freeze([
  'preparer',
  'reviewer',
  'either',
]);

const PERIOD_CODE_PATTERN = /^[A-Za-z0-9_-]{4,24}$/;
const ITR_FORM_PATTERN = /^ITR-[1-7]$/;
const REGIME_CODE_PATTERN = /^[A-Z0-9_]{3,40}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function invalid(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', `Invalid ${path}`, [
    { path, code: 'INVALID_VALUE', message },
  ]);
}

function toView(record: TaxCaseRecord): TaxCaseView {
  return {
    id: record.id,
    clientId: record.clientId,
    periodCode: record.periodCode,
    framework: record.framework,
    purpose: record.purpose,
    status: record.status,
    itrFormCode: record.itrFormCode,
    selectedRegimeCode: record.selectedRegimeCode,
    assignedPreparerId: record.assignedPreparerId,
    assignedReviewerId: record.assignedReviewerId,
    caseReference: record.caseReference,
    dueDate: record.dueDate,
    version: record.version,
    createdAt: record.createdAt,
    etag: String(record.version),
  };
}

export class TaxCaseService {
  constructor(private readonly repository: TaxCaseRepository) {}

  async create(actor: ActorContext, input: TaxCaseCreateInput): Promise<TaxCaseView> {
    if (!CASE_PURPOSES.includes(input.purpose)) invalid('/purpose', 'Unknown case purpose');
    const periodCode = input.periodCode.trim();
    if (!PERIOD_CODE_PATTERN.test(periodCode))
      invalid('/periodCode', 'periodCode has an invalid format');

    const period = await this.repository.findPeriodByCode(periodCode);
    if (!period) {
      invalid('/periodCode', `Tax period ${periodCode} is not available`);
    }
    if (!period.isOpenForNewCases) {
      throw new ServiceError('CONFLICT', `Tax period ${periodCode} is closed for new cases`);
    }

    if (!(await this.repository.clientExists(actor.firmId, input.clientId))) {
      throw new ServiceError(
        'NOT_FOUND',
        `Client ${input.clientId} was not found in the authenticated firm`,
      );
    }

    await this.assertAssignment(actor.firmId, input.assignedPreparerId, 'preparer');
    await this.assertAssignment(actor.firmId, input.assignedReviewerId, 'reviewer');
    if (
      input.assignedPreparerId !== undefined &&
      input.assignedPreparerId === input.assignedReviewerId
    ) {
      invalid('/assignedReviewerId', 'The preparer cannot also be the reviewer of the same case');
    }

    const record = await this.repository.create({
      firmId: actor.firmId,
      clientId: input.clientId,
      taxPeriodId: period.id,
      purpose: input.purpose,
      assignedPreparerId: input.assignedPreparerId ?? null,
      assignedReviewerId: input.assignedReviewerId ?? null,
      createdBy: actor.userId,
    });
    return toView(record);
  }

  async list(actor: ActorContext, query: TaxCaseListQuery): Promise<TaxCasePageView> {
    if (query.status !== undefined && !CASE_STATUSES.includes(query.status)) {
      invalid('/status', 'Unknown case status');
    }
    if (query.assigneeRole !== undefined) {
      if (!CASE_ASSIGNMENT_ROLES.includes(query.assigneeRole)) {
        invalid('/assignedRole', 'assignedRole must be preparer, reviewer or either');
      }
      if (query.assigneeId === undefined) {
        invalid('/assignedRole', 'assignedRole requires an assignee filter');
      }
    }
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const page = await this.repository.list(actor.firmId, { ...query, limit });
    return { items: page.rows.map(toView), nextCursor: page.nextCursor };
  }

  async get(actor: ActorContext, caseId: UUID): Promise<TaxCaseView> {
    const record = await this.repository.findById(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', `Tax case ${caseId} was not found`);
    return toView(record);
  }

  async update(
    actor: ActorContext,
    caseId: UUID,
    patch: TaxCasePatchInput,
    ifMatch: string,
  ): Promise<TaxCaseView> {
    if (Object.keys(patch).length === 0) {
      invalid('/body', 'At least one patch field is required');
    }
    const expectedVersion = Number(ifMatch.trim().replace(/^W\//, '').replace(/^"|"$/g, ''));
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      invalid('/If-Match', 'If-Match must carry the current numeric case version');
    }

    const current = await this.repository.findById(actor.firmId, caseId);
    if (!current) throw new ServiceError('NOT_FOUND', `Tax case ${caseId} was not found`);
    if (LOCKED_STATUSES.includes(current.status)) {
      throw new ServiceError(
        'CONFLICT',
        `Case ${caseId} is ${current.status}; approved and filed cases are immutable`,
      );
    }

    const update: TaxCasePatchRecord = {};

    if (patch.status !== undefined) {
      if (!CASE_STATUSES.includes(patch.status)) invalid('/status', 'Unknown case status');
      if (patch.status !== current.status) {
        const allowed = CASE_STATUS_TRANSITIONS[current.status];
        if (!allowed.includes(patch.status)) {
          throw new ServiceError(
            'CONFLICT',
            `Case cannot move from ${current.status} to ${patch.status}`,
          );
        }
        update.status = patch.status;
      }
    }

    if (patch.itrFormCode !== undefined) {
      const code = patch.itrFormCode.trim().toUpperCase();
      if (!ITR_FORM_PATTERN.test(code)) invalid('/itrFormCode', 'itrFormCode must be ITR-1..ITR-7');
      update.itrFormCode = code;
    }
    if (patch.selectedRegimeCode !== undefined) {
      const code = patch.selectedRegimeCode.trim().toUpperCase();
      if (!REGIME_CODE_PATTERN.test(code)) {
        invalid('/selectedRegimeCode', 'selectedRegimeCode has an invalid format');
      }
      update.selectedRegimeCode = code;
    }
    if (patch.dueDate !== undefined) {
      if (!ISO_DATE_PATTERN.test(patch.dueDate) || Number.isNaN(Date.parse(patch.dueDate))) {
        invalid('/dueDate', 'dueDate must be YYYY-MM-DD');
      }
      update.dueDate = patch.dueDate;
    }

    if (patch.assignedPreparerId !== undefined) {
      await this.assertAssignment(actor.firmId, patch.assignedPreparerId, 'preparer');
      update.assignedPreparerId = patch.assignedPreparerId;
    }
    if (patch.assignedReviewerId !== undefined) {
      await this.assertAssignment(actor.firmId, patch.assignedReviewerId, 'reviewer');
      update.assignedReviewerId = patch.assignedReviewerId;
    }

    const preparer = update.assignedPreparerId ?? current.assignedPreparerId;
    const reviewer = update.assignedReviewerId ?? current.assignedReviewerId;
    if (preparer !== null && reviewer !== null && preparer === reviewer) {
      invalid('/assignedReviewerId', 'The preparer cannot also be the reviewer of the same case');
    }

    const updated = await this.repository.update(actor.firmId, caseId, update, expectedVersion);
    if (updated) return toView(updated);
    throw new ServiceError(
      'PRECONDITION_FAILED',
      'The case changed since it was read; reload and retry with the current version',
    );
  }

  private async assertAssignment(
    firmId: UUID,
    userId: UUID | undefined,
    kind: 'preparer' | 'reviewer',
  ): Promise<void> {
    if (userId === undefined) return;
    const roles = kind === 'preparer' ? PREPARER_ROLES : REVIEWER_ROLES;
    if (!(await this.repository.hasActiveMembership(firmId, userId, roles))) {
      invalid(
        kind === 'preparer' ? '/assignedPreparerId' : '/assignedReviewerId',
        `The ${kind} must be an active firm member with role ${roles.join(' or ')}`,
      );
    }
  }
}

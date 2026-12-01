import type { UUID } from '@taxsuite/domain';
import { ServiceError, type ActorContext } from './errors';
import { LOCKED_CASE_STATUSES } from './tax-inputs';
import type { TaxCaseRepository } from './tax-cases';

/**
 * Cross-year TDS ledger: tax deducted in one year whose credit is claimable in another.
 *
 * Legal basis: Income-tax Rules, 1962, rule 37BA (credit for tax deducted at source). The rule text
 * is NOT collected in knowledge-base/02_Rules/1962_Rules (status NOT_COLLECTED), so no sub-rule is
 * quoted or relied on. The ledger's fields follow the ITR Schedule TDS2 columns "Financial year in
 * which TDS deducted", "TDS b/f" and "TDS Credit being carried forward" (ITR-2 AY 2026-27 schema,
 * definition BroughtFwdTDSAmt). ASSUMPTION_OWNER_UNVERIFIED: the ledger is a reminder; it does not
 * decide entitlement, creates no tax credit by itself, and the Act 2025 / Rules 2026 equivalent is
 * not identified.
 */
export const TDS_CROSS_YEAR_RULE_BASIS = 'Income-tax Rules, 1962, rule 37BA';
export const TDS_CROSS_YEAR_STATUSES = ['OPEN', 'CLAIMED', 'WITHDRAWN'] as const;
export type TdsCrossYearStatus = (typeof TDS_CROSS_YEAR_STATUSES)[number];

export interface TdsCrossYearRecord {
  id: UUID;
  clientId: UUID;
  originCaseId: UUID;
  deductedPeriodCode: string;
  claimablePeriodCode: string;
  deductorTan: string;
  deductorName: string;
  sectionCode: string;
  amountDeducted: string;
  reason: string;
  ruleBasis: string;
  status: TdsCrossYearStatus;
  claimedCaseId: UUID | null;
  claimedTaxCreditId: UUID | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TdsCrossYearCreateInput {
  claimablePeriodCode: string;
  deductorTan: string;
  deductorName: string;
  sectionCode: string;
  amountDeducted: string;
  reason: string;
}

export interface TdsCrossYearUpdateInput {
  status: 'CLAIMED' | 'WITHDRAWN';
  claimedCaseId?: UUID;
  claimedTaxCreditId?: UUID | null;
}

export interface TdsCrossYearView {
  /** Entries recorded from this case: TDS deducted in this case's year, claimable elsewhere. */
  deferred: TdsCrossYearRecord[];
  /** Entries from other years of the same client that are claimable in this case's period. */
  incoming: TdsCrossYearRecord[];
}

export interface TdsCrossYearRepository {
  insert(input: {
    firmId: UUID;
    clientId: UUID;
    originCaseId: UUID;
    deductedPeriodCode: string;
    input: TdsCrossYearCreateInput;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TdsCrossYearRecord>;
  list(firmId: UUID, clientId: UUID, caseId: UUID, periodCode: string): Promise<TdsCrossYearView>;
  findById(firmId: UUID, entryId: UUID): Promise<TdsCrossYearRecord | null>;
  /** Null when the version no longer matches. */
  update(input: {
    firmId: UUID;
    entryId: UUID;
    expectedVersion: number;
    status: 'CLAIMED' | 'WITHDRAWN';
    claimedCaseId: UUID | null;
    claimedTaxCreditId: UUID | null;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TdsCrossYearRecord | null>;
}

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
const TAN = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
const SECTION = /^[0-9A-Za-z()]{1,12}$/;
const PERIOD = /^[A-Za-z0-9][A-Za-z0-9-]{2,23}$/;

function invalid(path: string, message: string): ServiceError {
  return new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

/** Normalises to exactly two decimals; the amount stays a decimal string (R6). */
export function normaliseCrossYearAmount(value: string): string {
  if (!MONEY.test(value))
    throw invalid('/amountDeducted', 'amountDeducted must be a decimal amount');
  const [whole = '0', fraction = ''] = value.split('.');
  return `${whole}.${(fraction + '00').slice(0, 2)}`;
}

export class TdsCrossYearService {
  constructor(
    private readonly repository: TdsCrossYearRepository,
    private readonly cases: TaxCaseRepository,
  ) {}

  async list(actor: ActorContext, caseId: UUID): Promise<TdsCrossYearView> {
    const taxCase = await this.requireCase(actor, caseId, false);
    return this.repository.list(actor.firmId, taxCase.clientId, caseId, taxCase.periodCode);
  }

  async create(
    actor: ActorContext,
    caseId: UUID,
    input: TdsCrossYearCreateInput,
  ): Promise<TdsCrossYearRecord> {
    const taxCase = await this.requireCase(actor, caseId, true);
    const clean: TdsCrossYearCreateInput = {
      claimablePeriodCode: input.claimablePeriodCode.trim(),
      deductorTan: input.deductorTan.trim().toUpperCase(),
      deductorName: input.deductorName.trim(),
      sectionCode: input.sectionCode.trim(),
      amountDeducted: normaliseCrossYearAmount(input.amountDeducted.trim()),
      reason: input.reason.trim(),
    };
    if (!PERIOD.test(clean.claimablePeriodCode)) {
      throw invalid('/claimablePeriodCode', 'claimablePeriodCode is not a period code');
    }
    if (clean.claimablePeriodCode === taxCase.periodCode) {
      throw invalid(
        '/claimablePeriodCode',
        'The claimable period must differ from the year in which the tax was deducted',
      );
    }
    if (!TAN.test(clean.deductorTan)) throw invalid('/deductorTan', 'deductorTan is not a TAN');
    if (!SECTION.test(clean.sectionCode)) throw invalid('/sectionCode', 'sectionCode is not valid');
    if (clean.deductorName.length < 1 || clean.deductorName.length > 200) {
      throw invalid('/deductorName', 'deductorName must contain 1 to 200 characters');
    }
    if (clean.reason.length < 5 || clean.reason.length > 1000) {
      throw invalid('/reason', 'reason must contain 5 to 1000 characters');
    }
    if (/^0+(\.0+)?$/.test(clean.amountDeducted)) {
      throw invalid('/amountDeducted', 'amountDeducted must be greater than zero');
    }
    return this.repository.insert({
      firmId: actor.firmId,
      clientId: taxCase.clientId,
      originCaseId: caseId,
      deductedPeriodCode: taxCase.periodCode,
      input: clean,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  /**
   * Marks an open entry claimed (after the preparer posted it as a tax credit in the claimable
   * year's case) or withdrawn. It never creates a tax credit itself, and a closed entry cannot
   * be reopened: record a new one instead.
   */
  async update(
    actor: ActorContext,
    caseId: UUID,
    entryId: UUID,
    input: TdsCrossYearUpdateInput,
    expectedVersion: number,
  ): Promise<TdsCrossYearRecord> {
    const taxCase = await this.requireCase(actor, caseId, false);
    const entry = await this.repository.findById(actor.firmId, entryId);
    const visible =
      entry !== null &&
      entry.clientId === taxCase.clientId &&
      (entry.originCaseId === caseId || entry.claimablePeriodCode === taxCase.periodCode);
    if (!entry || !visible)
      throw new ServiceError('NOT_FOUND', 'Ledger entry not found in this case');
    if (entry.version !== expectedVersion) {
      throw new ServiceError('PRECONDITION_FAILED', 'The entry changed; refresh and retry');
    }
    if (entry.status !== 'OPEN') {
      throw new ServiceError('CONFLICT', `This entry is already ${entry.status}`);
    }
    let claimedCaseId: UUID | null = null;
    if (input.status === 'CLAIMED') {
      // Claiming happens in the claimable year's case and needs that case to be editable.
      if (entry.claimablePeriodCode !== taxCase.periodCode) {
        throw new ServiceError(
          'CONFLICT',
          `A credit can be claimed only in the case for period ${entry.claimablePeriodCode}`,
        );
      }
      if (LOCKED_CASE_STATUSES.has(taxCase.status)) {
        throw new ServiceError(
          'CONFLICT',
          `The case is ${taxCase.status} and its inputs are locked`,
        );
      }
      claimedCaseId = caseId;
    } else if (entry.originCaseId !== caseId) {
      throw new ServiceError('CONFLICT', 'Only the case that recorded an entry can withdraw it');
    }
    const updated = await this.repository.update({
      firmId: actor.firmId,
      entryId,
      expectedVersion,
      status: input.status,
      claimedCaseId,
      claimedTaxCreditId: input.status === 'CLAIMED' ? (input.claimedTaxCreditId ?? null) : null,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) {
      throw new ServiceError('PRECONDITION_FAILED', 'The entry changed; refresh and retry');
    }
    return updated;
  }

  private async requireCase(actor: ActorContext, caseId: UUID, editable: boolean) {
    const taxCase = await this.cases.findById(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (editable && LOCKED_CASE_STATUSES.has(taxCase.status)) {
      throw new ServiceError('CONFLICT', `The case is ${taxCase.status} and its inputs are locked`);
    }
    return taxCase;
  }
}

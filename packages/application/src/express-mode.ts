import { parseDecimal, type Decimal } from '@taxsuite/tax-engine';
import type { UUID } from '@taxsuite/domain';
import type { AuditLog } from './audit-log';
import { ServiceError, type ActorContext } from './errors';

/**
 * Express Mode: a firm-level policy that lets a senior reviewer validate, sign off and download an
 * eligible return in fewer clicks. It removes redundant steps only. Maker-checker (R13: a person
 * other than the preparer approves), the payload-hash binding and every server-side release gate
 * (R11, R14) stay exactly as they are; `FilingRecordsService.approvePackage` still runs in full.
 *
 * Fail safe: no policy row, a disabled policy, a missing limit, an unreadable fact or an unknown
 * value all make a return INELIGIBLE. Nothing here ever reads "unknown" as "fine".
 */

export interface FirmExpressPolicy {
  firmId: UUID;
  expressModeEnabled: boolean;
  /** Decimal string in INR. Null until the firm sets it; null means nobody is eligible. */
  expressIncomeLimit: string | null;
  version: number;
  /** False when the firm has never saved a policy; the defaults above are then in force. */
  persisted: boolean;
  updatedAt: string | null;
}

export interface FirmExpressPolicyInput {
  expressModeEnabled?: boolean;
  expressIncomeLimit?: string | null;
}

export interface FirmExpressPolicyRepository {
  find(firmId: UUID): Promise<FirmExpressPolicy | null>;
  /**
   * Inserts the first row when `expectedVersion` is null, otherwise updates only when the stored
   * version still matches. Returns null when the version no longer matches.
   */
  save(input: {
    firmId: UUID;
    actorId: UUID;
    expressModeEnabled: boolean;
    expressIncomeLimit: string | null;
    expectedVersion: number | null;
  }): Promise<FirmExpressPolicy | null>;
}

/** Roles that may edit the policy: the holders of admin:manage (ADMIN and PARTNER). */
export const EXPRESS_POLICY_EDITOR_ROLES: readonly string[] = Object.freeze(['ADMIN', 'PARTNER']);
/**
 * Roles that may use Express sign-off. ADMIN is excluded because administrative rights do not
 * confer approval authority (ADR-024); the approve endpoint also needs package:approve.
 */
export const EXPRESS_SENIOR_ROLES: readonly string[] = Object.freeze(['REVIEWER', 'PARTNER']);
/** Forms Express Mode may ever apply to. ITR-2, ITR-3 and ITR-5 always take the strict flow. */
export const EXPRESS_ELIGIBLE_FORMS: readonly string[] = Object.freeze(['ITR-1', 'ITR-4']);

const LIMIT = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;

export const DEFAULT_EXPRESS_POLICY = (firmId: UUID): FirmExpressPolicy => ({
  firmId,
  expressModeEnabled: false,
  expressIncomeLimit: null,
  version: 0,
  persisted: false,
  updatedAt: null,
});

export class FirmExpressPolicyService {
  constructor(
    private readonly repository: FirmExpressPolicyRepository,
    private readonly audit: AuditLog,
  ) {}

  /** Any signed-in member may read the policy so the panel can explain itself. */
  async get(actor: ActorContext): Promise<FirmExpressPolicy> {
    return (await this.repository.find(actor.firmId)) ?? DEFAULT_EXPRESS_POLICY(actor.firmId);
  }

  async update(
    actor: ActorContext & { roles: readonly string[] },
    input: FirmExpressPolicyInput,
    expectedVersion: number,
  ): Promise<FirmExpressPolicy> {
    if (!actor.roles.some((role) => EXPRESS_POLICY_EDITOR_ROLES.includes(role))) {
      throw new ServiceError('FORBIDDEN', 'Only an administrator or partner can edit Express Mode');
    }
    const before = await this.get(actor);
    if (before.version !== expectedVersion) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'The Express Mode policy changed; reload it and try again',
      );
    }
    if (input.expressModeEnabled === undefined && input.expressIncomeLimit === undefined) {
      throw new ServiceError('VALIDATION_FAILED', 'Nothing to change', [
        { path: '/', code: 'EMPTY_PATCH', message: 'Send at least one policy field' },
      ]);
    }
    const limit =
      input.expressIncomeLimit === undefined ? before.expressIncomeLimit : input.expressIncomeLimit;
    if (limit !== null && !LIMIT.test(limit)) {
      throw new ServiceError('VALIDATION_FAILED', 'Invalid expressIncomeLimit', [
        {
          path: '/expressIncomeLimit',
          code: 'INVALID_VALUE',
          message: 'Use a non-negative rupee amount with at most two decimals, or null',
        },
      ]);
    }
    const enabled = input.expressModeEnabled ?? before.expressModeEnabled;
    // Enabling without a limit would silently make every return ineligible; say so up front.
    if (enabled && limit === null) {
      throw new ServiceError('VALIDATION_FAILED', 'Set an income limit before enabling Express Mode', [
        {
          path: '/expressIncomeLimit',
          code: 'REQUIRED',
          message: 'Express Mode needs a total-income limit; without one no return is eligible',
        },
      ]);
    }
    const saved = await this.repository.save({
      firmId: actor.firmId,
      actorId: actor.userId,
      expressModeEnabled: enabled,
      expressIncomeLimit: limit,
      expectedVersion: before.persisted ? before.version : null,
    });
    if (!saved) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'The Express Mode policy changed; reload it and try again',
      );
    }
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      entityType: 'firm_express_policy',
      entityId: actor.firmId,
      actionCode: 'EXPRESS_POLICY_UPDATED',
      before: {
        expressModeEnabled: before.expressModeEnabled,
        expressIncomeLimit: before.expressIncomeLimit,
        version: before.version,
      },
      after: {
        expressModeEnabled: saved.expressModeEnabled,
        expressIncomeLimit: saved.expressIncomeLimit,
        version: saved.version,
      },
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return saved;
  }
}

/* ------------------------------------------------------------------ eligibility */

export type ExpressReasonCode =
  | 'POLICY_DISABLED'
  | 'LIMIT_NOT_SET'
  | 'FORM_NOT_ELIGIBLE'
  | 'PACKAGE_SUPERSEDED'
  | 'CAPITAL_GAINS'
  | 'CAPITAL_GAINS_UNKNOWN'
  | 'RECONCILIATION_OPEN'
  | 'RECONCILIATION_UNKNOWN'
  | 'READINESS_BLOCKING'
  | 'READINESS_UNKNOWN'
  | 'VALIDATION_NOT_PASSED'
  | 'INCOME_UNKNOWN'
  | 'INCOME_OVER_LIMIT'
  | 'ACTOR_NOT_SENIOR'
  | 'ACTOR_IS_PREPARER';

export interface ExpressReason {
  code: ExpressReasonCode;
  message: string;
}

export interface ExpressEligibilityFacts {
  policy: Pick<FirmExpressPolicy, 'expressModeEnabled' | 'expressIncomeLimit'>;
  formCode: string;
  /** False when a newer package version exists. */
  packageCurrent: boolean;
  /** PASSED and PASSED_WITH_WARNINGS count as passed, as the server's own gate does. */
  validationStatus: 'NOT_RUN' | 'PASSED' | 'PASSED_WITH_WARNINGS' | 'FAILED';
  /** Total income from the calculation run the package was frozen from; null when unavailable. */
  totalIncome: string | null;
  /** Null when capital gains could not be established (treated as ineligible). */
  hasCapitalGains: boolean | null;
  /** Null when readiness could not be read. */
  readiness: {
    blockingCount: number;
    /** False when the reconciliation state could not be read. */
    reconciliationReadable: boolean;
    /** Readiness item ids for escalated, unresolved or failed reconciliations. */
    openReconciliationItemIds: readonly string[];
  } | null;
  packageCreatedBy: string | null;
  actor: { userId: string; roles: readonly string[] };
}

export interface ExpressEligibility {
  /** True only when the policy and the return qualify and this actor may use Express. */
  eligible: boolean;
  /** True when the return itself qualifies, ignoring who is asking. */
  returnEligible: boolean;
  policyEnabled: boolean;
  reasons: ExpressReason[];
}

/**
 * ASSUMPTION (register EXPRESS-001): a validation that PASSED_WITH_WARNINGS is "passed", matching
 * the approve and download gates. Strict-less-than on the limit: income equal to the limit is not
 * eligible. Both are owner-verifiable policy choices, not tax law.
 */
export function evaluateExpressEligibility(facts: ExpressEligibilityFacts): ExpressEligibility {
  const reasons: ExpressReason[] = [];
  const add = (code: ExpressReasonCode, message: string) => reasons.push({ code, message });

  if (!facts.policy.expressModeEnabled) {
    add('POLICY_DISABLED', 'Express Mode is switched off for this firm.');
  }
  const limit = parseMoney(facts.policy.expressIncomeLimit);
  if (facts.policy.expressModeEnabled && limit === null) {
    add('LIMIT_NOT_SET', 'The firm has not set an Express Mode total-income limit.');
  }
  if (!EXPRESS_ELIGIBLE_FORMS.includes(facts.formCode)) {
    add('FORM_NOT_ELIGIBLE', `${facts.formCode} always takes the full sign-off flow.`);
  }
  if (!facts.packageCurrent) {
    add('PACKAGE_SUPERSEDED', 'A newer package version exists.');
  }
  if (facts.hasCapitalGains === null) {
    add('CAPITAL_GAINS_UNKNOWN', 'Capital gains could not be ruled out.');
  } else if (facts.hasCapitalGains) {
    add('CAPITAL_GAINS', 'The return has capital gains or capital transactions.');
  }
  if (facts.readiness === null) {
    add('READINESS_UNKNOWN', 'Case readiness could not be read.');
  } else {
    if (facts.readiness.blockingCount > 0) {
      add(
        'READINESS_BLOCKING',
        `${facts.readiness.blockingCount} blocking readiness item(s) are still open.`,
      );
    }
    if (!facts.readiness.reconciliationReadable) {
      add('RECONCILIATION_UNKNOWN', 'Reconciliation status could not be read.');
    } else if (facts.readiness.openReconciliationItemIds.length > 0) {
      add('RECONCILIATION_OPEN', 'Reconciliation differences or escalations are still open.');
    }
  }
  if (facts.validationStatus !== 'PASSED' && facts.validationStatus !== 'PASSED_WITH_WARNINGS') {
    add(
      'VALIDATION_NOT_PASSED',
      facts.validationStatus === 'FAILED'
        ? 'Schema validation failed.'
        : 'Schema validation has not been run on this package.',
    );
  }
  const income = parseMoney(facts.totalIncome);
  if (income === null) {
    add('INCOME_UNKNOWN', 'Total income could not be read from the computation.');
  } else if (limit !== null && !income.lessThan(limit)) {
    add('INCOME_OVER_LIMIT', 'Total income is at or above the firm Express Mode limit.');
  }

  const returnEligible = reasons.length === 0;

  if (!facts.actor.roles.some((role) => EXPRESS_SENIOR_ROLES.includes(role))) {
    add('ACTOR_NOT_SENIOR', 'Only a reviewer or partner can use Express sign-off.');
  }
  if (facts.packageCreatedBy !== null && facts.packageCreatedBy === facts.actor.userId) {
    add('ACTOR_IS_PREPARER', 'You prepared this package, so someone else must sign it off.');
  }
  return {
    eligible: reasons.length === 0,
    returnEligible,
    policyEnabled: facts.policy.expressModeEnabled,
    reasons,
  };
}

function parseMoney(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined) return null;
  try {
    return parseDecimal(value);
  } catch {
    return null;
  }
}

/** Readiness item ids that mean a reconciliation difference, escalation or failure is open. */
export function openReconciliationItemIds(items: ReadonlyArray<{ id: string }>): string[] {
  return items
    .map((item) => item.id)
    .filter(
      (id) =>
        id.startsWith('RECONCILIATION_ESCALATED_') ||
        id.startsWith('RECONCILIATION_UNRESOLVED_') ||
        id.startsWith('RECONCILIATION_RUN_FAILED_'),
    );
}

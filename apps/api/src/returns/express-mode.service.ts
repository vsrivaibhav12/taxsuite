import { Inject, Injectable } from '@nestjs/common';
// Nest injects these through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CaseReadinessService,
  FirmExpressPolicyService,
  ServiceError,
  evaluateExpressEligibility,
  openReconciliationItemIds,
  type ExpressEligibilityFacts,
  type ExpressReason,
  type FirmExpressPolicy,
} from '@taxsuite/application';
import { insertAuditEvent, withTenant } from '@taxsuite/database';
import { isCapitalGainsLossHead, type UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { PG_POOL } from '../persistence/persistence.module.js';
// Nest injects the lifecycle service through constructor metadata, which needs the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { FilingRecordsService, type LifecycleActor } from './filing-records.service.js';

export interface ExpressEligibilityView {
  packageId: UUID;
  formCode: string;
  policy: { enabled: boolean; incomeLimit: string | null };
  /** True when Express sign-off would succeed right now for this person. */
  eligible: boolean;
  /**
   * True when Express would succeed once validation has run. Express runs validation itself, so
   * a package whose only open reason is "not validated yet" is available.
   */
  available: boolean;
  validationStatus: string;
  reasons: ExpressReason[];
}

interface PackageFacts {
  caseId: UUID;
  formCode: string;
  createdBy: string | null;
  totalIncome: string | null;
  hasCapitalGains: boolean | null;
}

/**
 * Gathers the facts for the pure eligibility function and runs the Express sign-off. Express
 * removes clicks only: approval still goes through `FilingRecordsService.approvePackage`, so the
 * preparer cannot approve their own package, MFA is required, the payload hash must match and every
 * release gate must be passed. Anything that cannot be read makes the return ineligible.
 */
@Injectable()
export class ExpressModeService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly lifecycle: FilingRecordsService,
    private readonly policies: FirmExpressPolicyService,
    private readonly readiness: CaseReadinessService,
  ) {}

  private async loadPackageFacts(firmId: UUID, packageId: UUID): Promise<PackageFacts> {
    return withTenant(this.pool, firmId, async (client) => {
      const pkg = await client.query<{
        tax_case_id: string;
        form_code: string;
        created_by: string | null;
        client_id: string;
        tax_period_id: string;
        total_income: string | null;
        gains_head: string | null;
      }>(
        `SELECT p.tax_case_id, p.form_code, p.created_by,
                c.client_id, c.tax_period_id,
                r.output_snapshot -> 'output' ->> 'totalIncome' AS total_income,
                r.output_snapshot -> 'output' -> 'incomeByHead' ->> 'CAPITAL_GAINS' AS gains_head
           FROM return_packages p
           JOIN tax_cases c ON c.id = p.tax_case_id
           LEFT JOIN calculation_runs r ON r.id = p.calculation_run_id
          WHERE c.firm_id = $1 AND p.id = $2`,
        [firmId, packageId],
      );
      const row = pkg.rows[0];
      if (!row) throw new ServiceError('NOT_FOUND', 'Return package not found');

      let hasCapitalGains: boolean | null;
      try {
        const items = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM income_items
            WHERE tax_case_id = $1 AND head_code = 'CAPITAL_GAINS'`,
          [row.tax_case_id],
        );
        const transactions = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM capital_transactions WHERE tax_case_id = $1`,
          [row.tax_case_id],
        );
        const losses = await client.query<{ loss_head_code: string }>(
          `SELECT loss_head_code FROM loss_balances
            WHERE client_id = $1 AND tax_period_id = $2 AND closing_amount > 0`,
          [row.client_id, row.tax_period_id],
        );
        const itemCount = Number(items.rows[0]?.n);
        const transactionCount = Number(transactions.rows[0]?.n);
        if (Number.isNaN(itemCount) || Number.isNaN(transactionCount)) {
          hasCapitalGains = null;
        } else {
          hasCapitalGains =
            itemCount !== 0 ||
            transactionCount !== 0 ||
            losses.rows.some((loss) => isCapitalGainsLossHead(loss.loss_head_code)) ||
            (row.gains_head !== null && Number(row.gains_head) !== 0);
        }
      } catch {
        hasCapitalGains = null;
      }
      return {
        caseId: row.tax_case_id,
        formCode: row.form_code,
        createdBy: row.created_by,
        totalIncome: row.total_income,
        hasCapitalGains,
      };
    });
  }

  private async gather(
    actor: LifecycleActor,
    packageId: UUID,
    policy: FirmExpressPolicy,
  ): Promise<{ facts: ExpressEligibilityFacts; caseId: UUID; validationStatus: string }> {
    const view = await this.lifecycle.getPackage(actor, packageId);
    const pkg = await this.loadPackageFacts(actor.firmId, packageId);

    let readiness: ExpressEligibilityFacts['readiness'];
    try {
      const assessed = await this.readiness.assess(actor, pkg.caseId);
      readiness = {
        blockingCount: assessed.counts.BLOCKING,
        reconciliationReadable: !assessed.items.some(
          (item) => item.id === 'RECONCILIATION_STATUS_UNAVAILABLE',
        ),
        openReconciliationItemIds: openReconciliationItemIds(assessed.items),
      };
    } catch {
      readiness = null;
    }

    return {
      caseId: pkg.caseId,
      validationStatus: view.validationStatus,
      facts: {
        policy,
        formCode: pkg.formCode,
        packageCurrent: view.current,
        validationStatus: view.validationStatus,
        totalIncome: pkg.totalIncome,
        hasCapitalGains: pkg.hasCapitalGains,
        readiness,
        packageCreatedBy: pkg.createdBy,
        actor: { userId: actor.userId, roles: actor.roles },
      },
    };
  }

  async eligibility(actor: LifecycleActor, packageId: UUID): Promise<ExpressEligibilityView> {
    const policy = await this.policies.get(actor);
    const { facts, validationStatus } = await this.gather(actor, packageId, policy);
    const strict = evaluateExpressEligibility(facts);
    // Express runs validation itself, so "not run yet" alone does not make it unavailable.
    const afterValidation =
      validationStatus === 'NOT_RUN'
        ? evaluateExpressEligibility({ ...facts, validationStatus: 'PASSED' })
        : strict;
    return {
      packageId,
      formCode: facts.formCode,
      policy: { enabled: policy.expressModeEnabled, incomeLimit: policy.expressIncomeLimit },
      eligible: strict.eligible,
      available: afterValidation.eligible,
      validationStatus,
      reasons: strict.reasons,
    };
  }

  private async audit(
    actor: LifecycleActor,
    packageId: UUID,
    caseId: UUID,
    actionCode: string,
    after: unknown,
    reason?: string,
  ): Promise<void> {
    await withTenant(this.pool, actor.firmId, (client) =>
      insertAuditEvent(client, {
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId,
        entityType: 'return_package',
        entityId: packageId,
        actionCode,
        after,
        ...(reason !== undefined ? { reason } : {}),
      }),
    );
  }

  /**
   * Validates (when not yet run), re-checks eligibility on the server and signs off through the
   * normal approval path. The caller then downloads through the normal gated endpoint.
   */
  async expressApprove(
    actor: LifecycleActor,
    packageId: UUID,
    input: { payloadSha256: string; note?: string },
  ) {
    const policy = await this.policies.get(actor);
    let gathered = await this.gather(actor, packageId, policy);

    if (gathered.validationStatus === 'NOT_RUN') {
      // Only worth running when nothing else already rules the return out.
      const preview = evaluateExpressEligibility({ ...gathered.facts, validationStatus: 'PASSED' });
      if (preview.eligible) {
        await this.lifecycle.validatePackage(actor, packageId);
        gathered = await this.gather(actor, packageId, policy);
      }
    }
    const decision = evaluateExpressEligibility(gathered.facts);
    if (!decision.eligible) {
      await this.audit(
        actor,
        packageId,
        gathered.caseId,
        'PACKAGE_EXPRESS_REFUSED',
        {
          reasonCodes: decision.reasons.map((reason) => reason.code),
          policyVersion: policy.version,
        },
        'EXPRESS_NOT_ELIGIBLE',
      );
      throw new ServiceError(
        'CONFLICT',
        'Express sign-off is not available for this return; use the full sign-off flow',
        decision.reasons.map((reason) => ({
          path: '/express',
          code: reason.code,
          message: reason.message,
        })),
      );
    }

    const view = await this.lifecycle.approvePackage(actor, packageId, {
      decision: 'APPROVE',
      note: input.note && input.note.trim().length >= 5 ? input.note.trim() : 'Express sign-off',
      payloadSha256: input.payloadSha256,
    });
    await this.audit(actor, packageId, gathered.caseId, 'PACKAGE_EXPRESS_APPROVED', {
      payloadSha256: view.payloadSha256,
      packageVersion: view.packageVersion,
      policyVersion: policy.version,
      incomeLimit: policy.expressIncomeLimit,
    });
    return view;
  }
}

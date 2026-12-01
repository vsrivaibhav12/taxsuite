import { describe, expect, it } from 'vitest';
import {
  FirmExpressPolicyService,
  evaluateExpressEligibility,
  openReconciliationItemIds,
  type ExpressEligibilityFacts,
  type FirmExpressPolicy,
  type FirmExpressPolicyRepository,
} from './express-mode';

const FIRM = '11111111-1111-4111-8111-111111111111';
const PARTNER = '22222222-2222-4222-8222-222222222222';
const PREPARER = '33333333-3333-4333-8333-333333333333';

function facts(overrides: Partial<ExpressEligibilityFacts> = {}): ExpressEligibilityFacts {
  return {
    policy: { expressModeEnabled: true, expressIncomeLimit: '2000000.00' },
    formCode: 'ITR-1',
    packageCurrent: true,
    validationStatus: 'PASSED',
    totalIncome: '850000.00',
    hasCapitalGains: false,
    readiness: { blockingCount: 0, reconciliationReadable: true, openReconciliationItemIds: [] },
    packageCreatedBy: PREPARER,
    actor: { userId: PARTNER, roles: ['PARTNER'] },
    ...overrides,
  };
}

function codes(input: ExpressEligibilityFacts): string[] {
  return evaluateExpressEligibility(input).reasons.map((reason) => reason.code);
}

describe('express eligibility', () => {
  it('accepts an ITR-1 or ITR-4 return that clears every condition', () => {
    for (const formCode of ['ITR-1', 'ITR-4']) {
      expect(evaluateExpressEligibility(facts({ formCode }))).toMatchObject({
        eligible: true,
        returnEligible: true,
        reasons: [],
      });
    }
  });

  it('accepts a validation that passed with warnings', () => {
    expect(codes(facts({ validationStatus: 'PASSED_WITH_WARNINGS' }))).toEqual([]);
  });

  it.each(['ITR-2', 'ITR-3', 'ITR-5', 'ITR-6'])('keeps %s on the strict flow', (formCode) => {
    expect(codes(facts({ formCode }))).toEqual(['FORM_NOT_ELIGIBLE']);
  });

  it('is refused when the policy is disabled', () => {
    const off = facts({ policy: { expressModeEnabled: false, expressIncomeLimit: '2000000' } });
    expect(codes(off)).toEqual(['POLICY_DISABLED']);
  });

  it('never treats a missing limit as unlimited', () => {
    const noLimit = facts({ policy: { expressModeEnabled: true, expressIncomeLimit: null } });
    expect(codes(noLimit)).toEqual(['LIMIT_NOT_SET']);
  });

  it('uses a strict less-than on the income limit', () => {
    expect(codes(facts({ totalIncome: '1999999.99' }))).toEqual([]);
    expect(codes(facts({ totalIncome: '2000000.00' }))).toEqual(['INCOME_OVER_LIMIT']);
    expect(codes(facts({ totalIncome: '2000000.01' }))).toEqual(['INCOME_OVER_LIMIT']);
  });

  it('refuses when total income is missing or not a plain decimal', () => {
    expect(codes(facts({ totalIncome: null }))).toEqual(['INCOME_UNKNOWN']);
    expect(codes(facts({ totalIncome: '1e6' }))).toEqual(['INCOME_UNKNOWN']);
    expect(codes(facts({ totalIncome: 'NaN' }))).toEqual(['INCOME_UNKNOWN']);
  });

  it('refuses capital gains and an unknown capital-gains state', () => {
    expect(codes(facts({ hasCapitalGains: true }))).toEqual(['CAPITAL_GAINS']);
    expect(codes(facts({ hasCapitalGains: null }))).toEqual(['CAPITAL_GAINS_UNKNOWN']);
  });

  it('refuses open reconciliation, unreadable reconciliation and blocking readiness', () => {
    const readiness = (
      blockingCount: number,
      reconciliationReadable: boolean,
      openReconciliationItemIds: string[],
    ) => ({ blockingCount, reconciliationReadable, openReconciliationItemIds });
    expect(
      codes(facts({ readiness: readiness(0, true, ['RECONCILIATION_ESCALATED_AIS']) })),
    ).toEqual(['RECONCILIATION_OPEN']);
    expect(codes(facts({ readiness: readiness(0, false, []) }))).toEqual([
      'RECONCILIATION_UNKNOWN',
    ]);
    expect(codes(facts({ readiness: readiness(2, true, []) }))).toEqual(['READINESS_BLOCKING']);
    expect(codes(facts({ readiness: null }))).toEqual(['READINESS_UNKNOWN']);
  });

  it('requires validation to have passed', () => {
    expect(codes(facts({ validationStatus: 'NOT_RUN' }))).toEqual(['VALIDATION_NOT_PASSED']);
    expect(codes(facts({ validationStatus: 'FAILED' }))).toEqual(['VALIDATION_NOT_PASSED']);
  });

  it('refuses a superseded package', () => {
    expect(codes(facts({ packageCurrent: false }))).toEqual(['PACKAGE_SUPERSEDED']);
  });

  it('keeps maker-checker: the preparer and non-senior roles never qualify', () => {
    const own = evaluateExpressEligibility(facts({ packageCreatedBy: PARTNER }));
    expect(own.eligible).toBe(false);
    expect(own.returnEligible).toBe(true);
    expect(own.reasons.map((reason) => reason.code)).toEqual(['ACTOR_IS_PREPARER']);
    for (const role of ['ADMIN', 'TAX_PREPARER', 'AUDITOR', 'READ_ONLY'] as const) {
      expect(codes(facts({ actor: { userId: PARTNER, roles: [role] } }))).toEqual([
        'ACTOR_NOT_SENIOR',
      ]);
    }
    expect(codes(facts({ actor: { userId: PARTNER, roles: ['REVIEWER'] } }))).toEqual([]);
  });

  it('reports every reason at once', () => {
    expect(
      codes(
        facts({
          formCode: 'ITR-2',
          hasCapitalGains: true,
          totalIncome: '9000000',
          validationStatus: 'FAILED',
        }),
      ),
    ).toEqual(['FORM_NOT_ELIGIBLE', 'CAPITAL_GAINS', 'VALIDATION_NOT_PASSED', 'INCOME_OVER_LIMIT']);
  });

  it('picks reconciliation readiness items out by id', () => {
    expect(
      openReconciliationItemIds([
        { id: 'RECONCILIATION_ESCALATED_AIS' },
        { id: 'RECONCILIATION_UNRESOLVED_TDS' },
        { id: 'RECONCILIATION_RUN_FAILED_AIS' },
        { id: 'DOCUMENTS_BLOCKING' },
        { id: 'RECONCILIATION_STATUS_UNAVAILABLE' },
      ]),
    ).toEqual([
      'RECONCILIATION_ESCALATED_AIS',
      'RECONCILIATION_UNRESOLVED_TDS',
      'RECONCILIATION_RUN_FAILED_AIS',
    ]);
  });
});

class MemoryPolicies implements FirmExpressPolicyRepository {
  row: FirmExpressPolicy | null = null;
  async find(): Promise<FirmExpressPolicy | null> {
    return this.row;
  }
  async save(input: {
    firmId: string;
    expressModeEnabled: boolean;
    expressIncomeLimit: string | null;
    expectedVersion: number | null;
  }): Promise<FirmExpressPolicy | null> {
    if (input.expectedVersion === null) {
      if (this.row) return null;
    } else if (this.row?.version !== input.expectedVersion) {
      return null;
    }
    this.row = {
      firmId: input.firmId,
      expressModeEnabled: input.expressModeEnabled,
      expressIncomeLimit: input.expressIncomeLimit,
      version: (this.row?.version ?? 0) + 1,
      persisted: true,
      updatedAt: '2026-11-30T00:00:00.000Z',
    };
    return this.row;
  }
}

describe('firm express policy service', () => {
  function setup() {
    const repository = new MemoryPolicies();
    const events: Array<{ actionCode: string; before?: unknown; after?: unknown }> = [];
    const service = new FirmExpressPolicyService(repository, {
      record: async (event) => {
        events.push(event);
      },
    });
    const admin = { firmId: FIRM, userId: PARTNER, roles: ['ADMIN'] };
    return { service, events, admin };
  }

  it('defaults to off with no limit', async () => {
    const { service, admin } = setup();
    expect(await service.get(admin)).toMatchObject({
      expressModeEnabled: false,
      expressIncomeLimit: null,
      version: 0,
      persisted: false,
    });
  });

  it('lets an admin or partner enable it with a limit and audits the change', async () => {
    const { service, events, admin } = setup();
    const saved = await service.update(
      admin,
      { expressModeEnabled: true, expressIncomeLimit: '1500000' },
      0,
    );
    expect(saved).toMatchObject({
      expressModeEnabled: true,
      expressIncomeLimit: '1500000',
      version: 1,
    });
    expect(events[0]).toMatchObject({
      actionCode: 'EXPRESS_POLICY_UPDATED',
      before: { expressModeEnabled: false },
      after: { expressModeEnabled: true, version: 1 },
    });
    const next = await service.update(
      { ...admin, roles: ['PARTNER'] },
      { expressModeEnabled: false },
      1,
    );
    expect(next.version).toBe(2);
  });

  it('refuses every other role', async () => {
    const { service, admin } = setup();
    for (const role of ['TAX_PREPARER', 'REVIEWER', 'AUDITOR', 'READ_ONLY']) {
      await expect(
        service.update({ ...admin, roles: [role] }, { expressModeEnabled: false }, 0),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('refuses enabling without a limit, a bad limit, a stale version and an empty patch', async () => {
    const { service, admin } = setup();
    await expect(service.update(admin, { expressModeEnabled: true }, 0)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(service.update(admin, { expressIncomeLimit: '-5' }, 0)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(service.update(admin, { expressIncomeLimit: '100' }, 3)).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
    await expect(service.update(admin, {}, 0)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

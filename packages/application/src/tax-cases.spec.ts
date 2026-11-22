import { describe, expect, it } from 'vitest';
import { ServiceError, type ActorContext } from './errors';
import {
  CASE_STATUS_TRANSITIONS,
  TaxCaseService,
  type NewTaxCaseRecord,
  type TaxCaseListQuery,
  type TaxCasePage,
  type TaxCasePatchRecord,
  type TaxCaseRecord,
  type TaxCaseRepository,
  type TaxPeriodRecord,
} from './tax-cases';

const FIRM_A = '11111111-1111-4111-8111-111111111111';
const FIRM_B = '22222222-2222-4222-8222-222222222222';
const PREPARER = '33333333-3333-4333-8333-333333333333';
const REVIEWER = '44444444-4444-4444-8444-444444444444';
const CLIENT = '55555555-5555-4555-8555-555555555555';

const ACTOR: ActorContext = { firmId: FIRM_A, userId: PREPARER };

const PERIOD: TaxPeriodRecord = {
  id: '66666666-6666-4666-8666-666666666666',
  framework: 'ACT_1961',
  periodKind: 'FINANCIAL_YEAR',
  periodCode: 'FY2025-26',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
  assessmentYearLabel: 'AY 2026-27',
  taxYearLabel: null,
  isOpenForNewCases: true,
};

const CLOSED_PERIOD: TaxPeriodRecord = {
  ...PERIOD,
  id: '88888888-8888-4888-8888-888888888888',
  periodCode: 'FY2024-25',
  periodStart: '2024-04-01',
  periodEnd: '2025-03-31',
  assessmentYearLabel: 'AY 2025-26',
  isOpenForNewCases: false,
};

class MemoryCases implements TaxCaseRepository {
  readonly rows = new Map<string, TaxCaseRecord>();
  private sequence = 0;

  async create(input: NewTaxCaseRecord): Promise<TaxCaseRecord> {
    if (
      [...this.rows.values()].some(
        (row) => row.clientId === input.clientId && row.purpose === input.purpose,
      )
    ) {
      throw new ServiceError('CONFLICT', 'duplicate');
    }
    this.sequence += 1;
    const record: TaxCaseRecord = {
      id: `00000000-0000-4000-8000-00000000000${this.sequence}`,
      firmId: input.firmId,
      clientId: input.clientId,
      taxPeriodId: input.taxPeriodId,
      periodCode: PERIOD.periodCode,
      framework: PERIOD.framework,
      purpose: input.purpose,
      status: 'DRAFT',
      itrFormCode: null,
      selectedRegimeCode: null,
      assignedPreparerId: input.assignedPreparerId,
      assignedReviewerId: input.assignedReviewerId,
      caseReference: null,
      dueDate: null,
      version: 1,
      createdAt: '2026-11-21T10:00:00.000Z',
      updatedAt: '2026-11-21T10:00:00.000Z',
      openedAtToken: `2026-11-21 10:00:0${this.sequence}+00`,
    };
    this.rows.set(record.id, record);
    return record;
  }

  async findById(firmId: string, caseId: string): Promise<TaxCaseRecord | null> {
    const row = this.rows.get(caseId);
    return row && row.firmId === firmId ? row : null;
  }

  async list(firmId: string, query: TaxCaseListQuery): Promise<TaxCasePage> {
    return {
      rows: [...this.rows.values()]
        .filter((row) => row.firmId === firmId)
        .filter((row) => !query.status || row.status === query.status)
        .slice(0, query.limit),
      nextCursor: null,
    };
  }

  async update(
    firmId: string,
    caseId: string,
    patch: TaxCasePatchRecord,
    expectedVersion: number,
  ): Promise<TaxCaseRecord | null> {
    const row = this.rows.get(caseId);
    if (!row || row.firmId !== firmId || row.version !== expectedVersion) return null;
    const updated: TaxCaseRecord = {
      ...row,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.itrFormCode !== undefined ? { itrFormCode: patch.itrFormCode } : {}),
      ...(patch.selectedRegimeCode !== undefined
        ? { selectedRegimeCode: patch.selectedRegimeCode }
        : {}),
      ...(patch.assignedPreparerId !== undefined
        ? { assignedPreparerId: patch.assignedPreparerId }
        : {}),
      ...(patch.assignedReviewerId !== undefined
        ? { assignedReviewerId: patch.assignedReviewerId }
        : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      version: row.version + 1,
    };
    this.rows.set(caseId, updated);
    return updated;
  }

  async findPeriodByCode(periodCode: string): Promise<TaxPeriodRecord | null> {
    if (periodCode === PERIOD.periodCode) return PERIOD;
    if (periodCode === CLOSED_PERIOD.periodCode) return CLOSED_PERIOD;
    return null;
  }

  async clientExists(firmId: string, clientId: string): Promise<boolean> {
    return firmId === FIRM_A && clientId === CLIENT;
  }

  async hasActiveMembership(
    firmId: string,
    userId: string,
    roles: readonly string[],
  ): Promise<boolean> {
    if (firmId !== FIRM_A) return false;
    if (userId === PREPARER) return roles.includes('TAX_PREPARER');
    if (userId === REVIEWER) return roles.includes('REVIEWER');
    return false;
  }
}

function service(): { service: TaxCaseService; repository: MemoryCases } {
  const repository = new MemoryCases();
  return { service: new TaxCaseService(repository), repository };
}

describe('TaxCaseService', () => {
  it('opens a DRAFT case in an open period and joins the period framework', async () => {
    const { service: cases } = service();
    const view = await cases.create(ACTOR, {
      clientId: CLIENT,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
      assignedPreparerId: PREPARER,
      assignedReviewerId: REVIEWER,
    });
    expect(view.status).toBe('DRAFT');
    expect(view.framework).toBe('ACT_1961');
    expect(view.caseReference).toBeNull();
    expect(view.version).toBe(1);
    expect(view.etag).toBe('1');
  });

  it('rejects a closed period, an unknown period and an unknown client', async () => {
    const { service: cases } = service();
    await expect(
      cases.create(ACTOR, { clientId: CLIENT, periodCode: 'FY2024-25', purpose: 'ORIGINAL' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      cases.create(ACTOR, { clientId: CLIENT, periodCode: 'FY1900-01', purpose: 'ORIGINAL' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      cases.create(ACTOR, {
        clientId: '77777777-7777-4777-8777-777777777777',
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      cases.create(ACTOR, {
        clientId: CLIENT,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
        assignedPreparerId: PREPARER,
        assignedReviewerId: PREPARER,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('does not accept a client from another firm', async () => {
    const { service: cases } = service();
    await expect(
      cases.create(
        { ...ACTOR, firmId: FIRM_B },
        {
          clientId: CLIENT,
          periodCode: 'FY2025-26',
          purpose: 'ORIGINAL',
        },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rejects an assignment that lacks the required role', async () => {
    const { service: cases } = service();
    await expect(
      cases.create(ACTOR, {
        clientId: CLIENT,
        periodCode: 'FY2025-26',
        purpose: 'ORIGINAL',
        assignedReviewerId: PREPARER,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('requires an assignee whenever an assignment role filter is used', async () => {
    const { service: cases } = service();
    await expect(cases.list(ACTOR, { assigneeRole: 'preparer', limit: 10 })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      cases.list(ACTOR, {
        assigneeId: PREPARER,
        assigneeRole: 'owner' as never,
        limit: 10,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('enforces the published case transitions and rejects unknown ones', async () => {
    const { service: cases } = service();
    const created = await cases.create(ACTOR, {
      clientId: CLIENT,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
    });

    await expect(
      cases.update(ACTOR, created.id, { status: 'UNDER_REVIEW' }, '1'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const collecting = await cases.update(ACTOR, created.id, { status: 'COLLECTING' }, '1');
    expect(collecting.status).toBe('COLLECTING');
    expect(collecting.version).toBe(2);

    expect(CASE_STATUS_TRANSITIONS.APPROVED).toEqual([]);
    expect(CASE_STATUS_TRANSITIONS.FILED).toEqual([]);
  });

  it('rejects edits after approval and stale versions', async () => {
    const { service: cases, repository } = service();
    const created = await cases.create(ACTOR, {
      clientId: CLIENT,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
    });
    const row = repository.rows.get(created.id);
    if (!row) throw new Error('missing case');
    repository.rows.set(created.id, { ...row, status: 'APPROVED', version: 2 });

    await expect(
      cases.update(ACTOR, created.id, { itrFormCode: 'ITR-1' }, '2'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    repository.rows.set(created.id, { ...row, version: 2 });
    await expect(
      cases.update(ACTOR, created.id, { itrFormCode: 'ITR-1' }, '1'),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });

  it('validates form and regime code shapes', async () => {
    const { service: cases } = service();
    const created = await cases.create(ACTOR, {
      clientId: CLIENT,
      periodCode: 'FY2025-26',
      purpose: 'ORIGINAL',
    });
    await expect(
      cases.update(ACTOR, created.id, { itrFormCode: 'ITR-9' }, '1'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      cases.update(ACTOR, created.id, { dueDate: '31-07-2026' }, '1'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });
});

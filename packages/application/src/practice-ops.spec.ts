import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AuditEventInput, AuditLog } from './audit-log';
import type { ActorContext } from './errors';
import {
  PracticeOpsService,
  moneyToMinorUnits,
  type BillingEngagementInsert,
  type BillingEngagementRecord,
  type PracticeOpsRepository,
  type UdinEntryInsert,
  type UdinEntryRecord,
} from './practice-ops';

const FIRM = randomUUID();
const CLIENT = randomUUID();
const PARTNER = randomUUID();
const ADMIN = randomUUID();

const actor: ActorContext = { firmId: FIRM, userId: ADMIN };

function billingRecord(overrides: Partial<BillingEngagementRecord> = {}): BillingEngagementRecord {
  return {
    id: randomUUID(),
    clientId: CLIENT,
    caseId: null,
    clientName: 'Synthetic Client',
    panMasked: '******1234',
    engagementScope: 'ITR filing',
    invoiceReference: 'INV-1',
    quotedAmount: '1000.00',
    billedAmount: '1000.00',
    collectedAmount: '400.00',
    outstandingAmount: '600.00',
    status: 'BILLED',
    version: 1,
    createdAt: '2026-11-26T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    ...overrides,
  };
}

function udinRecord(overrides: Partial<UdinEntryRecord> = {}): UdinEntryRecord {
  return {
    id: randomUUID(),
    clientId: CLIENT,
    caseId: null,
    clientName: 'Synthetic Client',
    panMasked: '******1234',
    udin: 'ABCDE12345FGHIJ',
    auditForm: 'FORM_3CB',
    signedOn: '2026-09-30',
    partnerUserId: PARTNER,
    partnerName: 'Partner One',
    version: 1,
    createdAt: '2026-11-26T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    ...overrides,
  };
}

function fakeRepository(overrides: Partial<PracticeOpsRepository> = {}): PracticeOpsRepository {
  const insertedBilling: BillingEngagementRecord[] = [];
  const insertedUdin: UdinEntryRecord[] = [];
  return {
    clientExists: async () => true,
    caseExistsForClient: async () => true,
    memberRole: async (_firmId, userId) => (userId === PARTNER ? 'PARTNER' : 'TAX_PREPARER'),
    listBillingEngagements: async () => ({ items: insertedBilling, nextCursor: null }),
    findBillingEngagement: async (_firmId, id) =>
      insertedBilling.find((item) => item.id === id) ?? null,
    insertBillingEngagement: async (input: BillingEngagementInsert) => {
      const record = billingRecord({
        clientId: input.clientId,
        engagementScope: input.engagementScope,
        quotedAmount: input.quotedAmount,
        billedAmount: input.billedAmount,
        collectedAmount: input.collectedAmount,
        outstandingAmount: input.billedAmount,
        status: input.status,
      });
      insertedBilling.push(record);
      return record;
    },
    updateBillingEngagement: async () => null,
    deleteBillingEngagement: async () => false,
    listFilingRegister: async () => ({ items: [], nextCursor: null }),
    listUdinEntries: async () => ({ items: insertedUdin, nextCursor: null }),
    findUdinEntry: async (_firmId, id) => insertedUdin.find((item) => item.id === id) ?? null,
    insertUdinEntry: async (input: UdinEntryInsert) => {
      const record = udinRecord({
        clientId: input.clientId,
        udin: input.udin,
        auditForm: input.auditForm,
        signedOn: input.signedOn,
        partnerUserId: input.partnerUserId,
      });
      insertedUdin.push(record);
      return record;
    },
    updateUdinEntry: async () => null,
    deleteUdinEntry: async () => false,
    ...overrides,
  };
}

function fakeAudit(): AuditLog & { events: Array<AuditEventInput & { firmId: string }> } {
  const events: Array<AuditEventInput & { firmId: string }> = [];
  return {
    events,
    record: async (input) => {
      events.push(input);
    },
  };
}

describe('moneyToMinorUnits', () => {
  it('is exact for large values and never uses floats', () => {
    expect(moneyToMinorUnits('999999999999.99')).toBe(99999999999999n);
    expect(moneyToMinorUnits('0.10')).toBe(10n);
    expect(moneyToMinorUnits('0')).toBe(0n);
    expect(moneyToMinorUnits('1234')).toBe(123400n);
  });
});

describe('PracticeOpsService billing', () => {
  it('creates an engagement and records an audit event', async () => {
    const audit = fakeAudit();
    const service = new PracticeOpsService(fakeRepository(), audit);
    const record = await service.createBillingEngagement(actor, {
      clientId: CLIENT,
      engagementScope: 'ITR-2 filing + HRA review',
      billedAmount: '25000.00',
      collectedAmount: '10000.00',
      status: 'BILLED',
    });
    expect(record.billedAmount).toBe('25000.00');
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toMatchObject({
      firmId: FIRM,
      entityType: 'billing_engagement',
      actionCode: 'CREATE',
    });
  });

  it('rejects collected greater than billed', async () => {
    const service = new PracticeOpsService(fakeRepository(), fakeAudit());
    await expect(
      service.createBillingEngagement(actor, {
        clientId: CLIENT,
        engagementScope: 'ITR filing',
        billedAmount: '100.00',
        collectedAmount: '100.01',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('rejects malformed money strings', async () => {
    const service = new PracticeOpsService(fakeRepository(), fakeAudit());
    for (const amount of ['1.234', '-5', '1e5', 'abc', '9999999999999.99']) {
      await expect(
        service.createBillingEngagement(actor, {
          clientId: CLIENT,
          engagementScope: 'ITR filing',
          billedAmount: amount,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });

  it('rejects a client outside the firm', async () => {
    const service = new PracticeOpsService(
      fakeRepository({ clientExists: async () => false }),
      fakeAudit(),
    );
    await expect(
      service.createBillingEngagement(actor, {
        clientId: randomUUID(),
        engagementScope: 'ITR filing',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('answers PRECONDITION_FAILED on a stale version', async () => {
    const before = billingRecord();
    const service = new PracticeOpsService(
      fakeRepository({
        findBillingEngagement: async () => before,
        updateBillingEngagement: async () => null,
      }),
      fakeAudit(),
    );
    await expect(
      service.updateBillingEngagement(actor, before.id, { status: 'COLLECTED' }, 99),
    ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
  });

  it('checks the merged billed/collected pair on update', async () => {
    const before = billingRecord({ billedAmount: '500.00', collectedAmount: '500.00' });
    const service = new PracticeOpsService(
      fakeRepository({ findBillingEngagement: async () => before }),
      fakeAudit(),
    );
    await expect(
      service.updateBillingEngagement(actor, before.id, { billedAmount: '400.00' }, 1),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('lists engagements scoped to the firm', async () => {
    const service = new PracticeOpsService(fakeRepository(), fakeAudit());
    const page = await service.listBillingEngagements(actor, { limit: 10 });
    expect(page.items).toEqual([]);
    await expect(
      service.listBillingEngagements(actor, { status: 'NOT_A_STATUS' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('PracticeOpsService UDIN register', () => {
  it('creates an entry for a partner member and records an audit event', async () => {
    const audit = fakeAudit();
    const service = new PracticeOpsService(fakeRepository(), audit);
    const record = await service.createUdinEntry(actor, {
      clientId: CLIENT,
      udin: 'ABCDE12345FGHIJ',
      auditForm: 'FORM_3CB',
      signedOn: '2026-09-30',
      partnerUserId: PARTNER,
    });
    expect(record.auditForm).toBe('FORM_3CB');
    expect(audit.events[0]).toMatchObject({ entityType: 'udin_entry', actionCode: 'CREATE' });
  });

  it('rejects a signing user who is not a partner member', async () => {
    const service = new PracticeOpsService(fakeRepository(), fakeAudit());
    await expect(
      service.createUdinEntry(actor, {
        clientId: CLIENT,
        udin: 'ABCDE12345FGHIJ',
        auditForm: 'FORM_3CB',
        signedOn: '2026-09-30',
        partnerUserId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('rejects malformed UDINs and impossible dates without asserting a statutory format', async () => {
    const service = new PracticeOpsService(fakeRepository(), fakeAudit());
    for (const udin of ['ab', 'with space', 'has-dash-12345']) {
      await expect(
        service.createUdinEntry(actor, {
          clientId: CLIENT,
          udin,
          auditForm: 'FORM_3CB',
          signedOn: '2026-09-30',
          partnerUserId: PARTNER,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    await expect(
      service.createUdinEntry(actor, {
        clientId: CLIENT,
        udin: 'ABCDE12345FGHIJ',
        auditForm: 'FORM_3CB',
        signedOn: '2026-02-30',
        partnerUserId: PARTNER,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

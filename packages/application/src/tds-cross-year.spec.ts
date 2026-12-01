import { describe, expect, it } from 'vitest';
import type { ActorContext } from './errors';
import type { TaxCaseRecord, TaxCaseRepository } from './tax-cases';
import {
  TdsCrossYearService,
  normaliseCrossYearAmount,
  type TdsCrossYearRecord,
  type TdsCrossYearRepository,
} from './tds-cross-year';

const FIRM = '00000000-0000-4000-8000-0000000000f1';
const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const actor = { firmId: FIRM, userId: '00000000-0000-4000-8000-0000000000a1' } as ActorContext;

const caseOf = (id: string, periodCode: string, status = 'DRAFT') =>
  ({ id, firmId: FIRM, clientId: CLIENT, periodCode, status }) as unknown as TaxCaseRecord;
const CASES = new Map([
  ['c1', caseOf('c1', 'FY2025-26')],
  ['c2', caseOf('c2', 'FY2026-27')],
  ['c3', caseOf('c3', 'FY2026-27', 'FILED')],
]);
const cases = {
  async findById(_firm: string, id: string) {
    return CASES.get(id) ?? null;
  },
} as unknown as TaxCaseRepository;

class Memory implements TdsCrossYearRepository {
  rows: TdsCrossYearRecord[] = [];
  async insert(input: Parameters<TdsCrossYearRepository['insert']>[0]) {
    const row: TdsCrossYearRecord = {
      id: `00000000-0000-4000-8000-00000000010${this.rows.length}`,
      clientId: input.clientId,
      originCaseId: input.originCaseId,
      deductedPeriodCode: input.deductedPeriodCode,
      ...input.input,
      ruleBasis: 'rule 37BA',
      status: 'OPEN',
      claimedCaseId: null,
      claimedTaxCreditId: null,
      version: 1,
      createdAt: 'x',
      updatedAt: 'x',
    };
    this.rows.push(row);
    return row;
  }
  async list(_f: string, _c: string, caseId: string, period: string) {
    return {
      deferred: this.rows.filter((r) => r.originCaseId === caseId),
      incoming: this.rows.filter(
        (r) => r.claimablePeriodCode === period && r.originCaseId !== caseId,
      ),
    };
  }
  async findById(_f: string, id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async update(input: Parameters<TdsCrossYearRepository['update']>[0]) {
    const row = this.rows.find((r) => r.id === input.entryId);
    if (!row || row.version !== input.expectedVersion) return null;
    row.status = input.status;
    row.claimedCaseId = input.claimedCaseId;
    row.version += 1;
    return row;
  }
}

const input = {
  claimablePeriodCode: 'FY2026-27',
  deductorTan: 'syne12345a',
  deductorName: 'Synthetic Bank',
  sectionCode: '194A',
  amountDeducted: '1000.5',
  reason: 'Income offered next year',
};

describe('cross-year TDS ledger (rule 37BA)', () => {
  it('normalises amounts to two decimals as strings and rejects floats', () => {
    expect(normaliseCrossYearAmount('10')).toBe('10.00');
    expect(normaliseCrossYearAmount('0.1')).toBe('0.10');
    expect(() => normaliseCrossYearAmount('1e3')).toThrow();
    expect(() => normaliseCrossYearAmount('-1.00')).toThrow();
  });

  it('records an entry against the origin case and surfaces it in the next year case only', async () => {
    const service = new TdsCrossYearService(new Memory(), cases);
    const created = await service.create(actor, 'c1', input);
    expect(created).toMatchObject({
      deductorTan: 'SYNE12345A',
      amountDeducted: '1000.50',
      deductedPeriodCode: 'FY2025-26',
      status: 'OPEN',
    });
    expect((await service.list(actor, 'c2')).incoming).toHaveLength(1);
    expect((await service.list(actor, 'c1')).incoming).toHaveLength(0);
    expect((await service.list(actor, 'c1')).deferred).toHaveLength(1);
  });

  it('refuses the same period, bad TANs, zero amounts and a locked case', async () => {
    const service = new TdsCrossYearService(new Memory(), cases);
    await expect(
      service.create(actor, 'c1', { ...input, claimablePeriodCode: 'FY2025-26' }),
    ).rejects.toThrow(/differ/);
    await expect(service.create(actor, 'c1', { ...input, deductorTan: 'BAD' })).rejects.toThrow();
    await expect(service.create(actor, 'c1', { ...input, amountDeducted: '0.00' })).rejects.toThrow(
      /greater than zero/,
    );
    await expect(service.create(actor, 'c3', input)).rejects.toThrow(/locked/);
  });

  it('claims only in the claimable year, once, and withdraws only from the origin case', async () => {
    const memory = new Memory();
    const service = new TdsCrossYearService(memory, cases);
    const entry = await service.create(actor, 'c1', input);
    await expect(service.update(actor, 'c1', entry.id, { status: 'CLAIMED' }, 1)).rejects.toThrow(
      /claimed only in the case/,
    );
    await expect(service.update(actor, 'c2', entry.id, { status: 'WITHDRAWN' }, 1)).rejects.toThrow(
      /Only the case that recorded/,
    );
    await expect(service.update(actor, 'c2', entry.id, { status: 'CLAIMED' }, 9)).rejects.toThrow(
      /changed/,
    );
    const claimed = await service.update(actor, 'c2', entry.id, { status: 'CLAIMED' }, 1);
    expect(claimed).toMatchObject({ status: 'CLAIMED', claimedCaseId: 'c2' });
    await expect(service.update(actor, 'c2', entry.id, { status: 'CLAIMED' }, 2)).rejects.toThrow(
      /already CLAIMED/,
    );
  });
});

import { describe, expect, it } from 'vitest';
import { CapitalLossCarryForwardService, nextPeriodCode } from './capital-loss-carry-forward.js';

const FIRM = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';
const CLIENT = '00000000-0000-4000-8000-000000000003';
const SOURCE = '00000000-0000-4000-8000-000000000004';
const TARGET = '00000000-0000-4000-8000-000000000005';
const RUN = '00000000-0000-4000-8000-000000000006';
const actor = { firmId: FIRM, userId: USER };

function capitalGains(overrides: Record<string, unknown> = {}) {
  return {
    buckets: [],
    exemption112A: '0.00',
    lines: [],
    carryForward: { shortTerm: '20000.00', longTerm: '100000.00' },
    broughtForward: [
      {
        lossId: '00000000-0000-4000-8000-0000000000b1',
        originPeriodCode: 'FY2022-23',
        type: 'LONG_TERM',
        opening: '60000.00',
        used: '10000.00',
        remaining: '50000.00',
        lapsed: false,
      },
      {
        lossId: '00000000-0000-4000-8000-0000000000b2',
        originPeriodCode: 'FY2016-17',
        type: 'LONG_TERM',
        opening: '30000.00',
        used: '0.00',
        remaining: '0.00',
        lapsed: true,
      },
    ],
    ...overrides,
  };
}

function build(options: {
  mode?: 'PREVIEW' | 'FINAL';
  targetPeriod?: string;
  targetClient?: string;
  gains?: ReturnType<typeof capitalGains> | undefined;
  existing?: Array<{ details: Record<string, unknown> }>;
}) {
  const created: Array<Record<string, unknown>> = [];
  const computations = {
    getRun: async () => ({
      status: 'SUCCEEDED',
      computationMode: options.mode ?? 'FINAL',
      output: { selectedRegimeDetail: { capitalGains: options.gains } },
    }),
  };
  const losses = {
    listLossBalances: async () => ({ items: options.existing ?? [], nextCursor: null }),
    createLossBalance: async (_actor: unknown, caseId: string, input: Record<string, unknown>) => {
      const entry = { id: `loss-${created.length + 1}`, caseId, ...input };
      created.push(entry);
      return entry;
    },
  };
  const workflow = {
    findCase: async (_firm: string, id: string) =>
      id === SOURCE
        ? { id, clientId: CLIENT, periodCode: 'FY2025-26' }
        : id === TARGET
          ? {
              id,
              clientId: options.targetClient ?? CLIENT,
              periodCode: options.targetPeriod ?? 'TY2026-27',
            }
          : null,
  };
  const service = new CapitalLossCarryForwardService(
    computations as never,
    losses as never,
    workflow as never,
  );
  return { service, created };
}

describe('nextPeriodCode', () => {
  it('moves to the following income year and keeps any suffix', () => {
    expect(nextPeriodCode('FY2024-25')).toBe('FY2025-26');
    expect(nextPeriodCode('FY2025-26')).toBe('TY2026-27');
    expect(nextPeriodCode('TY2026-27')).toBe('TY2027-28');
    expect(nextPeriodCode('TY2099-00')).toBe('TY2100-01');
    expect(nextPeriodCode('FY2025-26-abc')).toBe('TY2026-27-abc');
    expect(nextPeriodCode('AY2026-27')).toBeUndefined();
  });
});

describe('capital-loss carry-forward', () => {
  it('proposes the current-year losses and what is left of each live brought-forward loss', async () => {
    const { service } = build({ gains: capitalGains() });
    const proposal = await service.proposal(actor, SOURCE, RUN);
    expect(proposal.nextPeriodCode).toBe('TY2026-27');
    expect(proposal.items).toEqual([
      { lossTypeCode: 'SHORT_TERM', originPeriodCode: 'FY2025-26', amount: '20000.00', source: 'CURRENT_YEAR' },
      { lossTypeCode: 'LONG_TERM', originPeriodCode: 'FY2025-26', amount: '100000.00', source: 'CURRENT_YEAR' },
      {
        lossTypeCode: 'LONG_TERM',
        originPeriodCode: 'FY2022-23',
        amount: '50000.00',
        source: 'BROUGHT_FORWARD',
        sourceLossId: '00000000-0000-4000-8000-0000000000b1',
      },
    ]);
  });

  it('records the rows in the next-year case from a final run, as unverified', async () => {
    const { service, created } = build({ gains: capitalGains() });
    const result = await service.apply(actor, SOURCE, RUN, TARGET);
    expect(result.created).toBe(true);
    expect(created).toHaveLength(3);
    expect(created[0]).toMatchObject({
      caseId: TARGET,
      lossHeadCode: 'CAPITAL_GAINS_STCL',
      lossTypeCode: 'BROUGHT_FORWARD',
      originPeriodCode: 'FY2025-26',
      openingAmount: '20000.00',
      utilisedAmount: '0.00',
      closingAmount: '20000.00',
      verifiedStatus: 'UNVERIFIED',
    });
    expect(created[0]?.['details']).toMatchObject({ sourceRunId: RUN, sourceCaseId: SOURCE });
    expect(created[1]).toMatchObject({ lossHeadCode: 'CAPITAL_GAINS_LTCL' });
    expect(created[2]).toMatchObject({
      lossHeadCode: 'CAPITAL_GAINS_LTCL',
      originPeriodCode: 'FY2022-23',
      closingAmount: '50000.00',
    });
  });

  it('does nothing twice for the same run', async () => {
    const { service, created } = build({
      gains: capitalGains(),
      existing: [{ details: { sourceRunId: RUN } }],
    });
    const result = await service.apply(actor, SOURCE, RUN, TARGET);
    expect(result.created).toBe(false);
    expect(created).toHaveLength(0);
    expect(result.items).toHaveLength(1);
  });

  it('refuses a preview, another client, or a case that is not the next year', async () => {
    await expect(
      build({ mode: 'PREVIEW', gains: capitalGains() }).service.apply(actor, SOURCE, RUN, TARGET),
    ).rejects.toThrow(/final/i);
    await expect(
      build({ gains: capitalGains(), targetClient: 'someone-else' }).service.apply(
        actor,
        SOURCE,
        RUN,
        TARGET,
      ),
    ).rejects.toThrow(/different client/);
    await expect(
      build({ gains: capitalGains(), targetPeriod: 'FY2027-28' }).service.apply(
        actor,
        SOURCE,
        RUN,
        TARGET,
      ),
    ).rejects.toThrow(/TY2026-27/);
  });

  it('records nothing when no loss is left', async () => {
    const { service, created } = build({
      gains: capitalGains({ carryForward: { shortTerm: '0.00', longTerm: '0.00' }, broughtForward: [] }),
    });
    const result = await service.apply(actor, SOURCE, RUN, TARGET);
    expect(result).toMatchObject({ created: false, items: [] });
    expect(created).toHaveLength(0);
  });

  it('proposes nothing for a case without capital gains', async () => {
    const { service } = build({ gains: undefined });
    expect((await service.proposal(actor, SOURCE, RUN)).items).toEqual([]);
  });
});

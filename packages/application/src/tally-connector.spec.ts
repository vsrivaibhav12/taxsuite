import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveStatements, parseTrialBalanceJson } from './books-trial-balance';
import { ServiceError } from './errors';
import { HttpTallySource, trialBalanceFromConnector } from './tally-connector';

/**
 * Real responses captured from SVMD Tally Connector 2.0.1 running against its bundled mock Tally
 * (synthetic data; see `_provenance` in the file). The connector itself has not been run against a
 * live TallyPrime, so these tests prove the application reads the connector, not that Tally's own
 * export behaves the same (assumption A-056).
 */
const captured = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures', 'tally-connector-2.0.1-mock-capture.json'), 'utf8'),
) as {
  status: Record<string, unknown>;
  groups: { data: unknown[] };
  ledgerBalances: { data: unknown[]; report: Record<string, unknown> };
};

const PERIOD = { start: '2025-04-01', end: '2026-03-31' };

interface Route {
  status?: number;
  body: unknown;
}

/** A fetch stub that answers by path (and resource, for /fetch) and records every request. */
function stubFetch(routes: { status?: Route; groups?: Route; ledgerBalances?: Route }): {
  fetchImpl: typeof fetch;
  calls: { url: string; method: string; body: unknown }[];
} {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init?.method ?? 'GET', body });
    const route = url.endsWith('/api/v1/status')
      ? routes.status
      : routes[(body as { resource: 'groups' | 'ledgerBalances' }).resource];
    if (!route) return Promise.reject(new TypeError('connection refused'));
    return Promise.resolve(
      new Response(JSON.stringify(route.body), { status: route.status ?? 200 }),
    );
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const healthy = (): Route => ({ body: captured.status });
const live = (): { status: Route; groups: Route; ledgerBalances: Route } => ({
  status: healthy(),
  groups: { body: { schemaVersion: '1.0', ...captured.groups, report: { recordsReturned: 15 } } },
  ledgerBalances: { body: { schemaVersion: '1.0', ...captured.ledgerBalances } },
});

describe('trialBalanceFromConnector (captured connector 2.0.1 data)', () => {
  const tb = trialBalanceFromConnector({
    company: { name: 'Demo Traders (P) Ltd' },
    periodStart: PERIOD.start,
    periodEnd: PERIOD.end,
    connectorVersion: '2.0.1',
    groups: captured.groups.data as never,
    ledgerBalances: captured.ledgerBalances.data as never,
  });

  it('produces a trial balance that satisfies the file-import contract', () => {
    expect(parseTrialBalanceJson(JSON.stringify(tb))).toEqual(tb);
    expect(tb.ledgers).toHaveLength(captured.ledgerBalances.data.length);
  });

  it('rolls ledgers up to their Tally primary group through the group chain', () => {
    const bank = tb.ledgers.find((l) => l.ledgerName === 'HDFC Bank');
    expect(bank).toMatchObject({
      tallyGroup: 'Bank Accounts',
      primaryGroup: 'Current Assets',
      opening: { amount: '500000.00', side: 'DR' },
      closing: { amount: '712313.07', side: 'DR' },
      debit: '212313.07',
      credit: '0.00',
    });
  });

  it('ties out: the books balance and assets less liabilities equal the profit', () => {
    const statements = deriveStatements(tb.ledgers);
    expect(statements.trialBalance.difference).toBe('0.00');
    expect(statements.balanceSheet.difference).toBe('0.00');
    expect(statements.profitAndLoss.netProfit).toBe('109125.53');
    expect(statements.unclassifiedGroups).toEqual([]);
  });

  it('holds the reserved Profit & Loss A/c at its opening balance, not the period profit', () => {
    const pl = tb.ledgers.find((l) => l.ledgerName === 'Profit & Loss A/c');
    expect(pl).toMatchObject({
      tallyGroup: 'Primary',
      primaryGroup: 'Primary',
      closing: { amount: '0.00', side: 'DR' },
    });
  });

  it('treats the root marker with a control character as the root', () => {
    const result = trialBalanceFromConnector({
      company: { name: 'X' },
      periodStart: PERIOD.start,
      periodEnd: PERIOD.end,
      groups: [{ name: 'Capital Account', parent: '\u0004 Primary' }],
      ledgerBalances: [
        {
          name: 'Partner',
          parent: 'Capital Account',
          openingBalance: { amount: null, side: null },
          closingBalance: { amount: '10', side: 'credit' },
        },
      ],
    });
    expect(result.ledgers[0]).toMatchObject({
      primaryGroup: 'Capital Account',
      closing: { amount: '10.00', side: 'CR' },
      credit: '10.00',
    });
  });

  const base = {
    company: { name: 'X' },
    periodStart: PERIOD.start,
    periodEnd: PERIOD.end,
    groups: [{ name: 'Capital Account', parent: 'Primary' }],
  };
  const ledger = (
    closing: { amount: string | null; side: string | null },
    parent = 'Capital Account',
  ) => ({
    name: 'L',
    parent,
    openingBalance: { amount: null, side: null },
    closingBalance: closing,
  });

  it('refuses to guess: unknown group, missing side, extra decimals and group loops', () => {
    expect(() =>
      trialBalanceFromConnector({
        ...base,
        ledgerBalances: [ledger({ amount: '5', side: 'credit' }, 'Nowhere')],
      }),
    ).toThrow(/did not list/);
    expect(() =>
      trialBalanceFromConnector({ ...base, ledgerBalances: [ledger({ amount: '5', side: null })] }),
    ).toThrow(/without a debit or credit side/);
    expect(() =>
      trialBalanceFromConnector({
        ...base,
        ledgerBalances: [ledger({ amount: '5.123', side: 'debit' })],
      }),
    ).toThrow(/more than two decimal places/);
    expect(() =>
      trialBalanceFromConnector({
        ...base,
        groups: [
          { name: 'A', parent: 'B' },
          { name: 'B', parent: 'A' },
        ],
        ledgerBalances: [ledger({ amount: '5', side: 'debit' }, 'A')],
      }),
    ).toThrow(/too deep or loops/);
  });

  it('accepts a third decimal place that is only a zero and zero balances with no side', () => {
    const result = trialBalanceFromConnector({
      ...base,
      ledgerBalances: [ledger({ amount: '5.100', side: 'debit' })],
    });
    expect(result.ledgers[0]?.closing).toEqual({ amount: '5.10', side: 'DR' });
    const zero = trialBalanceFromConnector({
      ...base,
      ledgerBalances: [ledger({ amount: '0', side: null })],
    });
    expect(zero.ledgers[0]?.closing).toEqual({ amount: '0.00', side: 'DR' });
  });
});

describe('HttpTallySource', () => {
  it('reports a single open company with its books period', async () => {
    const { fetchImpl } = stubFetch(live());
    const handshake = await new HttpTallySource('http://127.0.0.1:4318', { fetchImpl }).handshake();
    expect(handshake).toEqual({
      status: 'AVAILABLE',
      companyName: 'Demo Traders (P) Ltd',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      connectorVersion: '2.0.1',
    });
  });

  it('is unreachable when the connector is down, still starting or Tally has no company', async () => {
    const down = await new HttpTallySource('http://127.0.0.1:4318', {
      fetchImpl: stubFetch({}).fetchImpl,
    }).handshake();
    expect(down.status).toBe('UNREACHABLE');
    for (const [state, expected] of [
      ['grey', /still starting/],
      ['amber', /Tally is not responding/],
      ['red', /could not be read/],
    ] as const) {
      const { fetchImpl } = stubFetch({
        status: {
          body: {
            state,
            message: `${state === 'amber' ? 'Tally is not responding' : 'Tally’s response could not be read'}`,
            openCompanies: [],
          },
        },
      });
      const result = await new HttpTallySource('http://127.0.0.1:4318', { fetchImpl }).handshake();
      expect(result.status).toBe('UNREACHABLE');
      expect(result.reason).toMatch(expected);
    }
    const none = await new HttpTallySource('http://127.0.0.1:4318', {
      fetchImpl: stubFetch({ status: { body: { state: 'green', openCompanies: [] } } }).fetchImpl,
    }).handshake();
    expect(none.reason).toMatch(/No company is open/);
  });

  it('asks for a single open company rather than guessing which belongs to the client', async () => {
    const two = {
      status: {
        body: {
          state: 'green',
          openCompanies: [
            { name: 'A Ltd', startDate: '2025-04-01', endDate: '2026-03-31' },
            { name: 'B Ltd', startDate: '2025-04-01', endDate: '2026-03-31' },
          ],
        },
      },
    };
    const source = new HttpTallySource('http://127.0.0.1:4318', {
      fetchImpl: stubFetch(two).fetchImpl,
    });
    const handshake = await source.handshake();
    expect(handshake.companyName).toBeUndefined();
    expect(handshake.reason).toMatch(/Several companies are open/);
    await expect(source.fetchTrialBalance(PERIOD)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('fetches groups and ledger balances read-only and returns a balanced snapshot', async () => {
    const { fetchImpl, calls } = stubFetch(live());
    const tb = await new HttpTallySource('http://127.0.0.1:4318', { fetchImpl }).fetchTrialBalance(
      PERIOD,
    );
    expect(tb.company.name).toBe('Demo Traders (P) Ltd');
    expect(tb.connectorVersion).toBe('2.0.1');
    expect(deriveStatements(tb.ledgers).trialBalance.difference).toBe('0.00');
    // Only the status read and two read-only fetches; the application never writes to Tally.
    expect(calls.map((c) => `${c.method} ${c.url.replace('http://127.0.0.1:4318', '')}`)).toEqual([
      'GET /api/v1/status',
      'POST /api/v1/fetch',
      'POST /api/v1/fetch',
    ]);
    expect(calls[1]?.body).toEqual({
      resource: 'groups',
      company: 'Demo Traders (P) Ltd',
      from: PERIOD.start,
      to: PERIOD.end,
      filters: {},
    });
    expect(calls[2]?.body).toMatchObject({ resource: 'ledgerBalances', filters: {} });
  });

  it("refuses a period the open company's books do not cover", async () => {
    const { fetchImpl } = stubFetch(live());
    await expect(
      new HttpTallySource('http://127.0.0.1:4318', { fetchImpl }).fetchTrialBalance({
        start: '2026-04-01',
        end: '2027-03-31',
      }),
    ).rejects.toThrow(/does not cover the case period/);
  });

  it('rejects an incomplete, changed-during-fetch or foreign-schema answer', async () => {
    const run = async (override: Record<string, unknown>) => {
      const routes = live();
      routes.ledgerBalances = {
        body: { ...(routes.ledgerBalances.body as object), ...override },
      };
      return new HttpTallySource('http://127.0.0.1:4318', {
        fetchImpl: stubFetch(routes).fetchImpl,
      }).fetchTrialBalance(PERIOD);
    };
    await expect(
      run({ report: { ...captured.ledgerBalances.report, recordsReturned: 5 } }),
    ).rejects.toThrow(/incomplete/);
    await expect(
      run({ report: { ...captured.ledgerBalances.report, sourceChangedDuringFetch: true } }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(run({ schemaVersion: '2.0' })).rejects.toThrow(/speaks schema 2.0/);
    await expect(
      run({ report: { ...captured.ledgerBalances.report, periodCovered: [] } }),
    ).rejects.toThrow(/did not confirm/);
  });

  it('surfaces a connector refusal as service-unavailable with its code', async () => {
    const routes = live();
    routes.groups = {
      status: 502,
      body: { error: 'Tally did not respond.', code: 'TALLY_UNAVAILABLE' },
    };
    const error = await new HttpTallySource('http://127.0.0.1:4318', {
      fetchImpl: stubFetch(routes).fetchImpl,
    })
      .fetchTrialBalance(PERIOD)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe('SERVICE_UNAVAILABLE');
    expect((error as ServiceError).message).toMatch(/TALLY_UNAVAILABLE/);
  });
});

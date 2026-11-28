import { parseMoney } from '@taxsuite/tax-engine';
import { ServiceError } from './errors';
import {
  parseTrialBalanceJson,
  TRIAL_BALANCE_SCHEMA_VERSION,
  type SidedAmount,
  type TrialBalance,
  type TrialBalanceLedger,
} from './books-trial-balance';
import type { TallyHandshake, TallySource } from './books';

/**
 * Client for the SVMD Tally Connector 2.0 (backlog IMP-004A, IMP-004B, assumptions A-042, A-056).
 *
 * Wire protocol, as read from the connector's own source and README (it has been exercised against
 * its mock Tally server only, not a live TallyPrime):
 *  - `GET  /api/v1/status` reports health (`state`: green | amber | red | grey) and `openCompanies`.
 *  - `POST /api/v1/fetch` with `{ resource, company, from, to, filters: {} }` returns
 *    `{ schemaVersion: '1.0', data: [...], report }` for the small resources used here.
 * Every call is a read: the client has no code path that writes to Tally (R14).
 */

const SUPPORTED_SCHEMA_VERSION = '1.0';
const STATUS_TIMEOUT_MS = 5_000;
const FETCH_TIMEOUT_MS = 5 * 60_000;
const MAX_RESPONSE_CHARS = 25 * 1024 * 1024;
const MAX_GROUP_DEPTH = 50;
const PROFIT_AND_LOSS_LEDGER = 'profit & loss a/c';

export interface TallyConnectorClientOptions {
  /** Injectable for tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  statusTimeoutMs?: number;
  fetchTimeoutMs?: number;
}

interface ConnectorCompany {
  name: string;
  startDate: string | null;
  endDate: string | null;
}

interface ConnectorStatus {
  state: string;
  message: string;
  connectorVersion: string | null;
  companies: ConnectorCompany[];
}

interface ConnectorBalance {
  amount: string | null;
  side: string | null;
}

export interface ConnectorLedgerBalance {
  name: string;
  parent: string | null;
  openingBalance: ConnectorBalance;
  closingBalance: ConnectorBalance;
}

export interface ConnectorGroup {
  name: string;
  parent: string | null;
}

function unavailable(message: string): ServiceError {
  return new ServiceError('SERVICE_UNAVAILABLE', message);
}

function invalid(message: string): ServiceError {
  return new ServiceError('VALIDATION_FAILED', message);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Tally names its root as "Primary", sometimes behind a control character; both mean the root. */
function normaliseParent(value: string | null): string | null {
  if (value === null) return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f]/g, '').trim();
  return cleaned === '' || cleaned.toLowerCase() === 'primary' ? null : cleaned;
}

/** Exact two-place text for a non-negative connector magnitude; never rounds a stray third place. */
function twoPlaces(raw: string, ledger: string): string {
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw invalid(`Ledger "${ledger}" has a balance the connector returned as "${raw}"`);
  }
  const [whole = '0', fraction = ''] = raw.split('.');
  if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) {
    throw invalid(`Ledger "${ledger}" has a balance with more than two decimal places (${raw})`);
  }
  return `${whole}.${fraction.slice(0, 2).padEnd(2, '0')}`;
}

/** The connector marks debit and credit explicitly; a non-zero amount without a side is refused. */
function sidedFrom(balance: ConnectorBalance, ledger: string, label: string): SidedAmount {
  if (balance.amount === null) return { amount: '0.00', side: 'DR' };
  const amount = twoPlaces(balance.amount, ledger);
  if (balance.side === 'debit') return { amount, side: 'DR' };
  if (balance.side === 'credit') return { amount, side: 'CR' };
  if (amount === '0.00') return { amount, side: 'DR' };
  throw invalid(`Ledger "${ledger}" has a ${label} balance without a debit or credit side`);
}

function balanceOf(value: unknown): ConnectorBalance {
  const record = asRecord(value);
  return { amount: str(record['amount']), side: str(record['side']) };
}

/** Debit-positive signed amount. */
function signed(value: SidedAmount) {
  const amount = parseMoney(value.amount);
  return value.side === 'DR' ? amount : amount.negated();
}

/**
 * Builds the application's normalised trial balance (`svmd-tally-tb/1`) from the connector's
 * `ledgerBalances` and `groups` resources. Pure; the network is not touched.
 *
 *  - The primary group is found by walking each ledger's group chain to Tally's root; a group the
 *    connector did not list, or a cycle, is an error rather than a guess.
 *  - The connector gives opening and closing balances only, so `debit` and `credit` here are the
 *    net movement between them, not Tally's gross period totals (A-056).
 *  - The reserved "Profit & Loss A/c" ledger (directly under Tally's root) is held at its opening
 *    balance so the current period's profit is not counted twice (A-056).
 */
export function trialBalanceFromConnector(input: {
  company: { name: string };
  periodStart: string;
  periodEnd: string;
  connectorVersion?: string | null;
  groups: readonly ConnectorGroup[];
  ledgerBalances: readonly ConnectorLedgerBalance[];
}): TrialBalance {
  const groupByName = new Map<string, ConnectorGroup>();
  for (const group of input.groups) groupByName.set(group.name.toLowerCase(), group);

  const primaryOf = (groupName: string, ledger: string): string => {
    let current = groupByName.get(groupName.toLowerCase());
    if (!current) {
      throw invalid(`Ledger "${ledger}" sits in group "${groupName}", which Tally did not list`);
    }
    for (let depth = 0; depth < MAX_GROUP_DEPTH; depth += 1) {
      const parentName = normaliseParent(current.parent);
      if (parentName === null) return current.name;
      const parent = groupByName.get(parentName.toLowerCase());
      if (!parent) {
        throw invalid(
          `Group "${parentName}" (parent of "${current.name}") was not listed by Tally`,
        );
      }
      current = parent;
    }
    throw invalid(`The group chain above ledger "${ledger}" is too deep or loops`);
  };

  const ledgers: TrialBalanceLedger[] = input.ledgerBalances.map((row) => {
    const immediate = normaliseParent(row.parent);
    const opening = sidedFrom(row.openingBalance, row.name, 'opening');
    // Tally's ledger closing balance for the reserved "Profit & Loss A/c" already carries the
    // period's profit, which the income and expense ledgers also carry. A pre-closing trial balance
    // holds that ledger at its opening (brought-forward) balance (assumption A-056).
    const closing =
      immediate === null && row.name.trim().toLowerCase() === PROFIT_AND_LOSS_LEDGER
        ? opening
        : sidedFrom(row.closingBalance, row.name, 'closing');
    const movement = signed(closing).minus(signed(opening));
    return {
      ledgerName: row.name,
      // A ledger directly under Tally's root (for example "Profit & Loss A/c") has no group above it.
      tallyGroup: immediate ?? 'Primary',
      primaryGroup: immediate === null ? 'Primary' : primaryOf(immediate, row.name),
      opening,
      debit: movement.greaterThan(0) ? movement.toFixed(2) : '0.00',
      credit: movement.lessThan(0) ? movement.negated().toFixed(2) : '0.00',
      closing,
    };
  });

  const candidate: TrialBalance = {
    schemaVersion: TRIAL_BALANCE_SCHEMA_VERSION,
    company: { name: input.company.name },
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    ...(input.connectorVersion ? { connectorVersion: input.connectorVersion } : {}),
    ledgers,
  };
  // Run the result through the same contract the file import uses, so both routes agree.
  return parseTrialBalanceJson(JSON.stringify(candidate));
}

/**
 * The live connector slot. It talks to a validated loopback address only (see
 * `resolveTallyConnectorUrl`), follows no redirects and never sends client data anywhere.
 */
export class HttpTallySource implements TallySource {
  private readonly fetchImpl: typeof fetch;
  private readonly statusTimeoutMs: number;
  private readonly fetchTimeoutMs: number;

  constructor(
    private readonly baseUrl: string,
    options: TallyConnectorClientOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.statusTimeoutMs = options.statusTimeoutMs ?? STATUS_TIMEOUT_MS;
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? FETCH_TIMEOUT_MS;
  }

  private async call(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: init.body === undefined ? {} : { 'Content-Type': 'application/json' },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw unavailable(
        'The Tally connector did not answer. Start it and open the company in Tally.',
      );
    }
    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) {
      throw unavailable('The Tally connector returned more data than the application accepts');
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw unavailable('The Tally connector returned something that is not JSON');
    }
    const record = asRecord(body);
    if (!response.ok) {
      const detail = str(record['error']) ?? `HTTP ${response.status}`;
      const code = str(record['code']);
      throw unavailable(
        `The Tally connector refused the request${code ? ` (${code})` : ''}: ${detail}`,
      );
    }
    return record;
  }

  private async readStatus(): Promise<ConnectorStatus> {
    const body = await this.call('/api/v1/status', { method: 'GET' }, this.statusTimeoutMs);
    const companies = Array.isArray(body['openCompanies']) ? body['openCompanies'] : [];
    return {
      state: str(body['state']) ?? 'unknown',
      message: str(body['message']) ?? '',
      connectorVersion: str(body['connectorVersion']),
      companies: companies.flatMap((entry): ConnectorCompany[] => {
        const record = asRecord(entry);
        const name = str(record['name']);
        return name
          ? [{ name, startDate: str(record['startDate']), endDate: str(record['endDate']) }]
          : [];
      }),
    };
  }

  async handshake(): Promise<TallyHandshake> {
    let status: ConnectorStatus;
    try {
      status = await this.readStatus();
    } catch (error) {
      return {
        status: 'UNREACHABLE',
        reason: error instanceof ServiceError ? error.message : 'The Tally connector failed',
      };
    }
    const base = status.connectorVersion ? { connectorVersion: status.connectorVersion } : {};
    if (status.state !== 'green') {
      const reason =
        status.state === 'grey'
          ? 'The Tally connector is still starting; try again in a few seconds'
          : status.message || `The Tally connector reports state "${status.state}"`;
      return { status: 'UNREACHABLE', reason, ...base };
    }
    const [only, ...others] = status.companies;
    if (!only) {
      return { status: 'UNREACHABLE', reason: 'No company is open in TallyPrime', ...base };
    }
    if (others.length > 0) {
      const names = status.companies.map((company) => company.name).join(', ');
      return {
        status: 'AVAILABLE',
        reason: `Several companies are open in Tally (${names}). Leave only this client's company open before importing.`,
        ...base,
      };
    }
    return {
      status: 'AVAILABLE',
      companyName: only.name,
      ...(only.startDate ? { periodStart: only.startDate } : {}),
      ...(only.endDate ? { periodEnd: only.endDate } : {}),
      ...base,
    };
  }

  private async fetchResource(
    resource: 'groups' | 'ledgerBalances',
    company: string,
    period: { start: string; end: string },
  ): Promise<{ data: Record<string, unknown>[]; report: Record<string, unknown> }> {
    const body = await this.call(
      '/api/v1/fetch',
      {
        method: 'POST',
        body: {
          resource,
          company,
          from: period.start,
          to: period.end,
          filters: {},
        },
      },
      this.fetchTimeoutMs,
    );
    if (body['schemaVersion'] !== SUPPORTED_SCHEMA_VERSION) {
      throw unavailable(
        `The Tally connector speaks schema ${String(body['schemaVersion'])}; this application reads ${SUPPORTED_SCHEMA_VERSION}`,
      );
    }
    const data = body['data'];
    if (!Array.isArray(data)) throw unavailable(`The connector's ${resource} answer has no data`);
    const report = asRecord(body['report']);
    if (report['recordsReturned'] !== data.length) {
      throw unavailable(`The connector's ${resource} answer is incomplete (record count differs)`);
    }
    if (report['sourceChangedDuringFetch'] === true) {
      throw new ServiceError(
        'CONFLICT',
        'The books changed in Tally while they were being fetched. Fetch again once nobody is posting.',
      );
    }
    return { data: data.map(asRecord), report };
  }

  async fetchTrialBalance(period: { start: string; end: string }): Promise<TrialBalance> {
    const status = await this.readStatus();
    if (status.state !== 'green') {
      throw unavailable(status.message || 'The Tally connector is not healthy');
    }
    if (status.companies.length === 0) throw unavailable('No company is open in TallyPrime');
    if (status.companies.length > 1) {
      throw new ServiceError(
        'CONFLICT',
        `Several companies are open in Tally (${status.companies.map((c) => c.name).join(', ')}). Leave only this client's company open and try again.`,
      );
    }
    const company = status.companies[0] as ConnectorCompany;
    if (
      company.startDate === null ||
      company.endDate === null ||
      period.start < company.startDate ||
      period.end > company.endDate
    ) {
      throw new ServiceError(
        'CONFLICT',
        `The open company's books run ${company.startDate ?? '?'} to ${company.endDate ?? '?'}, which does not cover the case period ${period.start} to ${period.end}`,
      );
    }

    const groups = await this.fetchResource('groups', company.name, period);
    const balances = await this.fetchResource('ledgerBalances', company.name, period);
    const covered = Array.isArray(balances.report['periodCovered'])
      ? (balances.report['periodCovered'] as unknown[]).map(asRecord)
      : [];
    if (!covered.some((p) => p['from'] === period.start && p['to'] === period.end)) {
      throw unavailable('The connector did not confirm it covered the requested period');
    }

    return trialBalanceFromConnector({
      company: { name: company.name },
      periodStart: period.start,
      periodEnd: period.end,
      connectorVersion: status.connectorVersion,
      groups: groups.data.flatMap((row): ConnectorGroup[] => {
        const name = str(row['name']);
        return name ? [{ name, parent: str(row['parent']) }] : [];
      }),
      ledgerBalances: balances.data.flatMap((row): ConnectorLedgerBalance[] => {
        const name = str(row['name']);
        return name
          ? [
              {
                name,
                parent: str(row['parent']),
                openingBalance: balanceOf(row['openingBalance']),
                closingBalance: balanceOf(row['closingBalance']),
              },
            ]
          : [];
      }),
    });
  }
}

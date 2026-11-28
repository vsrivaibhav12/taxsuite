import { createHash } from 'node:crypto';
import type { CaseStatus, UUID } from '@taxsuite/domain';
import {
  MAX_TRIAL_BALANCE_BYTES,
  deriveStatements,
  parseTrialBalanceCsv,
  parseTrialBalanceJson,
  type BooksStatements,
  type TrialBalance,
  type TrialBalanceLedger,
} from './books-trial-balance';
import { ServiceError, type ActorContext } from './errors';

export * from './books-trial-balance';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const BOOKS_IMPORT_FORMATS = ['JSON', 'CSV'] as const;
export type BooksImportFormat = (typeof BOOKS_IMPORT_FORMATS)[number];
export type BooksSourceKind = 'FILE_JSON' | 'FILE_CSV' | 'CONNECTOR';

/**
 * Working classification of a ledger. It is a bridge, not an ITR schedule line: the profit and loss
 * and balance sheet schedules (ITR-3, 3CD) arrive with TAX-PGBP-003 and ITR-006 and will map from
 * these. Until then nothing computes from a mapping.
 */
export const BOOKS_LINES = [
  'TURNOVER',
  'OTHER_INCOME',
  'PURCHASES',
  'DIRECT_EXPENSES',
  'INDIRECT_EXPENSES',
  'DEPRECIATION',
  'CAPITAL',
  'LOANS',
  'CURRENT_LIABILITIES',
  'FIXED_ASSETS',
  'INVESTMENTS',
  'CURRENT_ASSETS',
  'NOT_APPLICABLE',
] as const;
export type BooksLine = (typeof BOOKS_LINES)[number];
const BOOKS_LINE_SET = new Set<string>(BOOKS_LINES);

export interface BooksImportSummary {
  id: UUID;
  caseId: UUID;
  sourceKind: BooksSourceKind;
  /**
   * REVIEW_REQUIRED until a preparer confirms the snapshot (R12); IMPORTED once confirmed.
   * Nothing computes from a snapshot that is still REVIEW_REQUIRED.
   */
  status: 'REVIEW_REQUIRED' | 'IMPORTED' | 'FAILED';
  companyName: string;
  periodStart: string;
  periodEnd: string;
  connectorVersion: string | null;
  snapshotSha256: string;
  ledgerCount: number;
  statements: BooksStatements;
  importedAt: string;
  importedBy: UUID | null;
  confirmedAt: string | null;
  confirmedBy: UUID | null;
}

export interface LedgerMapping {
  ledgerName: string;
  line: BooksLine;
}

export interface BooksImportDetail extends BooksImportSummary {
  ledgers: TrialBalanceLedger[];
  /** The client's saved mapping for ledgers in this snapshot (per client, so it carries to next year). */
  mappings: LedgerMapping[];
}

export interface BooksCaseContext {
  id: UUID;
  clientId: UUID;
  status: CaseStatus;
  periodStart: string;
  periodEnd: string;
}

export interface BooksImportInsert {
  firmId: UUID;
  clientId: UUID;
  caseId: UUID;
  sourceKind: BooksSourceKind;
  snapshotSha256: string;
  trialBalance: TrialBalance;
  statements: BooksStatements;
  actorId: UUID;
  correlationId?: string;
}

export interface BooksImportConfirm {
  firmId: UUID;
  caseId: UUID;
  importId: UUID;
  actorId: UUID;
  correlationId?: string;
}

export interface BooksMappingUpsert {
  firmId: UUID;
  clientId: UUID;
  caseId: UUID;
  mappings: LedgerMapping[];
  actorId: UUID;
  correlationId?: string;
}

export interface BooksRepository {
  findCase(firmId: UUID, caseId: UUID): Promise<BooksCaseContext | null>;
  hasImportWithSnapshot(firmId: UUID, caseId: UUID, snapshotSha256: string): Promise<boolean>;
  insertImport(input: BooksImportInsert): Promise<BooksImportSummary>;
  listImports(firmId: UUID, caseId: UUID): Promise<BooksImportSummary[]>;
  getImport(firmId: UUID, caseId: UUID, importId: UUID): Promise<BooksImportDetail | null>;
  /** Moves REVIEW_REQUIRED to IMPORTED; null when the snapshot is missing or already confirmed. */
  confirmImport(input: BooksImportConfirm): Promise<BooksImportSummary | null>;
  upsertMappings(input: BooksMappingUpsert): Promise<LedgerMapping[]>;
}

export type TallyConnectorStatus =
  'AVAILABLE' | 'NOT_CONFIGURED' | 'PROTOCOL_PENDING' | 'UNREACHABLE';

export interface TallyHandshake {
  status: TallyConnectorStatus;
  reason?: string;
  connectorVersion?: string;
  /** The company open in Tally and its accounting period, once a live connector reports them. */
  companyName?: string;
  periodStart?: string;
  periodEnd?: string;
}

/**
 * Port to the SVMD Tally Connector (backlog IMP-004A, IMP-004B). Read-only by construction: there
 * is no write method, so nothing can change a company in Tally (R14). `fetchTrialBalance` returns
 * the normalised trial balance for exactly the requested period or throws.
 */
export interface TallySource {
  handshake(): Promise<TallyHandshake>;
  fetchTrialBalance(period: { start: string; end: string }): Promise<TrialBalance>;
}

/** The connector slot while no connector is wired. Reports itself honestly and imports nothing. */
export class UnconfiguredTallySource implements TallySource {
  constructor(private readonly reason = 'TALLY_CONNECTOR_URL is not set') {}

  handshake(): Promise<TallyHandshake> {
    return Promise.resolve({ status: 'NOT_CONFIGURED', reason: this.reason });
  }

  fetchTrialBalance(): Promise<TrialBalance> {
    return Promise.reject(
      new ServiceError(
        'SERVICE_UNAVAILABLE',
        `The Tally connector is not available: ${this.reason}. Import an export file instead.`,
      ),
    );
  }
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The connector runs on the same machine as the application; client books never leave it. Anything
 * but a loopback http(s) address is refused, which also stops the API being used to reach an
 * arbitrary host (SSRF).
 */
export function resolveTallyConnectorUrl(raw: string | undefined): {
  url?: string;
  problem?: string;
} {
  if (raw === undefined || raw.trim() === '') return { problem: 'TALLY_CONNECTOR_URL is not set' };
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { problem: 'TALLY_CONNECTOR_URL is not a valid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { problem: 'TALLY_CONNECTOR_URL must be http or https' };
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    return {
      problem: 'TALLY_CONNECTOR_URL must point at this machine (127.0.0.1, localhost or [::1])',
    };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { problem: 'TALLY_CONNECTOR_URL must not carry credentials' };
  }
  return { url: parsed.toString().replace(/\/$/, '') };
}

/**
 * A connector at a validated loopback address whose wire protocol is not fixed yet. It exists so
 * the handshake and import wiring are exercised end to end; the two calls below are the only
 * places to fill in once the connector's contract is known.
 */
export class LoopbackTallySource implements TallySource {
  constructor(private readonly url: string) {}

  handshake(): Promise<TallyHandshake> {
    return Promise.resolve({
      status: 'PROTOCOL_PENDING',
      reason: `Connector address ${this.url} is accepted, but its protocol is not implemented yet`,
    });
  }

  fetchTrialBalance(): Promise<TrialBalance> {
    return Promise.reject(
      new ServiceError(
        'SERVICE_UNAVAILABLE',
        'The Tally connector protocol is not implemented yet. Import an export file instead.',
      ),
    );
  }
}

export function tallySourceFromEnv(raw: string | undefined): TallySource {
  const resolved = resolveTallyConnectorUrl(raw);
  if (resolved.url) return new LoopbackTallySource(resolved.url);
  return new UnconfiguredTallySource(resolved.problem);
}

function requireUuid(value: unknown, path: string): UUID {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new ServiceError('VALIDATION_FAILED', `${path.slice(1)} must be a valid UUID`, [
      { path, code: 'INVALID_VALUE', message: 'must be a valid UUID' },
    ]);
  }
  return value;
}

/**
 * Imports accounting books for a case as a proposal (R12): the snapshot is stored with its hash and
 * tie-outs, a preparer reviews and confirms it, and only then may a later release use it. The
 * service is read-only towards the source system (R14) and holds no tax logic.
 */
export class BooksService {
  constructor(
    private readonly repository: BooksRepository,
    private readonly source: TallySource,
  ) {}

  handshake(): Promise<TallyHandshake> {
    return this.source.handshake();
  }

  private async requireCase(
    actor: ActorContext,
    caseId: UUID,
    options: { editable: boolean },
  ): Promise<BooksCaseContext> {
    const taxCase = await this.repository.findCase(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (options.editable && taxCase.status === 'CANCELLED') {
      throw new ServiceError('CONFLICT', `Case ${taxCase.id} is CANCELLED and accepts no changes`);
    }
    return taxCase;
  }

  private async persist(
    actor: ActorContext,
    taxCase: BooksCaseContext,
    trialBalance: TrialBalance,
    sourceKind: BooksSourceKind,
    snapshotSha256: string,
  ): Promise<BooksImportSummary> {
    // IMP-004A: the snapshot is bound to the case's accounting period.
    if (
      trialBalance.periodStart !== taxCase.periodStart ||
      trialBalance.periodEnd !== taxCase.periodEnd
    ) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        `The books cover ${trialBalance.periodStart} to ${trialBalance.periodEnd}, but this case is for ${taxCase.periodStart} to ${taxCase.periodEnd}`,
        [
          {
            path: '/periodStart',
            code: 'PERIOD_MISMATCH',
            message: 'The accounting period must equal the case period',
          },
        ],
      );
    }
    if (await this.repository.hasImportWithSnapshot(actor.firmId, taxCase.id, snapshotSha256)) {
      throw new ServiceError('CONFLICT', 'This exact snapshot is already imported for the case');
    }
    return this.repository.insertImport({
      firmId: actor.firmId,
      clientId: taxCase.clientId,
      caseId: taxCase.id,
      sourceKind,
      snapshotSha256,
      trialBalance,
      statements: deriveStatements(trialBalance.ledgers),
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  /** File fallback: the content of an export in the normalised JSON or CSV form. */
  async importFile(
    actor: ActorContext,
    caseId: UUID,
    input: { format: BooksImportFormat; content: string },
  ): Promise<BooksImportSummary> {
    const validCaseId = requireUuid(caseId, '/caseId');
    if (!(BOOKS_IMPORT_FORMATS as readonly string[]).includes(input.format)) {
      throw new ServiceError('VALIDATION_FAILED', 'format must be JSON or CSV', [
        { path: '/format', code: 'INVALID_VALUE', message: 'format must be JSON or CSV' },
      ]);
    }
    if (typeof input.content !== 'string' || input.content.length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'content is required');
    }
    if (Buffer.byteLength(input.content, 'utf8') > MAX_TRIAL_BALANCE_BYTES) {
      throw new ServiceError('VALIDATION_FAILED', 'The file is larger than 5 MB');
    }
    const taxCase = await this.requireCase(actor, validCaseId, { editable: true });
    const trialBalance =
      input.format === 'JSON'
        ? parseTrialBalanceJson(input.content)
        : parseTrialBalanceCsv(input.content);
    const sha = createHash('sha256').update(input.content, 'utf8').digest('hex');
    return this.persist(
      actor,
      taxCase,
      trialBalance,
      input.format === 'JSON' ? 'FILE_JSON' : 'FILE_CSV',
      sha,
    );
  }

  /** Pulls the case period's trial balance from the connector (read-only). */
  async importFromConnector(actor: ActorContext, caseId: UUID): Promise<BooksImportSummary> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const taxCase = await this.requireCase(actor, validCaseId, { editable: true });
    const trialBalance = await this.source.fetchTrialBalance({
      start: taxCase.periodStart,
      end: taxCase.periodEnd,
    });
    const sha = createHash('sha256').update(JSON.stringify(trialBalance), 'utf8').digest('hex');
    return this.persist(actor, taxCase, trialBalance, 'CONNECTOR', sha);
  }

  async listImports(actor: ActorContext, caseId: UUID): Promise<BooksImportSummary[]> {
    const validCaseId = requireUuid(caseId, '/caseId');
    await this.requireCase(actor, validCaseId, { editable: false });
    return this.repository.listImports(actor.firmId, validCaseId);
  }

  async getImport(actor: ActorContext, caseId: UUID, importId: UUID): Promise<BooksImportDetail> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const validImportId = requireUuid(importId, '/importId');
    await this.requireCase(actor, validCaseId, { editable: false });
    const detail = await this.repository.getImport(actor.firmId, validCaseId, validImportId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'Books import not found for this case');
    return detail;
  }

  /** A preparer confirms the snapshot. A trial balance that does not balance cannot be confirmed. */
  async confirmImport(
    actor: ActorContext,
    caseId: UUID,
    importId: UUID,
  ): Promise<BooksImportSummary> {
    const validCaseId = requireUuid(caseId, '/caseId');
    const validImportId = requireUuid(importId, '/importId');
    await this.requireCase(actor, validCaseId, { editable: true });
    const detail = await this.repository.getImport(actor.firmId, validCaseId, validImportId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'Books import not found for this case');
    if (detail.statements.trialBalance.difference !== '0.00') {
      throw new ServiceError(
        'CONFLICT',
        `The trial balance is out by ${detail.statements.trialBalance.difference}; re-export it from the books before confirming`,
      );
    }
    const confirmed = await this.repository.confirmImport({
      firmId: actor.firmId,
      caseId: validCaseId,
      importId: validImportId,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!confirmed) throw new ServiceError('CONFLICT', 'The import is already confirmed');
    return confirmed;
  }

  async saveMappings(
    actor: ActorContext,
    caseId: UUID,
    mappings: LedgerMapping[],
  ): Promise<LedgerMapping[]> {
    const validCaseId = requireUuid(caseId, '/caseId');
    if (!Array.isArray(mappings) || mappings.length === 0 || mappings.length > 5000) {
      throw new ServiceError('VALIDATION_FAILED', 'mappings must hold between 1 and 5000 entries');
    }
    const seen = new Set<string>();
    for (const [index, mapping] of mappings.entries()) {
      const name = typeof mapping?.ledgerName === 'string' ? mapping.ledgerName.trim() : '';
      if (name.length === 0 || name.length > 200 || seen.has(name.toLowerCase())) {
        throw new ServiceError('VALIDATION_FAILED', `mappings[${index}].ledgerName is not valid`);
      }
      seen.add(name.toLowerCase());
      if (!BOOKS_LINE_SET.has(mapping.line)) {
        throw new ServiceError('VALIDATION_FAILED', `mappings[${index}].line is not a known line`);
      }
    }
    const taxCase = await this.requireCase(actor, validCaseId, { editable: true });
    return this.repository.upsertMappings({
      firmId: actor.firmId,
      clientId: taxCase.clientId,
      caseId: validCaseId,
      mappings: mappings.map((m) => ({ ledgerName: m.ledgerName.trim(), line: m.line })),
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }
}

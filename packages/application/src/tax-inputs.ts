import { defaultStatementLine } from '@taxsuite/tax-engine';
import { createHash } from 'node:crypto';
import type {
  CaseStatus,
  DecimalString,
  LawFramework,
  TaxCreditType,
  UUID,
} from '@taxsuite/domain';
import { isCapitalGainsLossHead, isCatalogueDeductionCode } from '@taxsuite/domain';
import { canonicalJson } from './canonical';
import type { CaseChangeHook } from './case-auto-advance';
import type { RuleReleaseSummary } from './computations';
import type {
  DeductionClaimRecord,
  IncomeItemRecord,
  TaxCreditRecord,
  TaxElectionRecord,
  TaxFactRecord,
  WorkflowCase,
  WorkflowRepository,
} from './document-workflow';
import { validateElectionDeclaration, type ElectionDeclarationInput } from './election-definitions';
import { ServiceError, type ActorContext } from './errors';
import type { TaxCaseRepository } from './tax-cases';

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;
const CODE = /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const LOCKED_CASE_STATUSES: ReadonlySet<CaseStatus> = new Set([
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'CANCELLED',
]);

export const INCOME_HEADS = [
  'SALARY',
  'HOUSE_PROPERTY',
  'BUSINESS_PROFESSION',
  'CAPITAL_GAINS',
  'OTHER_SOURCES',
  'EXEMPT',
  'AGRICULTURAL',
  'SPECIAL_RATE',
  'OTHER',
] as const;
export type IncomeHeadCode = (typeof INCOME_HEADS)[number];

export const EVIDENCE_STATUSES = [
  'NOT_REVIEWED',
  'SUPPORTED',
  'PARTIAL',
  'UNSUPPORTED',
  'NOT_REQUIRED',
] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export const CREDIT_TYPES = [
  'TDS',
  'TCS',
  'ADVANCE_TAX',
  'SELF_ASSESSMENT_TAX',
  'FOREIGN_TAX_CREDIT',
  'OTHER',
] as const;

export interface ForeignCurrencyInput {
  originalCurrencyCode: string;
  originalGrossAmount: string;
  exchangeRateToInr: string;
  exchangeRateDate: string;
  exchangeRateSource: string;
  conversionRuleReference: string;
}

export interface IncomeItemInput {
  headCode: IncomeHeadCode;
  subheadCode?: string | null;
  sourceName?: string | null;
  grossAmount: string;
  exemptAmount: string;
  taxableAmount?: string | null;
  foreignCurrency?: ForeignCurrencyInput | null;
  description?: string | null;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
  details?: Record<string, unknown>;
}

export type IncomeItemPatch = Partial<Omit<IncomeItemInput, 'headCode'>>;

export interface DeductionClaimInput {
  provisionCode: string;
  claimedAmount: string;
  eligibleAmount?: string | null;
  approvedAmount?: string | null;
  evidenceStatus: EvidenceStatus;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
  reviewerNote?: string | null;
  details?: Record<string, unknown>;
}

export type DeductionClaimPatch = Partial<Omit<DeductionClaimInput, 'provisionCode'>>;

export interface TaxCreditInput {
  creditType: TaxCreditType;
  deductorOrBank?: string | null;
  identifierFingerprint?: string | null;
  amountClaimed: string;
  amountMatched?: string | null;
  challanOrReference?: string | null;
  paymentDate?: string | null;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
  details?: Record<string, unknown>;
}

export type TaxCreditPatch = Partial<Omit<TaxCreditInput, 'creditType'>>;

export interface TaxElectionInput {
  electionCode: string;
  selectedValue: unknown;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  evidenceDocumentId?: UUID | null;
  sourceReference?: string | null;
}

export type TaxElectionPatch = Partial<Omit<TaxElectionInput, 'electionCode'>>;

/**
 * Read-only source of the releases this server can resolve. The computation
 * service implements it from the same release contract the engine uses, so the
 * workspace and the engine can never disagree about the declared values.
 */
export interface ElectionDefinitionSource {
  listReleases(framework: LawFramework): RuleReleaseSummary[];
}

export type IncomeItemInsert = Omit<IncomeItemRecord, 'id' | 'createdAt' | 'updatedAt'> & {
  firmId: UUID;
  actorId: UUID;
  correlationId?: string;
};
export type IncomeItemUpdate = {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
  correlationId?: string;
};

export type DeductionInsert = Omit<DeductionClaimRecord, 'id' | 'createdAt' | 'updatedAt'> & {
  firmId: UUID;
  actorId: UUID;
  correlationId?: string;
};
export type DeductionUpdate = {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
  correlationId?: string;
};

export type TaxCreditInsert = Omit<TaxCreditRecord, 'id' | 'createdAt' | 'updatedAt'> & {
  firmId: UUID;
  actorId: UUID;
  correlationId?: string;
};
export type TaxCreditUpdate = {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
  correlationId?: string;
};

export type TaxElectionInsert = Omit<TaxElectionRecord, 'id' | 'createdAt' | 'updatedAt'> & {
  firmId: UUID;
  actorId: UUID;
  correlationId?: string;
};
export type TaxElectionUpdate = {
  firmId: UUID;
  caseId: UUID;
  itemId: UUID;
  expectedVersion: number;
  actorId: UUID;
  patch: Record<string, unknown>;
  correlationId?: string;
};

/**
 * A carried-forward loss balance held for the client and period. The workspace
 * has no way to enter one yet (the loss endpoints are published but not
 * implemented), but the table can hold rows, so the snapshot must carry them:
 * dropping them would let a computation ignore a loss silently.
 */
export interface LossBalanceRecord {
  id: UUID;
  lossHeadCode: string;
  lossTypeCode: string;
  originPeriodCode: string;
  openingAmount: DecimalString;
  utilisedAmount: DecimalString;
  closingAmount: DecimalString;
  verifiedStatus: 'UNVERIFIED' | 'VERIFIED' | 'DISPUTED';
  /** Date the return that reported the loss was filed (Schedule CFL), when recorded. */
  priorReturnFilingDate?: string;
}

/**
 * A capital-asset transaction held for the case. The snapshot freezes these so a computation
 * run works from exactly the transactions that were confirmed, not from whatever the case holds
 * when it is re-run.
 */
export interface CapitalTransactionSnapshotRecord {
  id: UUID;
  assetClass: string;
  assetIdentifier: string | null;
  transactionType: string;
  acquisitionDate: string | null;
  transferDate: string | null;
  quantity: DecimalString | null;
  grossConsideration: DecimalString | null;
  transferExpenses: DecimalString;
  acquisitionCost: DecimalString | null;
  improvementCost: DecimalString;
  sttAmount: DecimalString;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
}

export const REVISION_ENTITY_TYPES = [
  'INCOME_ITEM',
  'DEDUCTION_CLAIM',
  'TAX_CREDIT',
  'CAPITAL_TRANSACTION',
  'LOSS_BALANCE',
] as const;
export type RevisionEntityType = (typeof REVISION_ENTITY_TYPES)[number];

export interface RevisionFieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** Read-only view of one append-only revision, with the changed fields worked out. */
export interface InputRevisionView {
  id: UUID;
  entityType: RevisionEntityType;
  entityId: UUID;
  action: string;
  /** Record version after the change (the last version for a delete). */
  version: number | null;
  occurredAt: string;
  actor: { id: UUID | null; name: string | null };
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  correlationId: string | null;
  changes: RevisionFieldChange[];
}

/** Housekeeping columns are not taxpayer data; fingerprints are never shown. */
const REVISION_IGNORED_FIELDS = new Set(['updatedAt', 'createdAt', 'version']);

function withoutSensitive(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([key]) => !/fingerprint/i.test(key)),
  );
}

export function describeRevision(row: {
  id: UUID;
  entityType: string;
  entityId: UUID;
  actionCode: string;
  before: unknown;
  after: unknown;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  actorId: UUID | null;
  actorName: string | null;
  correlationId: string | null;
  occurredAt: string;
}): InputRevisionView {
  const before = withoutSensitive(row.before);
  const after = withoutSensitive(row.after);
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const changes: RevisionFieldChange[] = [];
  for (const field of fields) {
    if (REVISION_IGNORED_FIELDS.has(field)) continue;
    const previous = before[field] ?? null;
    const next = after[field] ?? null;
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      changes.push({ field, before: previous, after: next });
    }
  }
  const versionSource = row.actionCode === 'DELETE' ? before : after;
  const version = versionSource['version'];
  return {
    id: row.id,
    entityType: row.entityType as RevisionEntityType,
    entityId: row.entityId,
    action: row.actionCode,
    version: typeof version === 'number' ? version : null,
    occurredAt: row.occurredAt,
    actor: { id: row.actorId, name: row.actorName },
    sourceDocumentId: row.sourceDocumentId,
    sourceReference: row.sourceReference,
    correlationId: row.correlationId,
    changes,
  };
}

export interface TaxFactInput {
  factCode: string;
  value: unknown;
  valueType: string;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
}

export interface TaxFactFilter {
  factCode?: string;
  status?: 'PROPOSED' | 'CONFIRMED' | 'DISPUTED' | 'SUPERSEDED';
}

/**
 * The confirmed books import frozen with a snapshot (ITR-3 statements, assumption A-097): which import
 * and which of its bytes, and every ledger with the statement line it resolved to. The line is the
 * client's saved mapping, or else the default Tally's reserved groups give, or null when neither
 * decides. Freezing it here means a re-import or a mapping change makes the snapshot not current.
 */
export interface BookStatementsSnapshotRecord {
  importId: UUID;
  snapshotSha256: string;
  companyName: string;
  periodStart: string;
  periodEnd: string;
  ledgers: Array<{
    ledgerName: string;
    tallyGroup: string;
    primaryGroup: string;
    closingAmount: string;
    closingSide: 'DR' | 'CR';
    line: string | null;
  }>;
}

/** What the repository reads for the books section: the ledger with its saved mapping, unresolved. */
export interface BookStatementsSource extends Omit<BookStatementsSnapshotRecord, 'ledgers'> {
  ledgers: Array<
    Omit<BookStatementsSnapshotRecord['ledgers'][number], 'line'> & { mappedLine: string | null }
  >;
}

export interface InputSnapshotRecord {
  id: UUID;
  caseId: UUID;
  snapshotVersion: number;
  payload: unknown;
  sha256: string;
  createdBy: UUID | null;
  createdAt: string;
}

export interface InputSnapshotSummary {
  id: UUID;
  caseId: UUID;
  snapshotVersion: number;
  sha256: string;
  createdBy: UUID | null;
  createdAt: string;
}

export interface SnapshotRequirement {
  code: string;
  severity: 'BLOCKER' | 'WARNING';
  message: string;
  evidence?: Record<string, unknown>;
}

export interface SnapshotCompleteness {
  status: 'COMPLETE' | 'INCOMPLETE';
  requirements: SnapshotRequirement[];
  blockers: SnapshotRequirement[];
  warnings: SnapshotRequirement[];
  override: { used: boolean; reason: string | null; token: string | null };
}

export interface SnapshotCreateOptions {
  override?: { reason: string; token: string };
}

export const SNAPSHOT_SCHEMA_VERSION = 'taxsuite.confirmed-inputs.v2';

export const RESOLUTION_CODES = [
  'ACCEPTED',
  'CORRECTED',
  'WAIVED',
  'ESCALATED',
  'REJECTED',
] as const;
export type ResolutionCode = (typeof RESOLUTION_CODES)[number];

export interface ReconciliationItemRecord {
  id: UUID;
  matchStatus:
    'MATCHED' | 'MISMATCHED' | 'MISSING_A' | 'MISSING_B' | 'POSSIBLE_DUPLICATE' | 'NEEDS_REVIEW';
  sourceAReference: string | null;
  sourceBReference: string | null;
  amountA: DecimalString | null;
  amountB: DecimalString | null;
  differenceAmount: DecimalString | null;
  explanation: string | null;
  resolutionCode: ResolutionCode | null;
  resolutionNote: string | null;
  reviewedBy: UUID | null;
  reviewedAt: string | null;
  version: number;
  /** Structured detail: category, subject, linked imported facts and entered records. */
  itemData: Record<string, unknown>;
}

export interface ReconciliationRecord {
  id: UUID;
  caseId: UUID;
  reconciliationType: string;
  sourceA: string;
  sourceB: string;
  status: 'COMPLETED' | 'FAILED';
  summary: Record<string, unknown>;
  createdAt: string;
  completedAt: string | null;
  items: ReconciliationItemRecord[];
}

export interface ReconciliationRequest {
  reconciliationType: string;
  sourceA: string;
  sourceB: string;
}

/** Run-level summary without item detail, for dashboards and case workspaces. */
export interface ReconciliationSummaryRecord {
  id: UUID;
  reconciliationType: string;
  sourceA: string;
  sourceB: string;
  status: 'COMPLETED' | 'FAILED';
  summary: Record<string, unknown>;
  createdAt: string;
  completedAt: string | null;
}

/** Persistence port for confirmed tax inputs, provenance history and snapshots. */
export interface TaxInputRepository {
  listIncomeItems(firmId: UUID, caseId: UUID): Promise<IncomeItemRecord[]>;
  findIncomeItem(firmId: UUID, caseId: UUID, itemId: UUID): Promise<IncomeItemRecord | null>;
  insertIncomeItem(input: IncomeItemInsert): Promise<IncomeItemRecord>;
  updateIncomeItem(input: IncomeItemUpdate): Promise<IncomeItemRecord | null>;
  deleteIncomeItem(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  listDeductionClaims(firmId: UUID, caseId: UUID): Promise<DeductionClaimRecord[]>;
  findDeductionClaim(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<DeductionClaimRecord | null>;
  insertDeductionClaim(input: DeductionInsert): Promise<DeductionClaimRecord>;
  updateDeductionClaim(input: DeductionUpdate): Promise<DeductionClaimRecord | null>;
  deleteDeductionClaim(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  listTaxCredits(firmId: UUID, caseId: UUID): Promise<TaxCreditRecord[]>;
  findTaxCredit(firmId: UUID, caseId: UUID, itemId: UUID): Promise<TaxCreditRecord | null>;
  insertTaxCredit(input: TaxCreditInsert): Promise<TaxCreditRecord>;
  updateTaxCredit(input: TaxCreditUpdate): Promise<TaxCreditRecord | null>;
  deleteTaxCredit(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  listTaxElections(firmId: UUID, caseId: UUID): Promise<TaxElectionRecord[]>;
  listLossBalances(firmId: UUID, caseId: UUID): Promise<LossBalanceRecord[]>;
  /** The case's latest confirmed books import with each ledger's saved mapping; empty when none. */
  listBookStatementsForSnapshot(firmId: UUID, caseId: UUID): Promise<BookStatementsSource[]>;
  listCapitalTransactionsForSnapshot(
    firmId: UUID,
    caseId: UUID,
  ): Promise<CapitalTransactionSnapshotRecord[]>;
  findTaxElection(firmId: UUID, caseId: UUID, itemId: UUID): Promise<TaxElectionRecord | null>;
  insertTaxElection(input: TaxElectionInsert): Promise<TaxElectionRecord>;
  updateTaxElection(input: TaxElectionUpdate): Promise<TaxElectionRecord | null>;
  deleteTaxElection(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean>;

  createSnapshot(input: {
    firmId: UUID;
    caseId: UUID;
    payload: unknown;
    sha256: string;
    actorId: UUID;
  }): Promise<InputSnapshotRecord>;
  listSnapshots(firmId: UUID, caseId: UUID): Promise<InputSnapshotSummary[]>;
  findSnapshot(firmId: UUID, caseId: UUID, snapshotId: UUID): Promise<InputSnapshotRecord | null>;

  insertReconciliation(input: {
    firmId: UUID;
    caseId: UUID;
    reconciliationType: string;
    sourceA: string;
    sourceB: string;
    summary: Record<string, unknown>;
    items: Array<Omit<ReconciliationItemRecord, 'id'>>;
    actorId: UUID;
  }): Promise<ReconciliationRecord>;
  findReconciliation(firmId: UUID, caseId: UUID, runId: UUID): Promise<ReconciliationRecord | null>;
  listReconciliations(
    firmId: UUID,
    caseId: UUID,
    limit: number,
  ): Promise<ReconciliationSummaryRecord[]>;
  resolveReconciliationItem(input: {
    firmId: UUID;
    caseId: UUID;
    runId: UUID;
    itemId: UUID;
    expectedVersion: number;
    resolutionCode: ResolutionCode;
    note: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<ReconciliationItemRecord>;
}

function badField(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}

function money(value: unknown, field: string): DecimalString {
  if (typeof value !== 'string' || !MONEY.test(value)) {
    badField(`/${field}`, `${field} must be a non-negative decimal string with at most 2 decimals`);
  }
  return value;
}

function optionalMoney(value: unknown, field: string): DecimalString | null {
  if (value === undefined || value === null) return null;
  return money(value, field);
}

function optionalText(value: unknown, field: string, max = 300): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    badField(`/${field}`, `${field} must be text of at most ${max} characters`);
  }
  return value;
}

function requireCode(value: unknown, field: string): string {
  if (typeof value !== 'string' || !CODE.test(value)) {
    badField(`/${field}`, `${field} must be an upper/lower-case code of 2-64 characters`);
  }
  return value;
}

function requireText(value: unknown, field: string, max = 300): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    badField(`/${field}`, `${field} must be non-empty text of at most ${max} characters`);
  }
  return value;
}

function optionalUuid(value: unknown, field: string): UUID | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    badField(`/${field}`, `${field} must be a UUID`);
  }
  return value;
}

function detailsOf(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    badField('/details', 'details must be a JSON object');
  }
  return value as Record<string, unknown>;
}

/** Resolves each ledger's line: the saved mapping, else Tally's reserved-group default, else null. */
export function resolveBookStatements(
  sources: BookStatementsSource[],
): BookStatementsSnapshotRecord[] {
  return sources.map((source) => ({
    importId: source.importId,
    snapshotSha256: source.snapshotSha256,
    companyName: source.companyName,
    periodStart: source.periodStart,
    periodEnd: source.periodEnd,
    ledgers: source.ledgers.map((ledger) => ({
      ledgerName: ledger.ledgerName,
      tallyGroup: ledger.tallyGroup,
      primaryGroup: ledger.primaryGroup,
      closingAmount: ledger.closingAmount,
      closingSide: ledger.closingSide,
      line:
        ledger.mappedLine ?? defaultStatementLine(ledger.tallyGroup, ledger.primaryGroup) ?? null,
    })),
  }));
}

/** The six sections of a snapshot payload that carry case inputs. */
const INPUT_STATE_KEYS = [
  'confirmedFacts',
  'incomeItems',
  'deductionClaims',
  'taxCredits',
  'taxElections',
  'lossBalances',
  'capitalTransactions',
  'bookStatements',
] as const;

/**
 * The canonical confirmed-input state of a case: exactly the sections a snapshot
 * freezes. Snapshot creation and snapshot-currency checks both build it here, so
 * the two can never disagree about what counts as an input.
 */
export function buildInputState(input: {
  facts: Array<
    Pick<
      TaxFactRecord,
      | 'id'
      | 'factCode'
      | 'value'
      | 'valueType'
      | 'sourceDocumentId'
      | 'sourceReference'
      | 'confirmedAt'
    >
  >;
  income: IncomeItemRecord[];
  deductions: DeductionClaimRecord[];
  credits: TaxCreditRecord[];
  elections: TaxElectionRecord[];
  losses: LossBalanceRecord[];
  capitalTransactions: CapitalTransactionSnapshotRecord[];
  bookStatements?: BookStatementsSnapshotRecord[];
}) {
  return {
    confirmedFacts: [...input.facts]
      .sort((a, b) => a.factCode.localeCompare(b.factCode) || a.id.localeCompare(b.id))
      .map((fact) => ({
        id: fact.id,
        factCode: fact.factCode,
        value: fact.value,
        valueType: fact.valueType,
        sourceDocumentId: fact.sourceDocumentId,
        sourceReference: fact.sourceReference,
        confirmedAt: fact.confirmedAt,
      })),
    incomeItems: input.income.map(stripIncomeItem),
    deductionClaims: input.deductions.map(stripDeduction),
    taxCredits: input.credits.map(stripCredit),
    taxElections: input.elections.map(stripElection),
    lossBalances: [...input.losses].sort((a, b) => a.id.localeCompare(b.id)),
    capitalTransactions: [...input.capitalTransactions].sort((a, b) => a.id.localeCompare(b.id)),
    bookStatements: input.bookStatements ?? [],
  };
}

/**
 * Hash of the input sections of a live state or of a stored snapshot payload.
 * The values are normalised through JSON first so a live record and its stored
 * copy hash alike. Returns null when the payload lacks any input section (an
 * older schema), because currency cannot then be proven.
 */
export function inputStateSha256(source: Record<string, unknown>): string | null {
  const picked: Record<string, unknown> = {};
  for (const key of INPUT_STATE_KEYS) {
    // Snapshots taken before the books section existed hold none, the same as a case with no books.
    if (key === 'bookStatements' && source[key] === undefined) {
      picked[key] = [];
      continue;
    }
    if (!Array.isArray(source[key])) return null;
    picked[key] = source[key];
  }
  const normalised = JSON.parse(JSON.stringify(picked)) as Record<string, unknown>;
  return createHash('sha256').update(canonicalJson(normalised), 'utf8').digest('hex');
}

function stablePayload(payload: Record<string, unknown>): { text: string; sha256: string } {
  const text = canonicalJson(payload);
  return { text, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/**
 * Workflow completeness, not tax eligibility. These requirements describe the
 * minimum confirmed inputs the ITR-1 slice needs before a snapshot may feed a
 * computation run; they encode no statutory rule.
 */
export function assessCompleteness(input: {
  income: IncomeItemRecord[];
  deductions: DeductionClaimRecord[];
  credits: TaxCreditRecord[];
  elections: TaxElectionRecord[];
  facts: Array<{ factCode: string; value: unknown }>;
  losses?: LossBalanceRecord[];
  capitalTransactions?: CapitalTransactionSnapshotRecord[];
}): SnapshotCompleteness {
  const requirements: SnapshotRequirement[] = [];
  const blocker = (code: string, message: string, evidence?: Record<string, unknown>) =>
    requirements.push({ code, severity: 'BLOCKER', message, ...(evidence ? { evidence } : {}) });
  const warning = (code: string, message: string, evidence?: Record<string, unknown>) =>
    requirements.push({ code, severity: 'WARNING', message, ...(evidence ? { evidence } : {}) });

  const factOf = (code: string) => input.facts.find((fact) => fact.factCode === code);
  const salaryItems = input.income.filter((item) => item.headCode === 'SALARY');

  if (input.facts.length === 0) {
    blocker('CONFIRMED_FACTS_PRESENT', 'No confirmed tax fact exists for this case');
  }
  if (input.income.length === 0 && !(input.capitalTransactions ?? []).length) {
    blocker('INCOME_ITEMS_PRESENT', 'No structured income item has been recorded');
  }
  // The supported slices are ITR-1 (salary) and ITR-4 (presumptive business, with or without salary).
  const businessItems = input.income.filter((item) => item.headCode === 'BUSINESS_PROFESSION');
  const hasTransfers = (input.capitalTransactions ?? []).some(
    (transaction) => transaction.transactionType === 'TRANSFER',
  );
  if (salaryItems.length === 0 && businessItems.length === 0 && !hasTransfers) {
    blocker(
      'SALARY_INCOME_PRESENT',
      'The supported slices need at least one SALARY or presumptive BUSINESS_PROFESSION income item, or a recorded capital-asset transfer',
    );
  }
  if (salaryItems.length > 0 && !factOf('SALARY_TAXABLE')) {
    blocker(
      'SALARY_TAXABLE_CONFIRMED',
      'Salary income exists but no SALARY_TAXABLE fact has been confirmed',
    );
  }
  if (!input.elections.some((election) => election.electionCode === 'REGIME_PREFERENCE')) {
    blocker(
      'REGIME_ELECTION_RECORDED',
      'A REGIME_PREFERENCE election is required before a computation snapshot',
    );
  }
  const declaredTds = factOf('TDS_DEDUCTED')?.value;
  const tdsPaise =
    typeof declaredTds === 'string' && MONEY.test(declaredTds) ? paise(declaredTds) : 0n;
  const creditPaise = input.credits
    .filter((credit) => credit.creditType === 'TDS')
    .reduce((total, credit) => total + paise(credit.amountClaimed), 0n);
  if (tdsPaise > 0n && creditPaise === 0n) {
    blocker(
      'TDS_CREDIT_PRESENT',
      'A TDS amount is confirmed but no TDS tax credit has been recorded',
      { tds: formatPaise(tdsPaise) },
    );
  }
  for (const claim of input.deductions) {
    if (claim.evidenceStatus === 'NOT_REVIEWED' || claim.evidenceStatus === 'UNSUPPORTED') {
      warning(
        'DEDUCTION_EVIDENCE',
        `Deduction ${claim.provisionCode} has ${claim.evidenceStatus} evidence`,
        {
          deductionId: claim.id,
        },
      );
    }
  }
  // Capital-gains losses are set off by the engine (s.74); other heads still have no loss rule.
  const relevantLosses = (input.losses ?? []).filter(
    (loss) =>
      !isCapitalGainsLossHead(loss.lossHeadCode) &&
      (paise(loss.openingAmount) > 0n ||
        paise(loss.utilisedAmount) > 0n ||
        paise(loss.closingAmount) > 0n),
  );
  if (relevantLosses.length > 0) {
    warning(
      'LOSS_BALANCES_UNSUPPORTED',
      `${relevantLosses.length} loss balance(s) are recorded for this client and period, but no approved loss rule exists; a computation will be blocked rather than ignore them`,
      { lossBalanceIds: relevantLosses.map((loss) => loss.id) },
    );
  }
  for (const item of input.income) {
    if (!item.sourceDocumentId) {
      warning('INCOME_ITEM_SOURCE', `Income item ${item.id} has no source document`, {
        incomeItemId: item.id,
      });
    }
  }

  const blockers = requirements.filter((item) => item.severity === 'BLOCKER');
  const warnings = requirements.filter((item) => item.severity === 'WARNING');
  return {
    status: blockers.length === 0 ? 'COMPLETE' : 'INCOMPLETE',
    requirements,
    blockers,
    warnings,
    override: { used: false, reason: null, token: null },
  };
}

/** Stable digest over blocker codes, so an override cannot outlive the blocker set. */
export function blockerToken(blockers: readonly SnapshotRequirement[]): string {
  const value = [...new Set(blockers.map((blocker) => blocker.code))].sort().join('\n');
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export class TaxInputService {
  constructor(
    private readonly inputs: TaxInputRepository,
    private readonly workflow: WorkflowRepository,
    private readonly cases: TaxCaseRepository,
    private readonly releases: ElectionDefinitionSource,
    private readonly onCaseChanged?: CaseChangeHook,
  ) {}

  /**
   * Resolves the election definitions from the release the server itself holds
   * for the case framework and period. The request supplies a value only; every
   * code, permitted value and effective date is checked against the release.
   */
  private async validateElection(
    taxCase: WorkflowCase,
    declaration: ElectionDeclarationInput,
  ): Promise<ReturnType<typeof validateElectionDeclaration>> {
    const period = await this.cases.findPeriodByCode(taxCase.periodCode);
    if (!period) {
      throw new ServiceError(
        'CONFLICT',
        `The case period ${taxCase.periodCode} is not registered, so no election can be validated`,
      );
    }
    return validateElectionDeclaration(declaration, {
      framework: taxCase.framework,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      releases: this.releases.listReleases(taxCase.framework),
    });
  }

  private async requireCase(
    actor: ActorContext,
    caseId: UUID,
    options: { editable: boolean },
  ): Promise<WorkflowCase> {
    const record = await this.workflow.findCase(actor.firmId, caseId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (options.editable && LOCKED_CASE_STATUSES.has(record.status)) {
      throw new ServiceError(
        'CONFLICT',
        `Case ${record.id} is ${record.status} and no longer accepts input changes`,
      );
    }
    return record;
  }

  private async requireDocument(
    actor: ActorContext,
    caseId: UUID,
    documentId: UUID | null,
  ): Promise<void> {
    if (!documentId) return;
    const document = await this.workflow.findDocument(actor.firmId, documentId);
    if (!document || document.caseId !== caseId) {
      throw new ServiceError('NOT_FOUND', 'Source document not found for this case');
    }
  }

  private async record(
    actor: ActorContext,
    caseId: UUID,
    entityType: string,
    entityId: UUID,
    actionCode: string,
    before: unknown,
    after: unknown,
    evidence: { sourceDocumentId?: UUID | null; sourceReference?: string | null } = {},
  ): Promise<void> {
    await this.workflow.recordRevision({
      firmId: actor.firmId,
      caseId,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
      revision: {
        entityType,
        entityId,
        actionCode,
        before: before ?? null,
        after: after ?? null,
        ...(evidence.sourceDocumentId !== undefined
          ? { sourceDocumentId: evidence.sourceDocumentId }
          : {}),
        ...(evidence.sourceReference !== undefined
          ? { sourceReference: evidence.sourceReference }
          : {}),
      },
    });
    await this.workflow.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType,
      entityId,
      actionCode,
      before: before ?? null,
      after: after ?? null,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }

  async listIncomeItems(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.listIncomeItems(actor.firmId, caseId);
  }

  async getIncomeItem(actor: ActorContext, caseId: UUID, itemId: UUID) {
    const item = await this.inputs.findIncomeItem(actor.firmId, caseId, itemId);
    if (!item) throw new ServiceError('NOT_FOUND', 'Income item not found in this case');
    return item;
  }

  async createIncomeItem(actor: ActorContext, caseId: UUID, input: IncomeItemInput) {
    await this.requireCase(actor, caseId, { editable: true });
    const documentId = optionalUuid(input.sourceDocumentId, 'sourceDocumentId');
    await this.requireDocument(actor, caseId, documentId);
    if (!INCOME_HEADS.includes(input.headCode)) badField('/headCode', 'headCode is not supported');
    const record = await this.inputs.insertIncomeItem({
      firmId: actor.firmId,
      caseId,
      headCode: input.headCode,
      subheadCode: optionalText(input.subheadCode, 'subheadCode', 100),
      sourceName: optionalText(input.sourceName, 'sourceName'),
      grossAmount: money(input.grossAmount, 'grossAmount'),
      exemptAmount: money(input.exemptAmount, 'exemptAmount'),
      taxableAmount: optionalMoney(input.taxableAmount, 'taxableAmount'),
      currencyCode: 'INR',
      foreignCurrency: input.foreignCurrency
        ? {
            originalCurrencyCode: requireCode(
              input.foreignCurrency.originalCurrencyCode,
              'foreignCurrency.originalCurrencyCode',
            ),
            originalGrossAmount: money(
              input.foreignCurrency.originalGrossAmount,
              'foreignCurrency.originalGrossAmount',
            ),
            exchangeRateToInr: money(
              input.foreignCurrency.exchangeRateToInr,
              'foreignCurrency.exchangeRateToInr',
            ),
            exchangeRateDate: requireText(
              input.foreignCurrency.exchangeRateDate,
              'foreignCurrency.exchangeRateDate',
              10,
            ),
            exchangeRateSource: requireText(
              input.foreignCurrency.exchangeRateSource,
              'foreignCurrency.exchangeRateSource',
            ),
            conversionRuleReference: requireText(
              input.foreignCurrency.conversionRuleReference,
              'foreignCurrency.conversionRuleReference',
            ),
          }
        : null,
      description: optionalText(input.description, 'description', 2000),
      sourceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      details: detailsOf(input.details),
      version: 1,
      actorId: actor.userId,
    } as IncomeItemInsert);
    await this.record(actor, caseId, 'INCOME_ITEM', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    await this.startCollecting(actor, caseId);
    return record;
  }

  /**
   * The first income item on a draft case means information is now being collected, so the case
   * moves from DRAFT to COLLECTING without a separate click. Best effort: a concurrent edit or a
   * refusal never fails the entry that triggered it, and only DRAFT is ever advanced.
   */
  private async startCollecting(actor: ActorContext, caseId: UUID): Promise<void> {
    try {
      const current = await this.cases.findById(actor.firmId, caseId);
      if (!current || current.status !== 'DRAFT') return;
      await this.cases.update(actor.firmId, caseId, { status: 'COLLECTING' }, current.version);
    } catch {
      // The preparer can still start collecting from the case header.
    }
  }

  async updateIncomeItem(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: IncomeItemPatch,
    expectedVersion: number,
  ) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getIncomeItem(actor, caseId, itemId);
    const documentId =
      patch.sourceDocumentId === undefined
        ? undefined
        : optionalUuid(patch.sourceDocumentId, 'sourceDocumentId');
    if (documentId) await this.requireDocument(actor, caseId, documentId);
    const changes: Record<string, unknown> = {};
    if (patch.subheadCode !== undefined)
      changes.subheadCode = optionalText(patch.subheadCode, 'subheadCode', 100);
    if (patch.sourceName !== undefined)
      changes.sourceName = optionalText(patch.sourceName, 'sourceName');
    if (patch.grossAmount !== undefined)
      changes.grossAmount = money(patch.grossAmount, 'grossAmount');
    if (patch.exemptAmount !== undefined)
      changes.exemptAmount = money(patch.exemptAmount, 'exemptAmount');
    if (patch.taxableAmount !== undefined)
      changes.taxableAmount = optionalMoney(patch.taxableAmount, 'taxableAmount');
    if (patch.description !== undefined)
      changes.description = optionalText(patch.description, 'description', 2000);
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.details !== undefined) changes.details = detailsOf(patch.details);
    if (patch.sourceDocumentId !== undefined) changes.sourceDocumentId = documentId;
    if (patch.foreignCurrency !== undefined) {
      changes.foreignCurrency = patch.foreignCurrency
        ? {
            originalCurrencyCode: requireCode(
              patch.foreignCurrency.originalCurrencyCode,
              'foreignCurrency.originalCurrencyCode',
            ),
            originalGrossAmount: money(
              patch.foreignCurrency.originalGrossAmount,
              'foreignCurrency.originalGrossAmount',
            ),
            exchangeRateToInr: money(
              patch.foreignCurrency.exchangeRateToInr,
              'foreignCurrency.exchangeRateToInr',
            ),
            exchangeRateDate: requireText(
              patch.foreignCurrency.exchangeRateDate,
              'foreignCurrency.exchangeRateDate',
              10,
            ),
            exchangeRateSource: requireText(
              patch.foreignCurrency.exchangeRateSource,
              'foreignCurrency.exchangeRateSource',
            ),
            conversionRuleReference: requireText(
              patch.foreignCurrency.conversionRuleReference,
              'foreignCurrency.conversionRuleReference',
            ),
          }
        : null;
    }
    if (Object.keys(changes).length === 0) return before;
    const updated = await this.inputs.updateIncomeItem({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'Income item version is stale');
    await this.record(actor, caseId, 'INCOME_ITEM', itemId, 'UPDATE', before, updated, {
      sourceDocumentId: updated.sourceDocumentId,
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteIncomeItem(actor: ActorContext, caseId: UUID, itemId: UUID, expectedVersion: number) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getIncomeItem(actor, caseId, itemId);
    const deleted = await this.inputs.deleteIncomeItem(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'Income item version is stale');
    await this.record(actor, caseId, 'INCOME_ITEM', itemId, 'DELETE', before, null);
  }

  async listDeductionClaims(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.listDeductionClaims(actor.firmId, caseId);
  }

  async getDeductionClaim(actor: ActorContext, caseId: UUID, itemId: UUID) {
    const item = await this.inputs.findDeductionClaim(actor.firmId, caseId, itemId);
    if (!item) throw new ServiceError('NOT_FOUND', 'Deduction claim not found in this case');
    return item;
  }

  /**
   * Read-only history of one income item, deduction claim or tax credit. The rows
   * are append-only and firm-scoped; nothing here can change or delete them.
   */
  async listRevisions(
    actor: ActorContext,
    caseId: UUID,
    filter: { entityType: string; entityId: UUID; limit?: number },
  ): Promise<InputRevisionView[]> {
    await this.requireCase(actor, caseId, { editable: false });
    if (!(REVISION_ENTITY_TYPES as readonly string[]).includes(filter.entityType)) {
      badField('/entityType', `entityType must be one of ${REVISION_ENTITY_TYPES.join(', ')}`);
    }
    const entityId = optionalUuid(filter.entityId, 'entityId');
    if (!entityId) badField('/entityId', 'entityId is required');
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const rows = await this.workflow.listInputRevisions(actor.firmId, caseId, {
      entityType: filter.entityType,
      entityId,
      limit,
    });
    return rows.map(describeRevision);
  }

  async createDeductionClaim(actor: ActorContext, caseId: UUID, input: DeductionClaimInput) {
    await this.requireCase(actor, caseId, { editable: true });
    const documentId = optionalUuid(input.sourceDocumentId, 'sourceDocumentId');
    await this.requireDocument(actor, caseId, documentId);
    if (!EVIDENCE_STATUSES.includes(input.evidenceStatus)) {
      badField('/evidenceStatus', 'evidenceStatus is not supported');
    }
    const provisionCode = requireCode(input.provisionCode, 'provisionCode');
    if (!isCatalogueDeductionCode(provisionCode)) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'provisionCode is not in the deduction catalogue',
        [
          {
            path: '/provisionCode',
            code: 'UNKNOWN_PROVISION_CODE',
            message: 'Choose a provision from the deduction catalogue, for example SEC_80C.',
          },
        ],
      );
    }
    const record = await this.inputs.insertDeductionClaim({
      firmId: actor.firmId,
      caseId,
      provisionCode,
      claimedAmount: money(input.claimedAmount, 'claimedAmount'),
      eligibleAmount: optionalMoney(input.eligibleAmount, 'eligibleAmount'),
      approvedAmount: optionalMoney(input.approvedAmount, 'approvedAmount'),
      evidenceStatus: input.evidenceStatus,
      sourceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      reviewerNote: optionalText(input.reviewerNote, 'reviewerNote', 2000),
      details: detailsOf(input.details),
      version: 1,
      actorId: actor.userId,
    } as DeductionInsert);
    await this.record(actor, caseId, 'DEDUCTION_CLAIM', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async updateDeductionClaim(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: DeductionClaimPatch,
    expectedVersion: number,
  ) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getDeductionClaim(actor, caseId, itemId);
    const changes: Record<string, unknown> = {};
    if (patch.claimedAmount !== undefined)
      changes.claimedAmount = money(patch.claimedAmount, 'claimedAmount');
    if (patch.eligibleAmount !== undefined)
      changes.eligibleAmount = optionalMoney(patch.eligibleAmount, 'eligibleAmount');
    if (patch.approvedAmount !== undefined)
      changes.approvedAmount = optionalMoney(patch.approvedAmount, 'approvedAmount');
    if (patch.evidenceStatus !== undefined) {
      if (!EVIDENCE_STATUSES.includes(patch.evidenceStatus))
        badField('/evidenceStatus', 'evidenceStatus is not supported');
      changes.evidenceStatus = patch.evidenceStatus;
    }
    if (patch.reviewerNote !== undefined)
      changes.reviewerNote = optionalText(patch.reviewerNote, 'reviewerNote', 2000);
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.details !== undefined) changes.details = detailsOf(patch.details);
    if (patch.sourceDocumentId !== undefined) {
      const documentId = optionalUuid(patch.sourceDocumentId, 'sourceDocumentId');
      await this.requireDocument(actor, caseId, documentId);
      changes.sourceDocumentId = documentId;
    }
    if (Object.keys(changes).length === 0) return before;
    const updated = await this.inputs.updateDeductionClaim({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'Deduction claim version is stale');
    await this.record(actor, caseId, 'DEDUCTION_CLAIM', itemId, 'UPDATE', before, updated, {
      sourceDocumentId: updated.sourceDocumentId,
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteDeductionClaim(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getDeductionClaim(actor, caseId, itemId);
    const deleted = await this.inputs.deleteDeductionClaim(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'Deduction claim version is stale');
    await this.record(actor, caseId, 'DEDUCTION_CLAIM', itemId, 'DELETE', before, null);
  }

  async listTaxCredits(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.listTaxCredits(actor.firmId, caseId);
  }

  async getTaxCredit(actor: ActorContext, caseId: UUID, itemId: UUID) {
    const item = await this.inputs.findTaxCredit(actor.firmId, caseId, itemId);
    if (!item) throw new ServiceError('NOT_FOUND', 'Tax credit not found in this case');
    return item;
  }

  async createTaxCredit(actor: ActorContext, caseId: UUID, input: TaxCreditInput) {
    await this.requireCase(actor, caseId, { editable: true });
    if (!CREDIT_TYPES.includes(input.creditType))
      badField('/creditType', 'creditType is not supported');
    const documentId = optionalUuid(input.sourceDocumentId, 'sourceDocumentId');
    await this.requireDocument(actor, caseId, documentId);
    const record = await this.inputs.insertTaxCredit({
      firmId: actor.firmId,
      caseId,
      creditType: input.creditType,
      deductorOrBank: optionalText(input.deductorOrBank, 'deductorOrBank'),
      identifierFingerprint: optionalText(
        input.identifierFingerprint,
        'identifierFingerprint',
        200,
      ),
      amountClaimed: money(input.amountClaimed, 'amountClaimed'),
      amountMatched: optionalMoney(input.amountMatched, 'amountMatched'),
      challanOrReference: optionalText(input.challanOrReference, 'challanOrReference'),
      paymentDate: optionalText(input.paymentDate, 'paymentDate', 10),
      sourceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      details: detailsOf(input.details),
      version: 1,
      actorId: actor.userId,
    } as TaxCreditInsert);
    await this.record(actor, caseId, 'TAX_CREDIT', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async updateTaxCredit(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: TaxCreditPatch,
    expectedVersion: number,
  ) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getTaxCredit(actor, caseId, itemId);
    const changes: Record<string, unknown> = {};
    if (patch.amountClaimed !== undefined)
      changes.amountClaimed = money(patch.amountClaimed, 'amountClaimed');
    if (patch.amountMatched !== undefined)
      changes.amountMatched = optionalMoney(patch.amountMatched, 'amountMatched');
    if (patch.challanOrReference !== undefined)
      changes.challanOrReference = optionalText(patch.challanOrReference, 'challanOrReference');
    if (patch.paymentDate !== undefined)
      changes.paymentDate = optionalText(patch.paymentDate, 'paymentDate', 10);
    if (patch.deductorOrBank !== undefined)
      changes.deductorOrBank = optionalText(patch.deductorOrBank, 'deductorOrBank');
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.details !== undefined) changes.details = detailsOf(patch.details);
    if (patch.sourceDocumentId !== undefined) {
      const documentId = optionalUuid(patch.sourceDocumentId, 'sourceDocumentId');
      await this.requireDocument(actor, caseId, documentId);
      changes.sourceDocumentId = documentId;
    }
    if (Object.keys(changes).length === 0) return before;
    const updated = await this.inputs.updateTaxCredit({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'Tax credit version is stale');
    await this.record(actor, caseId, 'TAX_CREDIT', itemId, 'UPDATE', before, updated, {
      sourceDocumentId: updated.sourceDocumentId,
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteTaxCredit(actor: ActorContext, caseId: UUID, itemId: UUID, expectedVersion: number) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getTaxCredit(actor, caseId, itemId);
    const deleted = await this.inputs.deleteTaxCredit(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'Tax credit version is stale');
    await this.record(actor, caseId, 'TAX_CREDIT', itemId, 'DELETE', before, null);
  }

  async listTaxElections(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.listTaxElections(actor.firmId, caseId);
  }

  async getTaxElection(actor: ActorContext, caseId: UUID, itemId: UUID) {
    const item = await this.inputs.findTaxElection(actor.firmId, caseId, itemId);
    if (!item) throw new ServiceError('NOT_FOUND', 'Tax election not found in this case');
    return item;
  }

  async createTaxElection(actor: ActorContext, caseId: UUID, input: TaxElectionInput) {
    const taxCase = await this.requireCase(actor, caseId, { editable: true });
    const documentId = optionalUuid(input.evidenceDocumentId, 'evidenceDocumentId');
    await this.requireDocument(actor, caseId, documentId);
    const declaration = await this.validateElection(taxCase, {
      electionCode: requireCode(input.electionCode, 'electionCode'),
      selectedValue: input.selectedValue,
      effectiveFrom: optionalText(input.effectiveFrom, 'effectiveFrom', 10),
      effectiveTo: optionalText(input.effectiveTo, 'effectiveTo', 10),
    });
    const existing = await this.inputs.listTaxElections(actor.firmId, caseId);
    if (existing.some((record) => record.electionCode === declaration.electionCode)) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        `An election for ${declaration.electionCode} already exists in this case; edit the existing record instead`,
        [
          {
            path: '/electionCode',
            code: 'DUPLICATE_ELECTION',
            message: 'Only one active election per election code is allowed for a case',
          },
        ],
      );
    }
    const record = await this.inputs.insertTaxElection({
      firmId: actor.firmId,
      caseId,
      clientId: taxCase.clientId,
      taxPeriodId: taxCase.taxPeriodId,
      electionCode: declaration.electionCode,
      selectedValue: declaration.selectedValue,
      effectiveFrom: declaration.effectiveFrom,
      effectiveTo: declaration.effectiveTo,
      evidenceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      confirmedBy: null,
      confirmedAt: null,
      version: 1,
      actorId: actor.userId,
    } as TaxElectionInsert);
    await this.record(actor, caseId, 'TAX_ELECTION', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.evidenceDocumentId,
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async updateTaxElection(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    patch: TaxElectionPatch,
    expectedVersion: number,
  ) {
    const taxCase = await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getTaxElection(actor, caseId, itemId);
    const changes: Record<string, unknown> = {};
    if (patch.selectedValue !== undefined) changes.selectedValue = patch.selectedValue;
    if (patch.effectiveFrom !== undefined)
      changes.effectiveFrom = optionalText(patch.effectiveFrom, 'effectiveFrom', 10);
    if (patch.effectiveTo !== undefined)
      changes.effectiveTo = optionalText(patch.effectiveTo, 'effectiveTo', 10);
    if (patch.sourceReference !== undefined)
      changes.sourceReference = optionalText(patch.sourceReference, 'sourceReference');
    if (patch.evidenceDocumentId !== undefined) {
      const documentId = optionalUuid(patch.evidenceDocumentId, 'evidenceDocumentId');
      await this.requireDocument(actor, caseId, documentId);
      changes.evidenceDocumentId = documentId;
    }
    if (Object.keys(changes).length === 0) return before;
    if ('selectedValue' in changes || 'effectiveFrom' in changes || 'effectiveTo' in changes) {
      const declaration = await this.validateElection(taxCase, {
        electionCode: before.electionCode,
        selectedValue: 'selectedValue' in changes ? changes.selectedValue : before.selectedValue,
        effectiveFrom:
          'effectiveFrom' in changes
            ? (changes.effectiveFrom as string | null)
            : before.effectiveFrom,
        effectiveTo:
          'effectiveTo' in changes ? (changes.effectiveTo as string | null) : before.effectiveTo,
      });
      changes.selectedValue = declaration.selectedValue;
      changes.effectiveFrom = declaration.effectiveFrom;
      changes.effectiveTo = declaration.effectiveTo;
    }
    const updated = await this.inputs.updateTaxElection({
      firmId: actor.firmId,
      caseId,
      itemId,
      expectedVersion,
      actorId: actor.userId,
      patch: changes,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    if (!updated) throw new ServiceError('PRECONDITION_FAILED', 'Tax election version is stale');
    await this.record(actor, caseId, 'TAX_ELECTION', itemId, 'UPDATE', before, updated, {
      sourceDocumentId: updated.evidenceDocumentId,
      sourceReference: updated.sourceReference,
    });
    return updated;
  }

  async deleteTaxElection(
    actor: ActorContext,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ) {
    await this.requireCase(actor, caseId, { editable: true });
    const before = await this.getTaxElection(actor, caseId, itemId);
    const deleted = await this.inputs.deleteTaxElection(
      actor.firmId,
      caseId,
      itemId,
      expectedVersion,
    );
    if (!deleted) throw new ServiceError('PRECONDITION_FAILED', 'Tax election version is stale');
    await this.record(actor, caseId, 'TAX_ELECTION', itemId, 'DELETE', before, null);
  }

  async listTaxFacts(actor: ActorContext, caseId: UUID, filter: TaxFactFilter) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.workflow.listTaxFacts(actor.firmId, caseId, filter);
  }

  /**
   * Creates a proposal, never a confirmed fact. Confirmation is a separate
   * operation so an entry made here can still be reviewed against evidence.
   */
  async createTaxFact(
    actor: ActorContext,
    caseId: UUID,
    input: TaxFactInput,
  ): Promise<TaxFactRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    const documentId = optionalUuid(input.sourceDocumentId, 'sourceDocumentId');
    await this.requireDocument(actor, caseId, documentId);
    if (input.value === undefined) badField('/value', 'value is required');
    const record = await this.workflow.createTaxFact({
      firmId: actor.firmId,
      caseId,
      factCode: requireCode(input.factCode, 'factCode'),
      value: input.value,
      valueType: requireText(input.valueType, 'valueType', 40),
      status: 'PROPOSED',
      sourceDocumentId: documentId,
      sourceReference: optionalText(input.sourceReference, 'sourceReference'),
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.record(actor, caseId, 'TAX_FACT', record.id, 'CREATE', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    return record;
  }

  async confirmTaxFact(actor: ActorContext, caseId: UUID, factId: UUID): Promise<TaxFactRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    const record = await this.workflow.confirmTaxFact({
      firmId: actor.firmId,
      caseId,
      factId,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.record(actor, caseId, 'TAX_FACT', record.id, 'CONFIRM', null, record, {
      sourceDocumentId: record.sourceDocumentId,
      sourceReference: record.sourceReference,
    });
    await this.onCaseChanged?.(actor.firmId, caseId, actor.userId, 'TAX_FACT_CONFIRMED');
    return record;
  }

  /**
   * Freezes every confirmed input into an immutable, hashed snapshot. It reads
   * only confirmed facts plus structured inputs; extraction proposals are not
   * included, because a snapshot must never contain unconfirmed data.
   *
   * A snapshot is refused while mandatory requirements are unmet. A reviewer
   * may override a blocker only with a reason and the token that matches the
   * current blocker set, so a stale approval cannot be replayed after inputs
   * change.
   */
  async createSnapshot(
    actor: ActorContext,
    caseId: UUID,
    options: SnapshotCreateOptions = {},
  ): Promise<InputSnapshotRecord> {
    const taxCase = await this.requireCase(actor, caseId, { editable: false });
    const [
      income,
      deductions,
      credits,
      elections,
      facts,
      losses,
      capitalTransactions,
      bookSources,
    ] = await Promise.all([
      this.inputs.listIncomeItems(actor.firmId, caseId),
      this.inputs.listDeductionClaims(actor.firmId, caseId),
      this.inputs.listTaxCredits(actor.firmId, caseId),
      this.inputs.listTaxElections(actor.firmId, caseId),
      this.workflow.listTaxFacts(actor.firmId, caseId, { status: 'CONFIRMED' }),
      this.inputs.listLossBalances(actor.firmId, caseId),
      this.inputs.listCapitalTransactionsForSnapshot(actor.firmId, caseId),
      this.inputs.listBookStatementsForSnapshot(actor.firmId, caseId),
    ]);

    const assessment = assessCompleteness({
      income,
      deductions,
      credits,
      elections,
      facts,
      losses,
      capitalTransactions,
    });
    const token = blockerToken(assessment.blockers);

    if (assessment.blockers.length > 0 && !options.override) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'Confirmed inputs are incomplete; resolve the blockers or override with a reason',
        [
          ...assessment.blockers.map((blocker) => ({
            path: '/completeness',
            code: blocker.code,
            message: blocker.message,
          })),
          {
            path: '/override',
            code: 'REQUIRED',
            message: `Resolve the blockers, or resend with {"override":{"reason":"…","token":"${token}"}}`,
          },
        ],
      );
    }

    let overrideUsed = false;
    if (options.override) {
      const reason = requireText(options.override.reason, 'override.reason', 1000);
      if (options.override.token !== token) {
        throw new ServiceError(
          'VALIDATION_FAILED',
          'The override token no longer matches the current blockers; review them again',
          [
            {
              path: '/override/token',
              code: 'STALE_TOKEN',
              message: `Current blocker token is ${token}`,
            },
          ],
        );
      }
      overrideUsed = assessment.blockers.length > 0;
      if (overrideUsed) {
        assessment.status = 'INCOMPLETE';
      }
      options = { override: { reason, token } };
    }

    const payload = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      caseId,
      periodCode: taxCase.periodCode,
      framework: taxCase.framework,
      completeness: {
        status: assessment.status,
        blockers: assessment.blockers,
        warnings: assessment.warnings,
        override: {
          used: overrideUsed,
          reason: overrideUsed ? (options.override?.reason ?? null) : null,
          token: overrideUsed ? token : null,
        },
      },
      ...buildInputState({
        facts,
        income,
        deductions,
        credits,
        elections,
        losses,
        capitalTransactions,
        bookStatements: resolveBookStatements(bookSources),
      }),
    };
    const { sha256 } = stablePayload(payload);
    const snapshot = await this.inputs.createSnapshot({
      firmId: actor.firmId,
      caseId,
      payload,
      sha256,
      actorId: actor.userId,
    });
    await this.record(actor, caseId, 'INPUT_SNAPSHOT', snapshot.id, 'SNAPSHOT', null, {
      snapshotVersion: snapshot.snapshotVersion,
      sha256,
      completeness: assessment.status,
      overridden: overrideUsed,
      ...(overrideUsed ? { overrideReason: options.override?.reason } : {}),
    });
    return snapshot;
  }

  /** Reports the mandatory inputs without creating a snapshot. */
  async checkCompleteness(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    const [income, deductions, credits, elections, facts, losses, capitalTransactions] =
      await Promise.all([
        this.inputs.listIncomeItems(actor.firmId, caseId),
        this.inputs.listDeductionClaims(actor.firmId, caseId),
        this.inputs.listTaxCredits(actor.firmId, caseId),
        this.inputs.listTaxElections(actor.firmId, caseId),
        this.workflow.listTaxFacts(actor.firmId, caseId, { status: 'CONFIRMED' }),
        this.inputs.listLossBalances(actor.firmId, caseId),
        this.inputs.listCapitalTransactionsForSnapshot(actor.firmId, caseId),
      ]);
    const assessment = assessCompleteness({
      income,
      deductions,
      credits,
      elections,
      facts,
      losses,
      capitalTransactions,
    });
    return { ...assessment, overrideToken: blockerToken(assessment.blockers) };
  }

  async resolveReconciliationItem(
    actor: ActorContext,
    caseId: UUID,
    runId: UUID,
    itemId: UUID,
    input: { expectedVersion: number; resolutionCode: ResolutionCode; note: string },
  ): Promise<ReconciliationItemRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    if (!RESOLUTION_CODES.includes(input.resolutionCode)) {
      badField('/resolutionCode', `resolutionCode must be one of ${RESOLUTION_CODES.join(', ')}`);
    }
    const note = requireText(input.note, 'note', 2000);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      badField('/version', 'version must be a positive integer');
    }
    const before = await this.inputs.findReconciliation(actor.firmId, caseId, runId);
    const previous = before?.items.find((item) => item.id === itemId);
    if (!previous) {
      throw new ServiceError('NOT_FOUND', 'Reconciliation item not found in this run');
    }
    const record = await this.inputs.resolveReconciliationItem({
      firmId: actor.firmId,
      caseId,
      runId,
      itemId,
      expectedVersion: input.expectedVersion,
      resolutionCode: input.resolutionCode,
      note,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.record(actor, caseId, 'RECONCILIATION_ITEM', record.id, 'UPDATE', previous, record);
    return record;
  }

  /**
   * Whether the latest snapshot still describes the case's current confirmed
   * inputs. It compares the canonical input state (see buildInputState), not
   * timestamps, so additions, edits, deletions and any change to confirmed facts
   * (including reconciliation decisions that confirm or supersede a fact) all
   * make the snapshot stale. Nothing is written; earlier snapshots are untouched.
   */
  async snapshotCurrency(actor: ActorContext, caseId: UUID): Promise<SnapshotCurrency> {
    await this.requireCase(actor, caseId, { editable: false });
    const collections = await this.readInputCollections(actor, caseId);
    return this.currencyFor(actor, caseId, collections);
  }

  /**
   * Completeness and snapshot currency from one read of the case inputs, for callers (case
   * readiness) that need both and would otherwise read the same seven collections twice.
   */
  async assessInputState(
    actor: ActorContext,
    caseId: UUID,
  ): Promise<{
    completeness: Awaited<ReturnType<TaxInputService['checkCompleteness']>>;
    currency: SnapshotCurrency;
  }> {
    await this.requireCase(actor, caseId, { editable: false });
    const collections = await this.readInputCollections(actor, caseId);
    const assessment = assessCompleteness({
      income: collections.income,
      deductions: collections.deductions,
      credits: collections.credits,
      elections: collections.elections,
      facts: collections.facts,
      losses: collections.losses,
      capitalTransactions: collections.capitalTransactions,
    });
    return {
      completeness: { ...assessment, overrideToken: blockerToken(assessment.blockers) },
      currency: await this.currencyFor(actor, caseId, collections),
    };
  }

  /** One read of every input collection that completeness and snapshot currency depend on. */
  async readInputCollections(actor: ActorContext, caseId: UUID) {
    const [
      list,
      income,
      deductions,
      credits,
      elections,
      facts,
      losses,
      capitalTransactions,
      bookSources,
    ] = await Promise.all([
      this.inputs.listSnapshots(actor.firmId, caseId),
      this.inputs.listIncomeItems(actor.firmId, caseId),
      this.inputs.listDeductionClaims(actor.firmId, caseId),
      this.inputs.listTaxCredits(actor.firmId, caseId),
      this.inputs.listTaxElections(actor.firmId, caseId),
      this.workflow.listTaxFacts(actor.firmId, caseId, { status: 'CONFIRMED' }),
      this.inputs.listLossBalances(actor.firmId, caseId),
      this.inputs.listCapitalTransactionsForSnapshot(actor.firmId, caseId),
      this.inputs.listBookStatementsForSnapshot(actor.firmId, caseId),
    ]);
    return {
      list,
      income,
      deductions,
      credits,
      elections,
      facts,
      losses,
      capitalTransactions,
      bookSources,
    };
  }

  private async currencyFor(
    actor: ActorContext,
    caseId: UUID,
    collections: Awaited<ReturnType<TaxInputService['readInputCollections']>>,
  ): Promise<SnapshotCurrency> {
    const { list, bookSources, ...inputs } = collections;
    const currentStateSha256 = inputStateSha256(
      buildInputState({ ...inputs, bookStatements: resolveBookStatements(bookSources) }),
    );
    const latest = [...list].sort((a, b) => b.snapshotVersion - a.snapshotVersion)[0] ?? null;
    if (!latest) {
      return {
        latestSnapshot: null,
        current: null,
        currentStateSha256,
        snapshotStateSha256: null,
      };
    }
    const record = await this.inputs.findSnapshot(actor.firmId, caseId, latest.id);
    const snapshotStateSha256 = record
      ? inputStateSha256(record.payload as Record<string, unknown>)
      : null;
    return {
      latestSnapshot: {
        id: latest.id,
        snapshotVersion: latest.snapshotVersion,
        sha256: latest.sha256,
        createdAt: latest.createdAt,
      },
      current: snapshotStateSha256 !== null && snapshotStateSha256 === currentStateSha256,
      currentStateSha256,
      snapshotStateSha256,
    };
  }

  async listSnapshots(actor: ActorContext, caseId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.listSnapshots(actor.firmId, caseId);
  }

  async getReconciliation(actor: ActorContext, caseId: UUID, runId: UUID) {
    await this.requireCase(actor, caseId, { editable: false });
    return this.inputs.findReconciliation(actor.firmId, caseId, runId);
  }

  async listReconciliations(
    actor: ActorContext,
    caseId: UUID,
    limit: number,
  ): Promise<{ items: ReconciliationSummaryRecord[] }> {
    await this.requireCase(actor, caseId, { editable: false });
    const clamped = Math.min(Math.max(limit, 1), 100);
    return { items: await this.inputs.listReconciliations(actor.firmId, caseId, clamped) };
  }

  async getSnapshot(actor: ActorContext, caseId: UUID, snapshotId: UUID) {
    const snapshot = await this.inputs.findSnapshot(actor.firmId, caseId, snapshotId);
    if (!snapshot) throw new ServiceError('NOT_FOUND', 'Input snapshot not found in this case');
    return snapshot;
  }

  /**
   * Deterministic comparison of two already-recorded source sets. It performs
   * no tax-law computation; it flags whether Form 16 TDS agrees with claimed
   * TDS credits (and salary income with the Form 16 taxable salary).
   */
  async reconcile(
    actor: ActorContext,
    caseId: UUID,
    request: ReconciliationRequest,
  ): Promise<ReconciliationRecord> {
    await this.requireCase(actor, caseId, { editable: true });
    const facts = await this.workflow.listTaxFacts(actor.firmId, caseId, { status: 'CONFIRMED' });
    const factOf = (code: string): { value: unknown } | undefined =>
      facts.find((fact) => fact.factCode === code);

    const items: Array<Omit<ReconciliationItemRecord, 'id'>> = [];
    if (request.reconciliationType === 'FORM16_TDS_VS_TAX_CREDITS') {
      const credits = await this.inputs.listTaxCredits(actor.firmId, caseId);
      const tdsTotal = credits
        .filter((credit) => credit.creditType === 'TDS')
        .reduce((total, credit) => total + paise(credit.amountClaimed), 0n);
      const declared = factOf('TDS_DEDUCTED')?.value;
      const declaredPaise =
        typeof declared === 'string' && MONEY.test(declared) ? paise(declared) : 0n;
      items.push(
        compareAmounts('FORM_16.TDS_DEDUCTED', declaredPaise, 'TAX_CREDITS.TDS', tdsTotal),
      );
    } else if (request.reconciliationType === 'FORM16_SALARY_VS_INCOME_ITEMS') {
      const income = await this.inputs.listIncomeItems(actor.firmId, caseId);
      const salaryTaxable = income
        .filter((item) => item.headCode === 'SALARY')
        .reduce((total, item) => {
          const taxable =
            item.taxableAmount !== null
              ? paise(item.taxableAmount)
              : paise(item.grossAmount) - paise(item.exemptAmount);
          return total + taxable;
        }, 0n);
      const declared = factOf('SALARY_TAXABLE')?.value;
      const declaredPaise =
        typeof declared === 'string' && MONEY.test(declared) ? paise(declared) : 0n;
      items.push(
        compareAmounts(
          'FORM_16.SALARY_TAXABLE',
          declaredPaise,
          'INCOME_ITEMS.SALARY_TAXABLE',
          salaryTaxable,
        ),
      );
    } else {
      badField(
        '/reconciliationType',
        'Supported reconciliation types are FORM16_TDS_VS_TAX_CREDITS and FORM16_SALARY_VS_INCOME_ITEMS',
      );
    }

    const mismatches = items.filter((item) => item.matchStatus !== 'MATCHED').length;
    const record = await this.inputs.insertReconciliation({
      firmId: actor.firmId,
      caseId,
      reconciliationType: request.reconciliationType,
      sourceA: request.sourceA,
      sourceB: request.sourceB,
      summary: {
        itemCount: items.length,
        matched: items.length - mismatches,
        mismatches,
        performedBy: actor.userId,
      },
      items,
      actorId: actor.userId,
    });
    await this.record(
      actor,
      caseId,
      'RECONCILIATION_RUN',
      record.id,
      'CREATE',
      null,
      record.summary,
    );
    return record;
  }
}

function compareAmounts(
  sourceA: string,
  amountA: bigint,
  sourceB: string,
  amountB: bigint,
): Omit<ReconciliationItemRecord, 'id'> {
  const difference = amountA - amountB;
  return {
    matchStatus: difference === 0n ? 'MATCHED' : 'MISMATCHED',
    sourceAReference: sourceA,
    sourceBReference: sourceB,
    amountA: formatPaise(amountA),
    amountB: formatPaise(amountB),
    differenceAmount: formatPaise(difference),
    explanation:
      difference === 0n
        ? 'The confirmed Form 16 value agrees with the recorded structured inputs'
        : 'The confirmed Form 16 value differs from the recorded structured inputs',
    resolutionCode: null,
    resolutionNote: null,
    reviewedBy: null,
    reviewedAt: null,
    version: 1,
    itemData: {},
  };
}

/** Exact paise conversion; reconciliation never uses floating point for money. */
export function paise(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function formatPaise(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${fraction}`;
}

function stripIncomeItem(item: IncomeItemRecord) {
  return {
    id: item.id,
    headCode: item.headCode,
    subheadCode: item.subheadCode,
    sourceName: item.sourceName,
    grossAmount: item.grossAmount,
    exemptAmount: item.exemptAmount,
    taxableAmount: item.taxableAmount,
    sourceDocumentId: item.sourceDocumentId,
    sourceReference: item.sourceReference,
    details: item.details,
    version: item.version,
  };
}

function stripDeduction(item: DeductionClaimRecord) {
  return {
    id: item.id,
    provisionCode: item.provisionCode,
    claimedAmount: item.claimedAmount,
    eligibleAmount: item.eligibleAmount,
    approvedAmount: item.approvedAmount,
    evidenceStatus: item.evidenceStatus,
    sourceDocumentId: item.sourceDocumentId,
    sourceReference: item.sourceReference,
    reviewerNote: item.reviewerNote,
    // The engine's 80D split, 80G category and 80CCD(2) Basic+DA limits are read from here.
    details: item.details,
    version: item.version,
  };
}

function stripCredit(item: TaxCreditRecord) {
  return {
    id: item.id,
    creditType: item.creditType,
    deductorOrBank: item.deductorOrBank,
    identifierFingerprint: item.identifierFingerprint,
    amountClaimed: item.amountClaimed,
    amountMatched: item.amountMatched,
    challanOrReference: item.challanOrReference,
    paymentDate: item.paymentDate,
    sourceDocumentId: item.sourceDocumentId,
    sourceReference: item.sourceReference,
    version: item.version,
  };
}

function stripElection(item: TaxElectionRecord) {
  return {
    id: item.id,
    electionCode: item.electionCode,
    selectedValue: item.selectedValue,
    effectiveFrom: item.effectiveFrom,
    effectiveTo: item.effectiveTo,
    evidenceDocumentId: item.evidenceDocumentId,
    sourceReference: item.sourceReference,
    confirmedBy: item.confirmedBy,
    confirmedAt: item.confirmedAt,
    version: item.version,
  };
}

export interface SnapshotCurrency {
  latestSnapshot: { id: UUID; snapshotVersion: number; sha256: string; createdAt: string } | null;
  /** Null when no snapshot exists; false when it is stale or its currency cannot be proven. */
  current: boolean | null;
  currentStateSha256: string | null;
  snapshotStateSha256: string | null;
}

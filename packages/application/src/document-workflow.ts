import type {
  CaseStatus,
  DecimalString,
  LawFramework,
  TaxCreditType,
  UUID,
} from '@taxsuite/domain';

export interface WorkflowCase {
  id: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  periodCode: string;
  framework: LawFramework;
  status: CaseStatus;
  selectedRegimeCode: string | null;
}

export type ScanStatus = 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED' | 'SKIPPED';

export interface ScanRecord {
  status: ScanStatus;
  engine: string | null;
  engineVersion: string | null;
  completedAt: string | null;
  details: Record<string, unknown>;
}

export interface SourceDocumentRecord {
  id: UUID;
  firmId: UUID;
  caseId: UUID;
  documentType: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  objectStorageKey: string;
  sha256: string | null;
  status: string;
  uploadTokenHash: string | null;
  uploadIntentExpiresAt: string | null;
  uploadedBy: UUID | null;
  uploadedAt: string;
  pageCount: number | null;
  metadata: Record<string, unknown>;
  scan: ScanRecord;
}

export interface SourceDocumentView {
  id: UUID;
  caseId: UUID;
  documentType: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string | null;
  status: string;
  uploadedAt: string;
  pageCount: number | null;
  scanStatus: ScanStatus;
  scanEngine: string | null;
  scanCompletedAt: string | null;
}

export interface WorkflowJobRecord {
  id: UUID;
  firmId: UUID;
  caseId: UUID | null;
  documentId: UUID | null;
  jobType: string;
  queueName: string;
  idempotencyKey: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'DEAD_LETTER';
  progressPercent: number;
  attemptsMade: number;
  maxAttempts: number;
  correlationId: UUID;
  queuedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  result: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  heartbeatAt: string | null;
  leaseExpiresAt: string | null;
  timeoutMs: number;
  replayCount: number;
  parentJobId: UUID | null;
  contentSha256: string | null;
}

export interface WorkflowJobView {
  id: UUID;
  jobType: string;
  status: WorkflowJobRecord['status'];
  progressPercent: number;
  attemptsMade: number;
  maxAttempts: number;
  correlationId: UUID;
  queuedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  result: unknown;
  heartbeatAt: string | null;
  leaseExpiresAt: string | null;
  timeoutMs: number;
  replayCount: number;
  parentJobId: UUID | null;
}

export interface ExtractionRunRecord {
  id: UUID;
  documentId: UUID;
  caseId: UUID;
  firmId: UUID;
  jobId: UUID | null;
  extractorName: string;
  extractorVersion: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL';
  startedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface ExtractedFactRecord {
  id: UUID;
  runId: UUID;
  factCode: string;
  extractedValue: unknown;
  confidence: number | null;
  sourcePage: number | null;
  sourceLocator: Record<string, unknown>;
  reviewState: 'PENDING' | 'ACCEPTED' | 'CORRECTED' | 'REJECTED';
  reviewedValue: unknown;
  reviewedBy: UUID | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface ExtractedFactHistoryRecord {
  id: UUID;
  factId: UUID;
  actionCode: 'REVIEWED' | 'ACCEPTED' | 'CORRECTED' | 'REJECTED';
  previousReviewState: string | null;
  newReviewState: string;
  previousValue: unknown;
  newValue: unknown;
  note: string | null;
  actorUserId: UUID | null;
  occurredAt: string;
}

export interface TaxFactRecord {
  id: UUID;
  caseId: UUID;
  factCode: string;
  value: unknown;
  valueType: string;
  status: 'PROPOSED' | 'CONFIRMED' | 'DISPUTED' | 'SUPERSEDED';
  sourceDocumentId: UUID | null;
  extractedFactId: UUID | null;
  sourceReference: string | null;
  confirmedBy: UUID | null;
  confirmedAt: string | null;
  version: number;
}

export interface TaxFactView {
  id: UUID;
  caseId: UUID;
  factCode: string;
  value: unknown;
  valueType: string;
  status: TaxFactRecord['status'];
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  confirmedBy: UUID | null;
  confirmedAt: string | null;
  version: number;
}

export interface ExtractionBundle {
  document: SourceDocumentView;
  runs: Array<{
    id: UUID;
    extractorName: string;
    extractorVersion: string;
    status: ExtractionRunRecord['status'];
    startedAt: string | null;
    completedAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    facts: ExtractedFactView[];
  }>;
}

export interface ExtractedFactView {
  id: UUID;
  runId: UUID;
  factCode: string;
  extractedValue: unknown;
  confidence: number | null;
  sourcePage: number | null;
  sourceLocator: Record<string, unknown>;
  reviewState: ExtractedFactRecord['reviewState'];
  reviewedValue: unknown;
  reviewedBy: UUID | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  sourceDocumentId: UUID;
}

export interface IncomeItemRecord {
  id: UUID;
  caseId: UUID;
  headCode: string;
  subheadCode: string | null;
  sourceName: string | null;
  grossAmount: DecimalString;
  exemptAmount: DecimalString;
  taxableAmount: DecimalString | null;
  currencyCode: 'INR';
  foreignCurrency: Record<string, string> | null;
  description: string | null;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DeductionClaimRecord {
  id: UUID;
  caseId: UUID;
  provisionCode: string;
  claimedAmount: DecimalString;
  eligibleAmount: DecimalString | null;
  approvedAmount: DecimalString | null;
  evidenceStatus: string;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  reviewerNote: string | null;
  details: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaxCreditRecord {
  id: UUID;
  caseId: UUID;
  creditType: TaxCreditType;
  deductorOrBank: string | null;
  identifierFingerprint: string | null;
  amountClaimed: DecimalString;
  amountMatched: DecimalString | null;
  challanOrReference: string | null;
  paymentDate: string | null;
  sourceDocumentId: UUID | null;
  sourceReference: string | null;
  details: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaxElectionRecord {
  id: UUID;
  caseId: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  electionCode: string;
  selectedValue: unknown;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  evidenceDocumentId: UUID | null;
  sourceReference: string | null;
  confirmedBy: UUID | null;
  confirmedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProvenanceRevision {
  entityType: string;
  entityId: UUID;
  actionCode: string;
  before: unknown;
  after: unknown;
  sourceDocumentId?: UUID | null;
  sourceReference?: string | null;
}

/** One append-only revision row, read back for the history view. */
export interface InputRevisionRecord {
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
}

export interface WorkflowRepository {
  findCase(firmId: UUID, caseId: UUID): Promise<WorkflowCase | null>;
  createUploadIntent(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    documentType: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    objectKey: string;
    tokenHash: string;
    expiresAt: string;
    createdBy: UUID;
    intent: Record<string, unknown>;
  }): Promise<SourceDocumentRecord>;
  findByUploadTokenHash(firmId: UUID, tokenHash: string): Promise<SourceDocumentRecord | null>;
  findDocument(firmId: UUID, documentId: UUID): Promise<SourceDocumentRecord | null>;
  listDocuments(firmId: UUID, caseId: UUID): Promise<SourceDocumentRecord[]>;
  markContentStored(input: {
    firmId: UUID;
    documentId: UUID;
    sha256: string;
    metadata: Record<string, unknown>;
    scan: {
      status: ScanStatus;
      engine: string;
      engineVersion: string;
      findings: unknown[];
      scannedAt: string;
      documentStatus: 'UPLOADED' | 'QUARANTINED' | 'SCAN_FAILED';
    };
  }): Promise<void>;
  recordScanResult(input: {
    firmId: UUID;
    documentId: UUID;
    scanStatus: ScanStatus;
    documentStatus: 'UPLOADED' | 'QUARANTINED' | 'SCAN_FAILED';
    engine: string;
    engineVersion: string;
    findings: unknown[];
    scannedAt: string;
  }): Promise<void>;
  findActiveDocumentBySha(
    firmId: UUID,
    caseId: UUID,
    sha256: string,
  ): Promise<SourceDocumentRecord | null>;
  registerDocument(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    sha256: string;
    idempotencyKey: string;
    actorId: UUID;
    correlationId?: string;
    jobType: string;
    queueName: string;
  }): Promise<{ document: SourceDocumentRecord; job: WorkflowJobRecord; runId: UUID }>;
  createProcessingJob(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    idempotencyKey: string;
    actorId: UUID;
  }): Promise<{ document: SourceDocumentRecord; job: WorkflowJobRecord; runId: UUID }>;
  findJob(firmId: UUID, jobId: UUID): Promise<WorkflowJobRecord | null>;
  heartbeatJob(firmId: UUID, jobId: UUID): Promise<void>;
  replayJob(input: {
    firmId: UUID;
    jobId: UUID;
    idempotencyKey: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<{ job: WorkflowJobRecord; runId: UUID }>;
  loadExtractionContext(
    firmId: UUID,
    jobId: UUID,
  ): Promise<{
    job: WorkflowJobRecord;
    document: SourceDocumentRecord;
    run: ExtractionRunRecord;
  } | null>;
  startExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
  }): Promise<void>;
  completeExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
    extractorName: string;
    extractorVersion: string;
    runStatus: 'SUCCEEDED' | 'PARTIAL';
    candidates: Array<{
      factCode: string;
      value: unknown;
      confidence: number;
      page?: number;
      locator?: Record<string, unknown>;
    }>;
    result: Record<string, unknown>;
  }): Promise<void>;
  failExtraction(input: {
    firmId: UUID;
    jobId: UUID;
    runId: UUID;
    documentId: UUID;
    code: string;
    message: string;
    retryable: boolean;
  }): Promise<WorkflowJobRecord | null>;
  listExtraction(documentId: UUID, firmId: UUID): Promise<ExtractionBundle | null>;
  listExtractedFactHistory(input: {
    firmId: UUID;
    documentId: UUID;
    factId: UUID;
  }): Promise<ExtractedFactHistoryRecord[]>;
  reviewExtractedFact(input: {
    firmId: UUID;
    caseId: UUID;
    documentId: UUID;
    runId: UUID;
    factId: UUID;
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT';
    correctedValue?: unknown;
    note?: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<{ fact: TaxFactRecord | null; extracted: ExtractedFactRecord }>;
  listTaxFacts(
    firmId: UUID,
    caseId: UUID,
    filter: { factCode?: string; status?: string },
  ): Promise<TaxFactView[]>;
  createTaxFact(input: {
    firmId: UUID;
    caseId: UUID;
    factCode: string;
    value: unknown;
    valueType: string;
    status: 'PROPOSED' | 'CONFIRMED';
    sourceDocumentId?: UUID | null;
    sourceReference?: string | null;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TaxFactRecord>;
  confirmTaxFact(input: {
    firmId: UUID;
    caseId: UUID;
    factId: UUID;
    actorId: UUID;
    correlationId?: string;
  }): Promise<TaxFactRecord>;
  listInputRevisions(
    firmId: UUID,
    caseId: UUID,
    filter: { entityType: string; entityId: UUID; limit: number },
  ): Promise<InputRevisionRecord[]>;
  recordRevision(input: {
    firmId: UUID;
    caseId: UUID;
    actorId: UUID;
    correlationId?: string;
    revision: ProvenanceRevision;
  }): Promise<void>;
  appendAudit(input: {
    firmId: UUID;
    actorId: UUID;
    caseId: UUID | null;
    entityType: string;
    entityId: UUID | null;
    actionCode: string;
    before?: unknown;
    after?: unknown;
    correlationId?: string;
  }): Promise<void>;
}

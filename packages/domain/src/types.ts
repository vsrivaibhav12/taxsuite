/* SVMD TaxSuite - shared domain contracts. Amounts are decimal strings in INR. */

export type UUID = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;
export type DecimalString = string; // e.g. "123456.78"; never JS floating point

export type LawFramework = 'ACT_1961' | 'ACT_2025';
export type PeriodKind = 'FINANCIAL_YEAR' | 'TAX_YEAR';
export type TaxpayerKind =
  | 'INDIVIDUAL'
  | 'HUF'
  | 'FIRM'
  | 'LLP'
  | 'COMPANY'
  | 'AOP_BOI'
  | 'TRUST'
  | 'LOCAL_AUTHORITY'
  | 'OTHER';
export type CaseStatus =
  | 'DRAFT'
  | 'COLLECTING'
  | 'PROCESSING'
  | 'CLARIFICATION'
  | 'READY_FOR_REVIEW'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'RETURN_PREPARED'
  | 'FILED'
  | 'CLOSED'
  | 'ON_HOLD'
  | 'CANCELLED';
export type CasePurpose =
  'ORIGINAL' | 'BELATED' | 'REVISED' | 'UPDATED' | 'RECTIFICATION' | 'REASSESSMENT' | 'OTHER';
export type IncomeHead =
  | 'SALARY'
  | 'HOUSE_PROPERTY'
  | 'BUSINESS_PROFESSION'
  | 'CAPITAL_GAINS'
  | 'OTHER_SOURCES'
  | 'EXEMPT'
  | 'AGRICULTURAL'
  | 'SPECIAL_RATE'
  | 'OTHER';
export type TaxCreditType =
  'TDS' | 'TCS' | 'ADVANCE_TAX' | 'SELF_ASSESSMENT_TAX' | 'FOREIGN_TAX_CREDIT' | 'OTHER';
export type JobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'DEAD_LETTER';

export interface TaxPeriod {
  id: UUID;
  framework: LawFramework;
  periodKind: PeriodKind;
  periodCode: string;
  periodStart: ISODate;
  periodEnd: ISODate;
  assessmentYearLabel?: string;
  taxYearLabel?: string;
}

export interface TaxCaseContext {
  id: UUID;
  firmId: UUID;
  clientId: UUID;
  taxPeriod: TaxPeriod;
  purpose: CasePurpose;
  status: CaseStatus;
  itrFormCode?: string;
  selectedRegimeCode?: string;
  assignedPreparerId?: UUID;
  assignedReviewerId?: UUID;
  version: number;
}

export interface SourceProvenance {
  sourceDocumentId?: UUID;
  extractedFactId?: UUID;
  page?: number;
  locator?: Record<string, string | number | boolean | null>;
  enteredBy?: UUID;
  confirmedBy?: UUID;
  confirmedAt?: ISODateTime;
  note?: string;
}

export interface TaxFact<T = unknown> {
  id: UUID;
  caseId: UUID;
  factCode: string;
  value: T;
  status: 'PROPOSED' | 'CONFIRMED' | 'DISPUTED' | 'SUPERSEDED';
  provenance: SourceProvenance;
  version: number;
}

export interface ForeignCurrencyConversion {
  /** ISO 4217 code of the original amount; INR amounts need no conversion object. */
  originalCurrencyCode: string;
  originalGrossAmount: DecimalString;
  /** Units of INR for one unit of original currency, as evidenced for the applicable date/rule. */
  exchangeRateToInr: DecimalString;
  exchangeRateDate: ISODate;
  exchangeRateSource: string;
  conversionRuleReference: string;
}

export interface IncomeItem {
  id: UUID;
  headCode: IncomeHead;
  subheadCode?: string;
  sourceName?: string;
  /** All monetary fields below are normalized INR amounts. */
  grossAmount: DecimalString;
  exemptAmount: DecimalString;
  taxableAmount?: DecimalString;
  currencyCode: 'INR';
  foreignCurrency?: ForeignCurrencyConversion;
  description?: string;
  details: Record<string, unknown>;
  provenance?: SourceProvenance;
  updatedAt?: ISODateTime;
}

export interface ReconciliationRun {
  id: UUID;
  caseId: UUID;
  reconciliationType: string;
  sourceA: string;
  sourceB: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  summary: Record<string, unknown>;
  createdAt: ISODateTime;
  completedAt?: ISODateTime;
}

export interface ReconciliationItem {
  id: UUID;
  runId: UUID;
  matchStatus:
    'MATCHED' | 'MISMATCHED' | 'MISSING_A' | 'MISSING_B' | 'POSSIBLE_DUPLICATE' | 'NEEDS_REVIEW';
  sourceAReference?: string;
  sourceBReference?: string;
  amountA?: DecimalString;
  amountB?: DecimalString;
  differenceAmount?: DecimalString;
  explanation?: string;
  resolutionCode?: string;
  resolutionNote?: string;
  reviewedBy?: UUID;
  reviewedAt?: ISODateTime;
  version: number;
  updatedAt: ISODateTime;
}

export interface CapitalTransaction {
  id: UUID;
  assetClass: string;
  assetIdentifier?: string;
  transactionType: 'ACQUISITION' | 'TRANSFER' | 'CORPORATE_ACTION' | 'OTHER';
  acquisitionDate?: ISODate;
  transferDate?: ISODate;
  quantity?: DecimalString;
  grossConsideration?: DecimalString;
  transferExpenses: DecimalString;
  acquisitionCost?: DecimalString;
  improvementCost: DecimalString;
  sttAmount: DecimalString;
  details: Record<string, unknown>;
  provenance?: SourceProvenance;
  updatedAt?: ISODateTime;
}

export interface DeductionClaim {
  id: UUID;
  provisionCode: string;
  claimedAmount: DecimalString;
  eligibleAmount?: DecimalString;
  approvedAmount?: DecimalString;
  evidenceStatus: 'NOT_REVIEWED' | 'SUPPORTED' | 'PARTIAL' | 'UNSUPPORTED' | 'NOT_REQUIRED';
  details: Record<string, unknown>;
  provenance?: SourceProvenance;
  updatedAt?: ISODateTime;
}

export interface TaxCredit {
  id: UUID;
  creditType: TaxCreditType;
  amountClaimed: DecimalString;
  amountMatched?: DecimalString;
  paymentDate?: ISODate;
  reference?: string;
  details: Record<string, unknown>;
  provenance?: SourceProvenance;
  updatedAt?: ISODateTime;
}

export interface LossBalance {
  id: UUID;
  lossHeadCode: string;
  lossTypeCode: string;
  originPeriodCode: string;
  openingAmount: DecimalString;
  utilisedAmount: DecimalString;
  closingAmount: DecimalString;
  verified: boolean;
  updatedAt?: ISODateTime;
}

export interface TaxElection {
  id: UUID;
  electionCode: string;
  selectedValue: unknown;
  effectiveFrom?: ISODate;
  effectiveTo?: ISODate;
  confirmedBy?: UUID;
  confirmedAt?: ISODateTime;
  evidenceDocumentId?: UUID;
  updatedAt?: ISODateTime;
}

export interface TaxCaseInput {
  case: TaxCaseContext;
  facts: TaxFact[];
  incomeItems: IncomeItem[];
  capitalTransactions: CapitalTransaction[];
  deductions: DeductionClaim[];
  credits: TaxCredit[];
  losses: LossBalance[];
  elections: TaxElection[];
  accountingSnapshotRefs: UUID[];
}

export interface RuleReleaseRef {
  id: UUID;
  releaseCode: string;
  framework: LawFramework;
  engineCompatibility: string;
  sourceManifestHash: string;
  /** Approval state recorded by the resolver; the engine refuses anything else. */
  status?: 'APPROVED' | 'RELEASED';
}

export interface CalculationTraceLine {
  lineCode: string;
  label: string;
  amount?: DecimalString;
  method?: string;
  legalProvision?: string;
  ruleParameterCode?: string;
  sourceFactIds: UUID[];
  explanation: string;
  sequence: number;
}

/** Interest is never a silent zero: every provision reports how it ended. */
export type InterestStatus = 'COMPUTED' | 'MISSING_RULE' | 'MISSING_FACTS' | 'NOT_COMPUTED';

export type InterestComponentStatus = InterestStatus | 'COMPUTED_ZERO';

export interface InterestComponentResult {
  code: string;
  label: string;
  status: InterestComponentStatus;
  /** Present only for COMPUTED or COMPUTED_ZERO components. */
  amount?: DecimalString;
  baseAmount?: DecimalString;
  months?: number;
  ratePerMonth?: DecimalString;
  legalProvision?: string;
  sourceId?: string;
  explanation: string;
}

export interface InterestSummary {
  /** Overall status; COMPUTED includes successfully computed zero interest. */
  status: InterestStatus;
  /** Present only when the overall status is COMPUTED. */
  total?: DecimalString;
  components: InterestComponentResult[];
}

export interface TaxComputationOutput {
  caseId: UUID;
  ruleRelease: RuleReleaseRef;
  engineVersion: string;
  computationMode: 'FINAL' | 'PREVIEW';
  snapshotId: UUID;
  snapshotSha256: string;
  /** `NOT A TAX RESULT` is present exactly when computationMode is PREVIEW. */
  disclaimer?: 'NOT A TAX RESULT';
  selectedRegimeCode: string;
  incomeByHead: Record<string, DecimalString>;
  grossTotalIncome: DecimalString;
  deductionsAllowed: DecimalString;
  totalIncome: DecimalString;
  normalRateTax: DecimalString;
  specialRateTax: DecimalString;
  rebate: DecimalString;
  surcharge: DecimalString;
  cess: DecimalString;
  interest: InterestSummary;
  /**
   * Liability figures are published only when interest is fully computed.
   * When interest is missing or unverified these are absent, never zero.
   */
  grossTaxLiability?: DecimalString;
  taxCreditsAllowed?: DecimalString;
  netPayableOrRefund?: DecimalString;
  trace: CalculationTraceLine[];
  warnings: Array<{
    code: string;
    message: string;
    severity: 'INFO' | 'WARNING' | 'BLOCKER';
    factCodes?: string[];
  }>;
  computedAt: ISODateTime;
}

export interface ReturnPackageRef {
  id: UUID;
  caseId: UUID;
  formCode: string;
  schemaReleaseId: UUID;
  adapterReleaseId: UUID;
  packageVersion: number;
  payloadSha256: string;
  validationStatus: 'NOT_RUN' | 'PASSED' | 'PASSED_WITH_WARNINGS' | 'FAILED';
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
  isLocked: boolean;
}

export interface BackgroundJobRef {
  id: UUID;
  jobType: string;
  status: JobStatus;
  progressPercent: number;
  correlationId: UUID;
  queuedAt: ISODateTime;
  startedAt?: ISODateTime;
  completedAt?: ISODateTime;
  errorCode?: string;
  errorMessage?: string;
}

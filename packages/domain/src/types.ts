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
  /** Deductor or bank named on the credit, when the preparer recorded one. */
  deductorOrBank?: string;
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
  /** Date the return that reported the loss was filed (Schedule CFL). */
  priorReturnFilingDate?: ISODate;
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
  /**
   * The confirmed books import frozen with the snapshot: ledgers with the statement line each
   * resolved to. Absent when the case has none. The engine reads it only for regular books.
   */
  books?: {
    importId: UUID;
    snapshotSha256: string;
    companyName: string;
    periodStart: ISODate;
    periodEnd: ISODate;
    ledgers: Array<{
      ledgerName: string;
      tallyGroup: string;
      primaryGroup: string;
      closingAmount: DecimalString;
      closingSide: 'DR' | 'CR';
      line: string | null;
    }>;
  };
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

/**
 * One regime as evaluated for comparison. `taxBeforeInterest` is the tax after
 * rebate, surcharge and cess, rounded at the TAX_PAYABLE stage; interest is
 * computed only for the applied regime, so no comparison figure includes it.
 */
export interface RegimeComparisonEntry {
  regimeCode: string;
  /** True for exactly one entry: the regime applied by election or released default. */
  applied: boolean;
  totalIncome: DecimalString;
  taxBeforeInterest: DecimalString;
}

/**
 * Figures of the applied regime that a return serialiser needs and that the
 * trace alone cannot give unambiguously (the trace carries every regime).
 */
export interface SelectedRegimeDetail {
  salaryGross: DecimalString;
  /** Approved section 10 exemptions deducted from gross salary. */
  salaryExemptions?: DecimalString;
  /** Approved section 10 exemptions broken down by exemption type. */
  salaryExemptionsByType?: Record<string, DecimalString>;
  standardDeduction: DecimalString;
  professionalTax: DecimalString;
  /** Chapter VI-A amount allowed per provision code, for the applied regime. */
  deductionsAllowedByCode: Record<string, DecimalString>;
  /** Chapter VI-A amount claimed per provision code, for the applied regime. */
  deductionsClaimedByCode: Record<string, DecimalString>;
  /** Relief under section 89, if any; absent when no relief is recorded. */
  reliefUnderSection89?: DecimalString;
  /** Capital gains of the applied regime; absent when the case has no capital transfers. */
  capitalGains?: {
    /** Net gain per bucket after set-off and the s.112A exemption. */
    buckets: Array<{
      code: 'STCG_111A' | 'LTCG_112A' | 'LTCG_112' | 'LTCG_112_IDX' | 'STCG_SLAB' | 'VDA_115BBH';
      gain: DecimalString;
      /** Special rate as a fraction ("0.20"); absent for slab-rate gains. */
      rate?: DecimalString;
      /** Tax at that rate after unused basic exemption; absent for slab-rate gains. */
      tax?: DecimalString;
    }>;
    /** Net capital loss of the year not absorbed by gains; carried forward under s.74. */
    carryForward: { shortTerm: DecimalString; longTerm: DecimalString };
    /** Brought-forward capital losses and how much of each was set off. */
    broughtForward: Array<{
      lossId: UUID;
      originPeriodCode: string;
      type: 'SHORT_TERM' | 'LONG_TERM';
      opening: DecimalString;
      used: DecimalString;
      remaining: DecimalString;
      lapsed: boolean;
    }>;
    /** Loss set-off per bucket, in the order the engine applied it; absent on older runs. */
    setOff?: {
      grossByBucket: Record<string, DecimalString>;
      cells: Array<{
        source: 'CURRENT_YEAR' | 'BROUGHT_FORWARD';
        lossTerm: 'SHORT_TERM' | 'LONG_TERM';
        bucket:
          'STCG_111A' | 'LTCG_112A' | 'LTCG_112' | 'LTCG_112_IDX' | 'STCG_SLAB' | 'VDA_115BBH';
        amount: DecimalString;
      }>;
      currentYearLoss: { shortTerm: DecimalString; longTerm: DecimalString };
    };
    /** The s.112A annual exemption used. */
    exemption112A: DecimalString;
    /** House-property loss set off against these gains (s.71(3A)); absent when none was. */
    houseLossSetOff?: DecimalString;
    /** The same loss by bucket, and the part taken off the s.112A exemption. */
    houseLossDetail?: { byBucket: Record<string, DecimalString>; exemption: DecimalString };
    /** Gains before set-off, per transaction. */
    lines: Array<{
      transactionId: UUID;
      bucket: 'STCG_111A' | 'LTCG_112A' | 'LTCG_112' | 'LTCG_112_IDX' | 'STCG_SLAB' | 'VDA_115BBH';
      amount: DecimalString;
      longTerm: boolean;
      /** Property bought before the rate change: both options, and which was chosen. */
      indexation?: {
        chosen: boolean;
        indexedCost: DecimalString;
        indexedImprovement: DecimalString;
        indexedGain: DecimalString;
        plainGain: DecimalString;
      };
      /** Reinvestment exemption already deducted from `amount`. */
      exemption?: { section: '54' | '54F' | '54EC' | '54B' | '54D' | '54G'; amount: DecimalString };
    }>;
  };
  presumptive: {
    lines: Array<{
      itemId: UUID;
      scheme: 'S44AD' | 'S44ADA' | 'S44AE';
      natureOfBusiness: string;
      receiptsDigital: DecimalString;
      receiptsOther: DecimalString;
      totalReceipts: DecimalString;
      presumptiveIncome: DecimalString;
      incomeAtDigitalRate: DecimalString;
      incomeAtOtherRate: DecimalString;
      declaredIncome: DecimalString;
      vehicles: Array<{
        kind: 'HEAVY' | 'OTHER';
        grossWeightKg: DecimalString;
        months: number;
        amount: DecimalString;
      }>;
    }>;
    income: DecimalString;
  };
  /** Business income on regular books and the settlement of business losses; absent when neither applies. */
  businessBooks?: {
    lines: Array<{
      itemId: UUID;
      natureOfBusiness: string;
      speculative: boolean;
      netProfitPerBooks: DecimalString;
      additions: Array<{ section: string; amount: DecimalString }>;
      deductions: Array<{ section: string; amount: DecimalString }>;
      bookDepreciation: DecimalString;
      taxDepreciation: DecimalString;
      blocks: Array<{
        code: string;
        rate: DecimalString;
        openingWdv: DecimalString;
        additionsFull: DecimalString;
        additionsHalf: DecimalString;
        saleProceeds: DecimalString;
        depreciation: DecimalString;
        closingWdv: DecimalString;
      }>;
      incomeBeforeDepreciation: DecimalString;
      income: DecimalString;
    }>;
    settlement: {
      businessIncome: DecimalString;
      speculativeIncome: DecimalString;
      currentYearLoss: DecimalString;
      currentYearSpeculativeLoss: DecimalString;
      currentYearUnabsorbedDepreciation: DecimalString;
      lossAgainstOtherHeads: DecimalString;
      depreciationAgainstOtherHeads: DecimalString;
      contribution: DecimalString;
      broughtForward: Array<{
        lossId: UUID;
        kind: 'BUSINESS' | 'SPECULATIVE' | 'DEPRECIATION';
        originPeriodCode: string;
        opening: DecimalString;
        used: DecimalString;
        remaining: DecimalString;
        lapsed: boolean;
      }>;
      carryForward: {
        businessLoss: DecimalString;
        speculativeLoss: DecimalString;
        unabsorbedDepreciation: DecimalString;
      };
    };
  };
  houseProperty: {
    properties: Array<{
      itemId: UUID;
      propertyType: 'SELF_OCCUPIED' | 'LET_OUT' | 'DEEMED_LET_OUT';
      annualLetableValue: DecimalString;
      rentNotRealized: DecimalString;
      localTaxes: DecimalString;
      balanceAlv: DecimalString;
      sharePercent: DecimalString;
      annualValueOfPropertyOwned: DecimalString;
      thirtyPercent: DecimalString;
      interestAllowed: DecimalString;
      arrearsAfterDeduction: DecimalString;
      income: DecimalString;
    }>;
    /** Absent on runs stored before the per-year allocation existed. */
    broughtForward?: Array<{
      lossId: UUID;
      originPeriodCode: string;
      opening: DecimalString;
      setOff: DecimalString;
      closing: DecimalString;
    }>;
    incomeBeforeSetOff: DecimalString;
    broughtForwardSetOff: DecimalString;
    lossSetOffAgainstOtherHeads: DecimalString;
    lossCarriedForward: DecimalString;
    contribution: DecimalString;
  };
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
  /**
   * Every regime the release evaluates, in release order. Absent on runs stored
   * before this field existed; consumers must not infer a regime from its absence.
   * The applied regime never depends on which entry has the lower tax.
   */
  regimeComparison?: RegimeComparisonEntry[];
  /** Absent on runs stored before this field existed. */
  selectedRegimeDetail?: SelectedRegimeDetail;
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

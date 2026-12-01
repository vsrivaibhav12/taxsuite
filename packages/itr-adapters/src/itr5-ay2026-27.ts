import {
  parseMoney,
  type BooksFinancialStatements,
  type FirmComputation,
  type FirmInterestResult,
} from '@taxsuite/tax-engine';
import {
  DraftBuilder,
  ITR1_AY2026_27_ADAPTER_VERSION,
  type ItrDraftResult,
} from './itr1-ay2026-27';
import { ITR5_ZERO_SKELETON } from './itr5-skeleton.generated';
import { mapStatementsItr5 } from './itr5-statements';

/**
 * ITR-5 (AY 2026-27) draft mapper for a resident partnership firm or LLP on regular books whose
 * only income is business income (assumption A-129, owner-unverified).
 *
 * The firm's tax facts come from the engine's firm computation (s.40(b), firm tax); the balance
 * sheet, trading account and profit and loss account from the confirmed trial balance. Nothing here
 * decides law (R5): the adapter writes computed figures under the official property names. What the
 * case cannot source (the audit report details, verification, the questionnaire answers) is a gap,
 * never an invented value. The department's validation-rule document is not implemented beyond the
 * arithmetic stated here; schema validity is tested against the archived V1.1 schema.
 */
export const ITR5_AY2026_27_ADAPTER_VERSION = ITR1_AY2026_27_ADAPTER_VERSION;

export type Itr5DraftResult = Omit<ItrDraftResult, 'formCode'> & { formCode: 'ITR-5' };

export interface Itr5Address {
  residenceNo: string;
  residenceName?: string;
  roadOrStreet?: string;
  localityOrArea: string;
  cityOrTownOrDistrict: string;
  stateCode: string;
  countryCode: string;
  pinCode: string;
}

export interface Itr5FirmIdentity {
  pan: string | null;
  name: string;
  /** FIRM maps to status 1 / sub-status 10, LLP to 1 / 5. */
  entityKind: 'FIRM' | 'LLP';
  /** Date of formation or incorporation, YYYY-MM-DD. */
  dateOfFormation: string;
  address: Itr5Address;
  mobileCountryCode: string;
  mobile: string;
  email: string;
}

export interface Itr5Partner {
  name: string;
  pan: string | null;
  /** The schema's status enumeration, e.g. INDIVIDUAL, IND_WORKING, FIRM. */
  status: string;
  profitSharePercent: string;
  interestRatePercent: string;
  remunerationPaid: string;
  interestPaid: string;
  address: {
    addrDetail: string;
    city: string;
    stateCode: string;
    countryCode: string;
    pinCode?: string;
  };
}

export interface Itr5BankAccount {
  ifsc: string;
  bankName: string;
  accountNumber: string;
  accountType: 'CA' | 'SB' | 'CC' | 'OD' | 'NRO' | 'CGAS' | 'OTH';
  useForRefund: boolean;
}

export interface Itr5Verification {
  name: string;
  fatherName: string;
  /** The signatory's own PAN (an individual's), not the firm's. */
  pan: string;
  capacity: 'MP' | 'DP' | 'PA' | 'PO' | 'ME' | 'LQ' | 'RP' | 'TR' | 'EX' | 'RA' | 'AS' | 'OA';
  place: string;
  /** Date of signing, YYYY-MM-DD. */
  date: string;
}

export interface Itr5AuditInfo {
  auditorName: string;
  auditorPan: string;
  reportFurnishDate?: string;
  /** 15-digit acknowledgement number of the s.44AB report filed on the portal. */
  acknowledgementNumber?: string;
}

export interface Itr5DraftInput {
  firm: Itr5FirmIdentity;
  statements: BooksFinancialStatements;
  /** The engine's firm computation for the same books and partners. */
  firmComputation: FirmComputation;
  partners: Itr5Partner[];
  /** Depreciation allowed under s.32; the depreciation schedules are not built (A-129). */
  taxDepreciation: string;
  /** Confirmed facts by code (Y/N answers, dates). Unconfirmed ones are gaps. */
  facts: Record<string, string | undefined>;
  filingPurpose: 'ORIGINAL' | 'REVISED';
  taxesPaid: { advanceTax: string; tds: string; tcs: string; selfAssessment: string };
  /**
   * Interest under ss.234A, 234B and 234C and the s.234F fee, from `computeFirmInterest`. Without it
   * (or when it could not be computed, for example a payment has no date) the interest fields stay
   * zero and the draft says so as a gap.
   */
  interest?: FirmInterestResult;
  /** The firm's bank accounts; at least one must be marked for refund when a refund is due. */
  refundBanks?: Itr5BankAccount[];
  /** The signatory's declaration. Every field is the signatory's to give; none is defaulted. */
  verification?: Itr5Verification;
  /** The tax auditor's details, when the firm is audited under s.44AB. */
  audit?: Itr5AuditInfo;
  softwareIdentity?: {
    swVersionNo: string;
    swCreatedBy: string;
    jsonCreatedBy: string;
    intermediaryCity: string;
    jsonCreationDate: string;
  };
}

const AUDIT_DUE_DATES = ['2026-07-31', '2026-08-31', '2026-10-31', '2026-11-30'];
const rupees = (value: string): number => parseMoney(value).toDecimalPlaces(0, 4).toNumber();

export function buildItr5Ay2026_27Draft(request: Itr5DraftInput): Itr5DraftResult {
  const b = new DraftBuilder(true);
  const base = '/ITR/ITR5';
  const { firm, firmComputation: fc, facts } = request;

  b.set(`${base}/Form_ITR5/FormName`, 'ITR-5', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR5/Description`, 'FORM ITR-5', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR5/AssessmentYear`, '2026', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR5/SchemaVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');
  b.set(`${base}/Form_ITR5/FormVer`, 'Ver1.0', 'MAPPED_DIRECT', 'schema constant');

  const sw = request.softwareIdentity;
  if (sw) {
    const info = `${base}/CreationInfo`;
    b.set(`${info}/SWVersionNo`, sw.swVersionNo, 'MAPPED_DIRECT', 'firm software identity');
    b.set(`${info}/SWCreatedBy`, sw.swCreatedBy, 'MAPPED_DIRECT', 'firm software identity');
    b.set(`${info}/JSONCreatedBy`, sw.jsonCreatedBy, 'MAPPED_DIRECT', 'firm software identity');
    b.set(`${info}/JSONCreationDate`, sw.jsonCreationDate, 'MAPPED_DIRECT', 'caller-supplied date');
    b.set(
      `${info}/IntermediaryCity`,
      sw.intermediaryCity,
      'MAPPED_DIRECT',
      'firm software identity',
    );
    b.set(`${info}/Digest`, '-', 'MAPPED_DIRECT', 'schema allows "-" when no digest is used');
  } else {
    b.gap(
      `${base}/CreationInfo`,
      'NO_SOURCE',
      'software identity',
      'Set TAXSUITE_SW_CREATED_BY once the firm has a software ID',
    );
  }

  // ---- Part A General 1.
  const org = `${base}/PartA_GEN1/OrgFirmInfo`;
  if (firm.pan)
    b.set(`${org}/PAN`, firm.pan, 'MAPPED_DIRECT', 'client PAN (decrypted on the server)');
  else b.gap(`${org}/PAN`, 'NO_SOURCE', 'client record', 'The firm has no PAN recorded');
  b.set(`${org}/AssesseeName/SurNameOrOrgName`, firm.name, 'MAPPED_DIRECT', 'client record');
  b.set(`${org}/DateOFFormOrIncorp`, firm.dateOfFormation, 'MAPPED_DIRECT', 'client record');
  b.set(`${org}/StatusOrCompanyType`, '1', 'MAPPED_DERIVED', 'schema code 1: Firm');
  b.set(
    `${org}/SubStatus`,
    firm.entityKind === 'LLP' ? '5' : '10',
    'MAPPED_DERIVED',
    'schema codes 5: LLP, 10: Partnership firm',
  );
  const a = firm.address;
  const addr = `${org}/Address`;
  b.set(`${addr}/ResidenceNo`, a.residenceNo, 'MAPPED_DIRECT', 'client record');
  if (a.roadOrStreet)
    b.set(`${addr}/RoadOrStreet`, a.roadOrStreet, 'MAPPED_DIRECT', 'client record');
  b.set(`${addr}/LocalityOrArea`, a.localityOrArea, 'MAPPED_DIRECT', 'client record');
  b.set(`${addr}/CityOrTownOrDistrict`, a.cityOrTownOrDistrict, 'MAPPED_DIRECT', 'client record');
  b.set(`${addr}/StateCode`, a.stateCode, 'MAPPED_DIRECT', 'client record');
  b.set(`${addr}/CountryCode`, a.countryCode, 'MAPPED_DIRECT', 'client record');
  b.set(`${addr}/PinCode`, Number(a.pinCode), 'MAPPED_DIRECT', 'client record');
  b.set(
    `${addr}/CountryCodeMobile`,
    Number(firm.mobileCountryCode),
    'MAPPED_DIRECT',
    'client record',
  );
  b.set(
    `${addr}/MobileNo`,
    Number(firm.mobile.replace(/\D/g, '')),
    'MAPPED_DIRECT',
    'client record',
  );
  b.set(`${addr}/EmailAddress`, firm.email, 'MAPPED_DIRECT', 'client record');
  b.set(
    `${addr}/Phone`,
    { STDcode: 0, PhoneNo: 0 },
    'MAPPED_DERIVED',
    'no landline recorded; schema requires the object',
  );

  const fs = `${base}/PartA_GEN1/FilingStatus`;
  const choice = (path: string, code: string, allowed: string[]): void => {
    const value = facts[code];
    if (value !== undefined && allowed.includes(value)) {
      b.set(path, value, 'MAPPED_DIRECT', `confirmed fact ${code}`);
    } else {
      b.gap(path, 'NO_SOURCE', 'facts', `Confirm the fact ${code} (${allowed.join(' or ')})`);
    }
  };
  b.set(`${fs}/IncFrmBusOrProf`, 'Y', 'MAPPED_DERIVED', 'the firm is on regular books');
  choice(`${fs}/ResidentialStatus`, 'RESIDENTIAL_STATUS', ['RES', 'NRI']);
  choice(`${fs}/BusinessTrustFlag`, 'BUSINESS_TRUST', ['Y', 'N']);
  choice(`${fs}/InvstmntFundRefrdSec115UB`, 'INVESTMENT_FUND_115UB', ['Y', 'N']);
  choice(`${fs}/ForeignExchangeFlag`, 'FOREIGN_EXCHANGE_TRANSACTIONS', ['Y', 'N']);
  choice(`${fs}/StartUpDPIITFlag`, 'STARTUP_DPIIT', ['Y', 'N']);
  choice(`${fs}/InterMinisterialCertFlag`, 'INTER_MINISTERIAL_CERT', ['Y', 'N']);
  choice(`${fs}/ifMSME`, 'MSME', ['Y', 'N']);
  choice(`${fs}/FiiFpiFlag`, 'FII_FPI', ['Y', 'N']);
  choice(`${fs}/AsseseeRepFlg`, 'ASSESSEE_REPRESENTATIVE', ['Y', 'N']);
  choice(`${fs}/PartnerInFirmFlg`, 'PARTNER_IN_FIRM', ['Y', 'N']);
  choice(`${fs}/HeldUnlistedEqShrPrYrFlg`, 'HELD_UNLISTED_EQ_SHARES', ['Y', 'N']);
  const dueDate = facts['ITR_DUE_DATE'];
  const filingDate = facts['ITR_FILING_DATE'];
  if (dueDate !== undefined && AUDIT_DUE_DATES.includes(dueDate)) {
    b.set(`${fs}/ItrFilingDueDate`, dueDate, 'MAPPED_DIRECT', 'confirmed fact ITR_DUE_DATE');
  } else {
    b.gap(
      `${fs}/ItrFilingDueDate`,
      'NO_SOURCE',
      'facts',
      `Confirm ITR_DUE_DATE as one of ${AUDIT_DUE_DATES.join(', ')}`,
    );
  }
  if (request.filingPurpose === 'REVISED') {
    b.set(
      `${fs}/ReturnFileSec/IncomeTaxSec`,
      17,
      'MAPPED_DERIVED',
      'case purpose REVISED (139(5))',
    );
  } else if (dueDate && filingDate) {
    b.set(
      `${fs}/ReturnFileSec/IncomeTaxSec`,
      filingDate <= dueDate ? 11 : 12,
      'MAPPED_DERIVED',
      'ITR_FILING_DATE against ITR_DUE_DATE',
    );
  } else {
    b.gap(
      `${fs}/ReturnFileSec`,
      'NO_SOURCE',
      'case purpose and filing facts',
      'Needs confirmed due and filing dates',
    );
  }

  // ---- Part A General 2: partners, and the audit answers that belong to the Form 3CD work.
  const gen2 = `${base}/PartA_GEN2`;
  choice(`${gen2}/LiableSec44AAflg`, 'AUDIT_LIABLE_44AA', ['Y', 'N']);
  choice(`${gen2}/IncDclrdUs`, 'AUDIT_PRESUMPTIVE_DECLARED', ['Y', 'N']);
  choice(`${gen2}/LiableSec44ABflg`, 'AUDIT_LIABLE_44AB', ['Y', 'N']);
  choice(`${gen2}/LiableSec92Eflg`, 'AUDIT_LIABLE_92E', ['Y', 'N']);
  choice(`${gen2}/PrevYrMemPartChange`, 'PARTNER_CHANGE_DURING_YEAR', ['Y', 'N']);
  if (facts['AUDIT_LIABLE_44AB'] === 'Y') {
    mapAuditInfo(b, `${gen2}/AuditInfo`, request.audit);
  }
  b.set(
    `${gen2}/PartnerOrMemberInfo`,
    request.partners.map((p) => ({
      PartnerOrMemberName: p.name,
      AddressDetailWithZipCode: {
        AddrDetail: p.address.addrDetail,
        CityOrTownOrDistrict: p.address.city,
        StateCode: p.address.stateCode,
        CountryCode: p.address.countryCode,
        ...(p.address.pinCode ? { PinCode: Number(p.address.pinCode) } : {}),
      },
      SharePercentage: Number(parseMoney(p.profitSharePercent).toFixed(2)),
      ...(p.pan ? { PAN: p.pan } : {}),
      Status: p.status,
      RateOfInterest: Number(parseMoney(p.interestRatePercent).toFixed(2)),
      RemunerationPaid: rupees(p.remunerationPaid),
    })),
    'MAPPED_DIRECT',
    'firm partner records',
  );
  for (const p of request.partners) {
    if (!p.pan) {
      b.gap(
        `${gen2}/PartnerOrMemberInfo`,
        'NO_SOURCE',
        'partner record',
        `${p.name} has no PAN recorded`,
      );
    }
  }

  // ---- Statements (A-127), then Part A-OI and Schedule BP.
  const partnerRemuneration = request.partners.reduce(
    (s, p) => s.plus(parseMoney(p.remunerationPaid)),
    parseMoney('0'),
  );
  const partnerInterest = request.partners.reduce(
    (s, p) => s.plus(parseMoney(p.interestPaid)),
    parseMoney('0'),
  );
  const st = mapStatementsItr5(b, base, request.statements, {
    remuneration: partnerRemuneration,
    interest: partnerInterest,
  });
  const taxDep = rupees(request.taxDepreciation);
  const s40b = rupees(fc.s40bDisallowed);

  b.set(
    `${base}/PARTA_OI`,
    structuredClone(ITR5_ZERO_SKELETON['PARTA_OI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  b.set(
    `${base}/PARTA_OI/AmtDisallUs40/IntSalBonPartner`,
    s40b,
    'MAPPED_DERIVED',
    'engine firm computation, s.40(b)',
  );
  b.set(
    `${base}/PARTA_OI/AmtDisallUs40/TotAmtDisallUs40`,
    s40b,
    'MAPPED_DERIVED',
    'engine firm computation, s.40(b)',
  );
  for (const key of ['MethodOfAcct', 'ChangeInAcctMethFlg', 'ScheduleTPSAFlg']) {
    b.gap(
      `${base}/PARTA_OI/${key}`,
      'NO_SOURCE',
      'facts',
      'Part A-OI questionnaire answers are not captured',
    );
  }
  b.gap(
    `${base}/PARTA_OI/MethodOfValClgStk`,
    'NO_SOURCE',
    'facts',
    'Valuation method of closing stock is not captured',
  );

  const bp = `${base}/CorpScheduleBP/BusinessIncOthThanSpec`;
  b.set(
    `${base}/CorpScheduleBP`,
    structuredClone(ITR5_ZERO_SKELETON['CorpScheduleBP']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  const adjusted = st.profitBeforeTax;
  const afterDep = adjusted + st.depreciation - taxDep;
  const incomeChargeable = afterDep + s40b;
  const set = (rel: string, value: number, note: string): void => {
    b.set(
      `${bp}/${rel}`,
      value,
      'MAPPED_DERIVED',
      'engine firm computation and the statements',
      note,
    );
  };
  set('ProfBfrTaxPL', adjusted, 'profit before tax per the profit and loss account');
  set('BalancePLOthThanSpecBus', adjusted, 'no income of other heads is deducted (A-129)');
  set('AdjustedPLOthThanSpecBus', adjusted, 'no expenditure of other heads is added back (A-129)');
  set('DepreciationDebPLCosAct', st.depreciation, 'depreciation debited, including the factory');
  set(
    'DepreciationAllowITAct32/DepreciationAllowUs32_1_ii',
    taxDep,
    'caller-supplied s.32 depreciation, lumped (A-129)',
  );
  set('DepreciationAllowITAct32/TotDeprAllowITAct', taxDep, 'caller-supplied s.32 depreciation');
  set('AdjustPLAfterDeprOthSpecInc', afterDep, 'profit less book depreciation plus s.32 allowance');
  set('AmtDebPLDisallowUs40', s40b, 's.40(b) disallowance, also in Part A-OI');
  set('TotAfterAddToPLDeprOthSpecInc', incomeChargeable, 'after the additions');
  set('PLAftAdjDedBusOthThanSpec', incomeChargeable, 'no deduction amounts');
  set('NetPLAftAdjBusOthThanSpec', incomeChargeable, 'no deemed profit');
  set('NetPLBusOthThanSpec7A7B7C', incomeChargeable, 'no rule 7, 7A, 7B or 8 profit');
  set('IncomeOtherThanRule', incomeChargeable, 'income other than under the rules');
  b.set(
    `${base}/CorpScheduleBP/IncChrgUnHdProftGain`,
    incomeChargeable,
    'MAPPED_DERIVED',
    'Schedule BP income chargeable',
  );
  const engineIncome = rupees(fc.businessIncome);
  if (engineIncome !== incomeChargeable) {
    b.gap(
      `${base}/CorpScheduleBP/IncChrgUnHdProftGain`,
      'SOURCE_NOT_ASSERTED',
      'engine firm computation',
      `The statements give ${incomeChargeable} but the firm computation gives ${engineIncome}; the net profit passed to the computation must be the statements' profit before tax`,
    );
  }
  const otherIncome = rupees(request.statements.profitAndLoss.otherIncomeTotal.toFixed(2));
  if (otherIncome !== 0) {
    b.gap(
      `${base}/CorpScheduleBP/BusinessIncOthThanSpec/IncRecCredPLOthHeadDtls`,
      'NO_SOURCE',
      'profit and loss account other income',
      'Rent, interest, dividend or capital items credited to the profit and loss account belong to other heads, which are not built for ITR-5; do not file from this draft',
    );
  }
  for (const section of ['ScheduleCYLA', 'ScheduleBFLA', 'ScheduleCFL']) {
    b.set(
      `${base}/${section}`,
      structuredClone(ITR5_ZERO_SKELETON[section]),
      'MAPPED_DERIVED',
      'schema-required amounts default to zero',
    );
  }
  if (incomeChargeable < 0) {
    // A firm whose only income is business income has nothing to set the loss against, so the whole
    // loss is carried forward under s.72 (A-132). That holds only when there is no brought-forward
    // loss, which is a fact the preparer confirms; otherwise the carry-forward is a gap.
    const broughtForward = facts['BROUGHT_FORWARD_LOSSES'];
    if (broughtForward === 'N') {
      for (const rel of ['CurrentAYloss', 'CurrentYearLossCF', 'TotalLossCFSummary']) {
        b.set(
          `${base}/ScheduleCFL/${rel}/LossSummaryDetail/BusLossOthThanSpecLossCF`,
          -incomeChargeable,
          'MAPPED_DERIVED',
          'current-year business loss carried forward; no brought-forward loss confirmed (A-132)',
        );
      }
    } else {
      b.gap(
        `${base}/ScheduleCFL`,
        'NO_SOURCE',
        'business loss',
        broughtForward === 'Y'
          ? 'Brought-forward losses exist; their set-off and carry-forward are not built for ITR-5'
          : 'Confirm BROUGHT_FORWARD_LOSSES (Y or N); the loss to carry forward depends on it',
      );
    }
  }

  // ---- Part B-TI and Part B-TTI.
  const income = Math.max(incomeChargeable, 0);
  const totalIncome = rupees(fc.totalIncome);
  const ti = `${base}/PartB-TI`;
  b.set(
    ti,
    structuredClone(ITR5_ZERO_SKELETON['PartB-TI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  for (const rel of [
    'ProfBusGain/ProfGainNoSpecBus',
    'ProfBusGain/TotProfBusGain',
    'TotalTI',
    'GrossTotalIncome',
  ]) {
    b.set(`${ti}/${rel}`, income, 'MAPPED_DERIVED', 'Schedule BP income chargeable');
  }
  b.set(`${ti}/BalanceAfterSetoffLosses`, income, 'MAPPED_DERIVED', 'no losses set off');
  for (const rel of ['TotalIncome', 'AggregateIncome']) {
    b.set(
      `${ti}/${rel}`,
      totalIncome,
      'MAPPED_DERIVED',
      'total income rounded to ten rupees (s.288A)',
    );
  }
  b.set(
    `${base}/PartB_TTI`,
    structuredClone(ITR5_ZERO_SKELETON['PartB_TTI']),
    'MAPPED_DERIVED',
    'schema-required amounts default to zero',
  );
  const tti = `${base}/PartB_TTI/ComputationOfTaxLiability`;
  const baseTax = rupees(fc.tax.taxOnTotalIncome);
  const surcharge = rupees(fc.tax.surcharge);
  const cess = rupees(fc.tax.cess);
  const gross = baseTax + surcharge + cess;
  const taxSet = (rel: string, value: number): void => {
    b.set(
      `${tti}/${rel}`,
      value,
      'MAPPED_DERIVED',
      'engine firm computation (30%, surcharge, cess; A-123)',
    );
  };
  taxSet('TaxPayableOnTI/TaxAtNormalRates', baseTax);
  taxSet('TaxPayableOnTI/TaxPayableOnTotInc', baseTax);
  taxSet('TaxPayableOnTI/SurchargeOnTaxPayable', surcharge);
  taxSet('TaxPayableOnTI/TotalSurcharge', surcharge);
  taxSet('TaxPayableOnTI/EducationCess', cess);
  taxSet('TaxPayableOnTI/GrossTaxLiability', gross);
  taxSet('GrossTaxPayable', gross);
  taxSet('NetTaxLiability', gross);
  const interest = request.interest;
  const interestComputed = interest !== undefined && interest.status === 'COMPUTED';
  const interestRupees = (value: string | undefined): number => (value ? rupees(value) : 0);
  const interestTotal = interestComputed
    ? interestRupees(interest.s234A) +
      interestRupees(interest.s234B) +
      interestRupees(interest.s234C) +
      interestRupees(interest.fee234F)
    : 0;
  if (interestComputed) {
    const setInterest = (rel: string, value: number): void => {
      b.set(`${tti}/${rel}`, value, 'MAPPED_DERIVED', 'engine firm interest (A-131)');
    };
    setInterest('IntrstPay/IntrstPayUs234A', interestRupees(interest.s234A));
    setInterest('IntrstPay/IntrstPayUs234B', interestRupees(interest.s234B));
    setInterest('IntrstPay/IntrstPayUs234C', interestRupees(interest.s234C));
    setInterest('IntrstPay/LateFilingFee234F', interestRupees(interest.fee234F));
    setInterest('IntrstPay/TotalIntrstPay', interestTotal);
  } else {
    b.gap(
      `${tti}/IntrstPay`,
      'NO_SOURCE',
      'interest and fee',
      interest === undefined
        ? 'Interest under ss.234A, 234B, 234C and the s.234F fee were not computed; amounts are zero in this draft'
        : `Interest could not be computed (${interest.notes[0] ?? 'a payment date is missing'}); amounts are zero in this draft`,
    );
  }
  taxSet('AggregateTaxInterestLiability', gross + interestTotal);
  const liability = gross + interestTotal;
  const paid = request.taxesPaid;
  const paidTotal =
    rupees(paid.advanceTax) + rupees(paid.tds) + rupees(paid.tcs) + rupees(paid.selfAssessment);
  const tp = `${base}/PartB_TTI/TaxPaid`;
  const paidSet = (rel: string, value: number): void => {
    b.set(`${tp}/${rel}`, value, 'MAPPED_DIRECT', 'taxes paid supplied for the case');
  };
  paidSet('TaxesPaid/AdvanceTax', rupees(paid.advanceTax));
  paidSet('TaxesPaid/TDS', rupees(paid.tds));
  paidSet('TaxesPaid/TCS', rupees(paid.tcs));
  paidSet('TaxesPaid/SelfAssessmentTax', rupees(paid.selfAssessment));
  paidSet('TaxesPaid/TotalTaxesPaid', paidTotal);
  paidSet('BalTaxPayable', Math.max(liability - paidTotal, 0));
  b.set(
    `${base}/PartB_TTI/Refund/RefundDue`,
    Math.max(paidTotal - liability, 0),
    'MAPPED_DERIVED',
    'taxes paid less tax and interest',
  );
  mapRefundBanks(b, `${base}/PartB_TTI/Refund/BankAccountDtls`, request.refundBanks);
  mapVerification(b, `${base}/Verification/Declaration`, request.verification);

  return {
    adapterVersion: ITR5_AY2026_27_ADAPTER_VERSION,
    formCode: 'ITR-5',
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly: true,
  };
}

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_TYPES = ['CA', 'SB', 'CC', 'OD', 'NRO', 'CGAS', 'OTH'];
const ISO_DATE = /^[12]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SIGNATORY_PAN = /^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/;
const ANY_PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const CAPACITIES = ['MP', 'DP', 'PA', 'PO', 'ME', 'LQ', 'RP', 'TR', 'EX', 'RA', 'AS', 'OA'];

/** Writes the bank accounts the firm has given; an invalid account is a gap, never a guess. */
function mapRefundBanks(b: DraftBuilder, path: string, banks: Itr5BankAccount[] | undefined): void {
  const valid: Itr5BankAccount[] = [];
  (banks ?? []).forEach((bank, index) => {
    const problems: string[] = [];
    if (!IFSC.test(bank.ifsc)) problems.push('the IFSC is not in the official format');
    if (!bank.bankName || bank.bankName.length > 125)
      problems.push('the bank name is missing or too long');
    if (!/^[A-Za-z0-9][A-Za-z0-9/-]{0,19}$/.test(bank.accountNumber)) {
      problems.push('the account number is not valid');
    }
    if (!ACCOUNT_TYPES.includes(bank.accountType))
      problems.push('the account type is not recognised');
    if (problems.length > 0) {
      b.gap(
        `${path}/AddtnlBankDetails/${index}`,
        'NO_SOURCE',
        'client record',
        `Bank account ${index + 1} was left out because ${problems.join(' and ')}`,
      );
    } else {
      valid.push(bank);
    }
  });
  if (valid.length === 0) {
    b.gap(
      path,
      'NO_SOURCE',
      'client record',
      'No valid bank account was given; a refund needs one marked for refund',
    );
    return;
  }
  b.set(`${path}/BankDtlsFlag`, 'Y', 'MAPPED_DERIVED', 'the firm gave bank accounts');
  b.set(
    `${path}/AddtnlBankDetails`,
    valid.map((bank) => ({
      IFSCCode: bank.ifsc,
      BankName: bank.bankName,
      BankAccountNo: bank.accountNumber,
      AccountType: bank.accountType,
      UseForRefund: bank.useForRefund ? 'true' : 'false',
    })),
    'MAPPED_DIRECT',
    'bank accounts given for the firm',
  );
  if (!valid.some((bank) => bank.useForRefund)) {
    b.gap(path, 'NO_SOURCE', 'client record', 'No account is marked for refund');
  }
}

/** The signatory's declaration; every field must come from them and fit the schema. */
function mapVerification(b: DraftBuilder, path: string, v: Itr5Verification | undefined): void {
  if (!v) {
    // The schema requires the whole Declaration, so the gap sits on its parent.
    b.gap(
      path.replace(/\/Declaration$/, ''),
      'NO_SOURCE',
      'verification',
      'The declaration, capacity and place are the signatory’s to supply',
    );
    return;
  }
  const field = (rel: string, value: string, ok: boolean, why: string): void => {
    if (ok) b.set(`${path}/${rel}`, value, 'MAPPED_DIRECT', 'signatory declaration');
    else b.gap(`${path}/${rel}`, 'NO_SOURCE', 'verification', why);
  };
  field(
    'AssesseeVerName',
    v.name,
    v.name.trim() !== '' && v.name.length <= 125,
    'The signatory name is missing or too long',
  );
  field(
    'FatherName',
    v.fatherName,
    v.fatherName.trim() !== '' && v.fatherName.length <= 125,
    "The signatory's father's name is missing or too long",
  );
  field(
    'AssesseeVerPAN',
    v.pan,
    SIGNATORY_PAN.test(v.pan),
    'The signatory PAN must be an individual PAN',
  );
  field(
    'Capacity',
    v.capacity,
    CAPACITIES.includes(v.capacity),
    'The capacity is not one the schema allows',
  );
  field(
    'Place',
    v.place,
    v.place.trim() !== '' && v.place.length <= 50,
    'The place is missing or too long',
  );
  field('Date', v.date, ISO_DATE.test(v.date), 'The date must be YYYY-MM-DD');
}

/** The tax auditor's details under s.44AB; only what the auditor gave is written. */
function mapAuditInfo(b: DraftBuilder, path: string, audit: Itr5AuditInfo | undefined): void {
  if (!audit) {
    b.gap(
      path,
      'NO_SOURCE',
      'tax audit',
      "The auditor's PAN and the report details were not given; the report itself belongs to the Form 3CD work",
    );
    return;
  }
  if (ANY_PAN.test(audit.auditorPan)) {
    b.set(`${path}/AudFrmPAN`, audit.auditorPan, 'MAPPED_DIRECT', 'auditor details given');
  } else {
    b.gap(
      `${path}/AudFrmPAN`,
      'NO_SOURCE',
      'tax audit',
      'The auditor PAN is not in the official format',
    );
  }
  if (audit.auditorName.trim() !== '' && audit.auditorName.length <= 125) {
    b.set(`${path}/AudFrmName`, audit.auditorName, 'MAPPED_DIRECT', 'auditor details given');
  }
  if (audit.reportFurnishDate) {
    if (ISO_DATE.test(audit.reportFurnishDate)) {
      b.set(
        `${path}/AuditReportFurnishDate`,
        audit.reportFurnishDate,
        'MAPPED_DIRECT',
        'auditor details given',
      );
    } else {
      b.gap(
        `${path}/AuditReportFurnishDate`,
        'NO_SOURCE',
        'tax audit',
        'The report date must be YYYY-MM-DD',
      );
    }
  }
  if (audit.acknowledgementNumber) {
    if (/^\d{15}$/.test(audit.acknowledgementNumber)) {
      b.set(
        `${path}/AckNum44AB`,
        Number(audit.acknowledgementNumber),
        'MAPPED_DIRECT',
        'auditor details given',
      );
    } else {
      b.gap(
        `${path}/AckNum44AB`,
        'NO_SOURCE',
        'tax audit',
        'The acknowledgement number must be 15 digits',
      );
    }
  }
}

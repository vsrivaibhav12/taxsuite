import {
  parseMoney,
  type BooksFinancialStatements,
  type FirmComputation,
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
    b.gap(
      `${gen2}/AuditInfo`,
      'NO_SOURCE',
      'tax audit',
      'The s.44AB audit report details are not captured here; they belong to the Form 3CD work',
    );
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
  if (incomeChargeable < 0) {
    b.gap(
      `${base}/ScheduleCFL`,
      'NO_SOURCE',
      'business loss',
      'A loss and its carry-forward are not built for ITR-5; do not file from this draft',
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
  taxSet('AggregateTaxInterestLiability', gross);
  b.gap(
    `${tti}/IntrstPay`,
    'NO_SOURCE',
    'interest and fee',
    'Interest under ss.234A, 234B, 234C and the s.234F fee are not computed for firms; amounts are zero in this draft',
  );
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
  paidSet('BalTaxPayable', Math.max(gross - paidTotal, 0));
  b.set(
    `${base}/PartB_TTI/Refund/RefundDue`,
    Math.max(paidTotal - gross, 0),
    'MAPPED_DERIVED',
    'taxes paid less liability',
  );
  b.gap(
    `${base}/PartB_TTI/Refund/BankAccountDtls`,
    'NO_SOURCE',
    'client record',
    'Firm bank accounts are not captured',
  );
  b.gap(
    `${base}/Verification`,
    'NO_SOURCE',
    'verification',
    'The declaration, capacity and place are the signatory’s to supply',
  );

  return {
    adapterVersion: ITR5_AY2026_27_ADAPTER_VERSION,
    formCode: 'ITR-5',
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly: true,
  };
}

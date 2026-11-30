import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import {
  formatDecimal,
  parseMoney,
  portalGrossTotalIncome,
  portalTaxChain,
} from '@taxsuite/tax-engine';
import { toDecimal, toNumber } from './rupee';

/**
 * ITR-1 (AY 2026-27, income FY 2025-26, Income-tax Act 1961) draft mapper.
 *
 * Status: CANDIDATE MAPPING. The mapping intent has not passed Gate A (CA
 * approval of the field subset), the schema release has not passed Gate B, and
 * the only rule release in existence is the non-statutory engineering one.
 * Output is therefore a review draft and must never be exported or filed.
 *
 * Principles (R2, R5, R6):
 *  - Nothing is invented. A schema field with no source in the case or the
 *    computation is left out and reported as a gap; the pinned schema's own
 *    `required` rules then surface it at validation time.
 *  - No statutory rounding is applied. The form wants whole rupees; a value
 *    with paise is left out and reported as ROUNDING_POLICY_REQUIRED until an
 *    approved rounding policy exists (s.288A/288B sources are unarchived).
 *  - Pure and deterministic: no clock, network or filesystem access.
 */
export const ITR1_AY2026_27_ADAPTER_VERSION = '0.2.0-owner-unverified';

export type MappingStatus =
  /** Written to the payload from a single computed or recorded value. */
  | 'MAPPED_DIRECT'
  /** Written to the payload from arithmetic over several computed values. */
  | 'MAPPED_DERIVED'
  /** A source exists but the value has paise and no rounding policy is approved. */
  | 'ROUNDING_POLICY_REQUIRED'
  /** A source exists but is not trustworthy (interest unverified, credits unreconciled). */
  | 'SOURCE_NOT_ASSERTED'
  /** No source exists in the case model; the preparer must supply it. */
  | 'NO_SOURCE';

export interface MappingEntry {
  /** JSON pointer into the ITR-1 payload. */
  path: string;
  status: MappingStatus;
  /** Where the value came from (trace line, computation field, schema constant). */
  source: string;
  note?: string;
}

export type SupportedForm = 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4';

export interface ItrDraftResult {
  adapterVersion: string;
  formCode: SupportedForm;
  assessmentYear: '2026-27';
  payload: Record<string, unknown>;
  mapping: MappingEntry[];
  /** True while the draft rests on a preview run or the engineering release. */
  engineeringOnly: boolean;
}

/**
 * Identity values resolved by the server for this draft. Structurally typed so
 * this package stays pure; the application layer's resolved identity fits it.
 */
export interface Itr1IdentityInput {
  pan: string | null;
  legalName: string | null;
  email: string | null;
  mobile: string | null;
  representativeAssessee: boolean;
  identity: {
    firstName?: string;
    middleName?: string;
    surnameOrOrgName?: string;
    dateOfBirth: string;
    fatherName: string;
    employerCategory: string;
    address: {
      residenceNo: string;
      residenceName?: string;
      roadOrStreet?: string;
      localityOrArea: string;
      cityOrTownOrDistrict: string;
      stateCode: string;
      countryCode: string;
      pinCode: string;
    };
    mobileCountryCode: string;
    bankAccounts: Array<{
      ifscCode: string;
      bankName: string;
      accountNo: string;
      accountType: string;
      useForRefund: boolean;
    }>;
  } | null;
}

export interface ItrDraftInput {
  input: TaxCaseInput;
  computation: TaxComputationOutput;
  /** Whether the run's rule release is the non-statutory engineering release. */
  engineeringRelease: boolean;
  /**
   * Undefined when the caller may not see identity data. That is reported as a
   * gap; it is never filled with a placeholder.
   */
  identity?: Itr1IdentityInput;
  /**
   * When true, a value carrying paise is rounded half-up to whole rupees (the form
   * takes integers) and the mapping says so. Statutory rounding of total income and
   * tax (ss.288A/288B) happens in the engine; this only converts what is left.
   */
  wholeRupeeRounding?: boolean;
  /**
   * Department-issued software identity (SW + 8 digits). The product has none of its
   * own, so it is only mapped when the firm supplies one; otherwise CreationInfo is a gap.
   */
  softwareIdentity?: {
    swVersionNo: string;
    swCreatedBy: string;
    jsonCreatedBy: string;
    intermediaryCity: string;
    /** YYYY-MM-DD, supplied by the caller (this package reads no clock). */
    jsonCreationDate: string;
  };
}

type Json = Record<string, unknown>;

export class DraftBuilder {
  constructor(private readonly wholeRupeeRounding = false) {}

  readonly payload: Json = {};
  readonly mapping: MappingEntry[] = [];

  set(path: string, value: unknown, status: MappingStatus, source: string, note?: string): void {
    const keys = path.split('/').filter(Boolean);
    let cursor: Json = this.payload;
    const parents = keys.slice(0, -1);
    for (const [position, key] of parents.entries()) {
      const next = cursor[key];
      if (typeof next === 'object' && next !== null) {
        cursor = next as Json;
      } else {
        // A numeric segment after this key means the key holds an array of rows.
        const following = keys[position + 1];
        const created = (following !== undefined && /^\d+$/.test(following) ? [] : {}) as Json;
        cursor[key] = created;
        cursor = created;
      }
    }
    const leaf = keys[keys.length - 1];
    if (leaf === undefined) throw new Error('A mapping path must name a property');
    cursor[leaf] = value;
    this.mapping.push({ path, status, source, ...(note ? { note } : {}) });
  }

  /** Replaces a value already written, keeping one mapping entry per path. */
  override(path: string, value: unknown, source: string, note?: string): void {
    const index = this.mapping.findIndex((entry) => entry.path === path);
    if (index >= 0) this.mapping.splice(index, 1);
    this.set(path, value, 'MAPPED_DERIVED', source, note);
  }

  gap(
    path: string,
    status: Exclude<MappingStatus, 'MAPPED_DIRECT' | 'MAPPED_DERIVED'>,
    source: string,
    note?: string,
  ): void {
    this.mapping.push({ path, status, source, ...(note ? { note } : {}) });
  }

  /** Whole-rupee amount, or a recorded gap when the value carries paise. */
  amount(path: string, value: string | undefined, source: string, derived = false): void {
    if (value === undefined) {
      this.gap(path, 'SOURCE_NOT_ASSERTED', source, 'The computation did not assert this value');
      return;
    }
    let decimal = parseMoney(value);
    if (!decimal.isInteger() && this.wholeRupeeRounding) {
      decimal = decimal.toDecimalPlaces(0, 4);
      this.set(
        path,
        decimal.toNumber(),
        derived ? 'MAPPED_DERIVED' : 'MAPPED_DIRECT',
        source,
        `${value} rounded half-up to whole rupees (assumption A-018)`,
      );
      return;
    }
    if (!decimal.isInteger()) {
      this.gap(
        path,
        'ROUNDING_POLICY_REQUIRED',
        source,
        `${formatDecimal(decimal)} has paise; no approved rounding policy exists to convert it to whole rupees`,
      );
      return;
    }
    this.set(path, decimal.toNumber(), derived ? 'MAPPED_DERIVED' : 'MAPPED_DIRECT', source);
  }
}

export function traceAmount(
  computation: TaxComputationOutput,
  lineCode: string,
): string | undefined {
  return computation.trace.find((line) => line.lineCode === lineCode)?.amount;
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

/** A six-digit Indian PIN as the number the schema wants, or undefined when it is not one. */
export function pinCodeNumber(pin: string | undefined): number | undefined {
  return pin && /^[1-9]\d{5}$/.test(pin) ? Number(pin) : undefined;
}

/** Whole national number, or null when the stored mobile cannot be read unambiguously. */
function nationalMobile(mobile: string, countryCode: string): number | null {
  let digits = digitsOnly(mobile);
  if (digits.length > 10 && digits.startsWith(countryCode)) {
    digits = digits.slice(countryCode.length);
  }
  return /^[1-9]\d{4,9}$/.test(digits) ? Number(digits) : null;
}

export interface IdentityPaths {
  personal: string;
  refund: string;
  filing: string;
  /** ITR-2 has no employer category in PersonalInfo. */
  employerCategory: boolean;
}

export function mapIdentity(
  b: DraftBuilder,
  base: string,
  supplied: Itr1IdentityInput | undefined,
  paths: IdentityPaths = {
    personal: `${base}/PersonalInfo`,
    refund: `${base}/Refund/BankAccountDtls`,
    filing: `${base}/FilingStatus`,
    employerCategory: true,
  },
): void {
  const personal = paths.personal;
  const refund = paths.refund;
  if (supplied === undefined) {
    const note = 'The caller may not view identity data, so it was not read';
    b.gap(personal, 'NO_SOURCE', 'taxpayer identity', note);
    b.gap(refund, 'NO_SOURCE', 'taxpayer identity', note);
    return;
  }
  const source = 'client record and taxpayer identity';
  const detail = supplied.identity;
  const none = 'No taxpayer identity is recorded for this client';

  if (supplied.pan) {
    b.set(`${personal}/PAN`, supplied.pan, 'MAPPED_DIRECT', 'client PAN (decrypted on the server)');
  } else {
    b.gap(`${personal}/PAN`, 'NO_SOURCE', 'client record', 'The client has no PAN recorded');
  }

  const surname = detail?.surnameOrOrgName ?? supplied.legalName ?? undefined;
  if (surname) {
    b.set(`${personal}/AssesseeName/SurNameOrOrgName`, surname, 'MAPPED_DIRECT', source);
    if (detail?.firstName) {
      b.set(`${personal}/AssesseeName/FirstName`, detail.firstName, 'MAPPED_DIRECT', source);
    }
    if (detail?.middleName) {
      b.set(`${personal}/AssesseeName/MiddleName`, detail.middleName, 'MAPPED_DIRECT', source);
    }
  } else {
    b.gap(
      `${personal}/AssesseeName`,
      'NO_SOURCE',
      'client record',
      'Record a legal name or a surname in the identity',
    );
  }

  if (!detail) {
    b.gap(`${personal}/DOB`, 'NO_SOURCE', 'taxpayer identity', none);
    b.gap(`${personal}/Address`, 'NO_SOURCE', 'taxpayer identity', none);
    if (paths.employerCategory) {
      b.gap(`${personal}/EmployerCategory`, 'NO_SOURCE', 'taxpayer identity', none);
    }
    b.gap(refund, 'NO_SOURCE', 'taxpayer identity', none);
  } else {
    b.set(`${personal}/DOB`, detail.dateOfBirth, 'MAPPED_DIRECT', source);
    if (paths.employerCategory) {
      b.set(`${personal}/EmployerCategory`, detail.employerCategory, 'MAPPED_DIRECT', source);
    }
    b.set(`${personal}/SecondaryAdd`, 'N', 'MAPPED_DIRECT', 'no alternate address is recorded');

    const a = detail.address;
    const addr = `${personal}/Address`;
    b.set(`${addr}/ResidenceNo`, a.residenceNo, 'MAPPED_DIRECT', source);
    if (a.residenceName) b.set(`${addr}/ResidenceName`, a.residenceName, 'MAPPED_DIRECT', source);
    if (a.roadOrStreet) b.set(`${addr}/RoadOrStreet`, a.roadOrStreet, 'MAPPED_DIRECT', source);
    b.set(`${addr}/LocalityOrArea`, a.localityOrArea, 'MAPPED_DIRECT', source);
    b.set(`${addr}/CityOrTownOrDistrict`, a.cityOrTownOrDistrict, 'MAPPED_DIRECT', source);
    b.set(`${addr}/StateCode`, a.stateCode, 'MAPPED_DIRECT', source);
    b.set(`${addr}/CountryCode`, a.countryCode, 'MAPPED_DIRECT', source);
    b.set(`${addr}/PinCode`, Number(a.pinCode), 'MAPPED_DIRECT', source);
    b.set(`${addr}/CountryCodeMobile`, Number(detail.mobileCountryCode), 'MAPPED_DIRECT', source);

    const mobile = supplied.mobile
      ? nationalMobile(supplied.mobile, detail.mobileCountryCode)
      : null;
    if (mobile !== null) {
      b.set(`${addr}/MobileNo`, mobile, 'MAPPED_DIRECT', 'client mobile (decrypted on the server)');
    } else {
      b.gap(
        `${addr}/MobileNo`,
        'NO_SOURCE',
        'client record',
        'The client has no readable mobile number',
      );
    }
    if (supplied.email) {
      b.set(
        `${addr}/EmailAddress`,
        supplied.email,
        'MAPPED_DIRECT',
        'client email (decrypted on the server)',
      );
    } else {
      b.gap(
        `${addr}/EmailAddress`,
        'NO_SOURCE',
        'client record',
        'The client has no email recorded',
      );
    }

    if (detail.bankAccounts.length > 0) {
      b.set(
        `${refund}/AddtnlBankDetails`,
        detail.bankAccounts.map((account) => ({
          IFSCCode: account.ifscCode,
          BankName: account.bankName,
          BankAccountNo: account.accountNo,
          AccountType: account.accountType,
          UseForRefund: account.useForRefund ? 'true' : 'false', // the schema enumerates the strings
        })),
        'MAPPED_DIRECT',
        source,
      );
    } else {
      b.set(refund, {}, 'MAPPED_DERIVED', 'the schema requires the section to exist');
      b.gap(
        `${refund}/AddtnlBankDetails`,
        'NO_SOURCE',
        'taxpayer identity',
        'No bank account is recorded; a refund needs one',
      );
    }
  }

  if (supplied.representativeAssessee) {
    b.gap(
      `${paths.filing}/AssesseeRep`,
      'NO_SOURCE',
      'representative assessee',
      'Representative details are not captured, so the case cannot be drafted as self-filed',
    );
  } else {
    b.set(
      `${paths.filing}/AsseseeRepFlg`,
      'N',
      'MAPPED_DIRECT',
      'taxpayer profile: not a representative assessee',
    );
  }
}

const TAX_PAID_TYPES = {
  ADVANCE_TAX: 'AdvanceTax',
  TDS: 'TDS',
  TCS: 'TCS',
  SELF_ASSESSMENT_TAX: 'SelfAssessmentTax',
} as const;

/**
 * Builds the review draft. The caller validates it against the pinned schema;
 * structural errors on the paths listed as NO_SOURCE are expected and are the
 * work list for completing the case, not defects of the mapper.
 */
const PROPERTY_TYPE_CODE = { SELF_OCCUPIED: 'S', LET_OUT: 'L', DEEMED_LET_OUT: 'D' } as const;

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * ITR-1 carries at most two properties and no carried-forward or brought-forward loss.
 * Anything beyond that needs ITR-2, which this product does not build; those cases get a
 * visible gap so they cannot become a filing package.
 */
export function mapHouseProperty(
  b: DraftBuilder,
  inc: string,
  input: TaxCaseInput,
  detail: NonNullable<TaxComputationOutput['selectedRegimeDetail']>['houseProperty'],
  options: { itr1Limits: boolean } = { itr1Limits: true },
): void {
  const total = `${inc}/TotalIncomeChargeableUnHP`;
  if (detail.properties.length === 0 && parseMoney(detail.lossCarriedForward).isZero()) {
    b.set(total, 0, 'MAPPED_DERIVED', 'no house property in the case');
    return;
  }
  const needsItr2 = !options.itr1Limits
    ? undefined
    : detail.properties.length > 2
      ? 'More than two house properties need ITR-2'
      : !parseMoney(detail.lossCarriedForward).isZero()
        ? 'A house property loss to carry forward needs ITR-2 (ITR-1 has no loss schedule)'
        : !parseMoney(detail.broughtForwardSetOff).isZero()
          ? 'A brought-forward house property loss needs ITR-2'
          : undefined;
  if (needsItr2) {
    b.gap(
      total,
      'NO_SOURCE',
      'house property',
      `${needsItr2}; ITR-2 is not built yet (assumption A-027)`,
    );
    return;
  }
  b.amount(
    total,
    options.itr1Limits ? detail.contribution : detail.incomeBeforeSetOff,
    options.itr1Limits
      ? 'selectedRegimeDetail.houseProperty.contribution'
      : 'selectedRegimeDetail.houseProperty.incomeBeforeSetOff (before loss set-off)',
  );

  detail.properties.forEach((line, index) => {
    const path = `${inc}/PropertyDetails/${index}`;
    const item = input.incomeItems.find((candidate) => candidate.id === line.itemId);
    const details = (item?.details ?? {}) as Record<string, unknown>;
    const address = (details['address'] ?? {}) as Record<string, unknown>;
    const addr = text(address['addrDetail']);
    const city = text(address['cityOrTownOrDistrict']);
    const state = text(address['stateCode']);
    const country = text(address['countryCode']);
    const pin = text(address['pinCode']);
    b.set(`${path}/HPSNo`, index + 1, 'MAPPED_DERIVED', 'position of the property in the case');
    if (addr && city && state && country) {
      b.set(
        `${path}/AddressDetailWithZipCode/AddrDetail`,
        addr,
        'MAPPED_DIRECT',
        'income item details.address',
      );
      b.set(
        `${path}/AddressDetailWithZipCode/CityOrTownOrDistrict`,
        city,
        'MAPPED_DIRECT',
        'income item details.address',
      );
      b.set(
        `${path}/AddressDetailWithZipCode/StateCode`,
        state,
        'MAPPED_DIRECT',
        'income item details.address',
      );
      b.set(
        `${path}/AddressDetailWithZipCode/CountryCode`,
        country,
        'MAPPED_DIRECT',
        'income item details.address',
      );
      const pinNumber = pinCodeNumber(pin);
      if (pinNumber !== undefined) {
        b.set(
          `${path}/AddressDetailWithZipCode/PinCode`,
          pinNumber,
          'MAPPED_DIRECT',
          'income item details.address',
        );
      }
    } else {
      b.gap(
        `${path}/AddressDetailWithZipCode`,
        'NO_SOURCE',
        'income item details.address',
        'Needs address line, city, state code and country code on the property',
      );
    }
    b.set(
      `${path}/PropertyOwner`,
      'SE',
      'MAPPED_DERIVED',
      'property of the assessee (assumption A-027)',
    );
    const share = parseMoney(line.sharePercent);
    const coOwned = share.lessThan(parseMoney('100'));
    b.set(
      `${path}/PropCoOwnedFlg`,
      coOwned ? 'YES' : 'NO',
      'MAPPED_DERIVED',
      'assessee share of the property',
    );
    if (!options.itr1Limits) {
      // ITR-2 asks for the share on every property.
      b.set(
        `${path}/AsseseeShareProperty`,
        share.toNumber(),
        'MAPPED_DERIVED',
        'assessee share of the property',
      );
    } else if (coOwned) {
      b.set(
        `${path}/AsseseeShareProperty`,
        share.toNumber(),
        'MAPPED_DERIVED',
        'assessee share of the property',
      );
    }
    b.set(
      `${path}/ifLetOut`,
      PROPERTY_TYPE_CODE[line.propertyType],
      'MAPPED_DIRECT',
      'property type',
    );
    const tenant = text(details['tenantName']);
    if (line.propertyType !== 'SELF_OCCUPIED') {
      if (tenant) {
        b.set(`${path}/TenantDetails/0/TenantSNo`, 1, 'MAPPED_DERIVED', 'single tenant');
        b.set(
          `${path}/TenantDetails/0/NameofTenant`,
          tenant,
          'MAPPED_DIRECT',
          'income item details.tenantName',
        );
        const tenantPan = text(details['tenantPan']);
        if (tenantPan)
          b.set(
            `${path}/TenantDetails/0/PANofTenant`,
            tenantPan,
            'MAPPED_DIRECT',
            'income item details.tenantPan',
          );
      } else {
        b.gap(
          `${path}/TenantDetails`,
          'NO_SOURCE',
          'income item details.tenantName',
          'A let-out property needs a tenant name',
        );
      }
    }
    const rent = `${path}/Rentdetails`;
    const realisedLoss = parseMoney(line.rentNotRealized).plus(parseMoney(line.localTaxes));
    const interestAllowed = parseMoney(line.interestAllowed);
    const thirty = parseMoney(line.thirtyPercent);
    b.amount(
      `${rent}/AnnualLetableValue`,
      line.annualLetableValue,
      'property annual letable value',
    );
    b.amount(`${rent}/RentNotRealized`, line.rentNotRealized, 'property details.rentNotRealized');
    b.amount(`${rent}/LocalTaxes`, line.localTaxes, 'property details.localTaxes');
    b.amount(
      `${rent}/TotalUnrealizedAndTax`,
      formatDecimal(realisedLoss),
      'rent not realised + local taxes',
      true,
    );
    b.amount(`${rent}/BalanceALV`, line.balanceAlv, 'selectedRegimeDetail.houseProperty');
    b.amount(
      `${rent}/AnnualOfPropOwned`,
      line.annualValueOfPropertyOwned,
      'selectedRegimeDetail.houseProperty',
    );
    b.amount(
      `${rent}/ThirtyPercentOfBalance`,
      line.thirtyPercent,
      'selectedRegimeDetail.houseProperty',
    );
    b.amount(`${rent}/IntOnBorwCap`, line.interestAllowed, 'interest allowed after the regime cap');
    b.amount(
      `${rent}/TotalDeduct`,
      formatDecimal(thirty.plus(interestAllowed)),
      '30% of balance + interest',
      true,
    );
    b.amount(
      `${rent}/ArrearsUnrealizedRentRcvd`,
      line.arrearsAfterDeduction,
      'arrears of rent after the 30% deduction',
    );
    b.amount(`${rent}/IncomeOfHP`, line.income, 'selectedRegimeDetail.houseProperty');

    if (interestAllowed.greaterThan(parseMoney('0'))) {
      const loan = (details['loan'] ?? {}) as Record<string, unknown>;
      const lender = text(loan['lender']);
      const name = text(loan['lenderName']);
      const account = text(loan['accountNo']);
      const loanDate = text(loan['loanDate']);
      const totalLoan = text(loan['totalLoanAmount']);
      const outstanding = text(loan['outstandingAmount']);
      if (
        (lender === 'B' || lender === 'I') &&
        name &&
        account &&
        loanDate &&
        totalLoan &&
        outstanding
      ) {
        const row = `${rent}/Section24B/Section24BDtls/0`;
        b.set(`${row}/LoanTknFrom`, lender, 'MAPPED_DIRECT', 'property details.loan');
        b.set(`${row}/BankOrInstnName`, name, 'MAPPED_DIRECT', 'property details.loan');
        b.set(
          `${row}/LoanAccNoOfBankOrInstnRefNo`,
          account,
          'MAPPED_DIRECT',
          'property details.loan',
        );
        b.set(`${row}/DateofLoan`, loanDate, 'MAPPED_DIRECT', 'property details.loan');
        b.amount(`${row}/TotalLoanAmt`, totalLoan, 'property details.loan');
        b.amount(`${row}/LoanOutstndngAmt`, outstanding, 'property details.loan');
        b.amount(`${row}/InterestUs24B`, line.interestAllowed, 'interest allowed (rule 240)');
        b.amount(
          `${rent}/Section24B/TotalInterestUs24B`,
          line.interestAllowed,
          'interest allowed (rule 246)',
        );
      } else {
        b.gap(
          `${rent}/Section24B`,
          'NO_SOURCE',
          'property details.loan',
          'Interest under section 24(b) needs lender, account number, loan date, loan amount and outstanding amount (portal rule 220)',
        );
      }
    }
  });
}

const OWNERSHIP_CODE: Record<string, 'OWN' | 'LEASE' | 'HIRED'> = {
  OWN: 'OWN',
  OWNED: 'OWN',
  LEASE: 'LEASE',
  LEASED: 'LEASE',
  HIRED: 'HIRED',
};

/**
 * ITR-4 asks about Form 10-IEA instead of an opt-out flag: a person with business income can
 * only leave the new regime by filing that form. The acknowledgement number and date are facts
 * the preparer must confirm; they are never invented (assumption A-032).
 */
function mapItr4Regime(
  b: DraftBuilder,
  base: string,
  input: TaxCaseInput,
  regimeCode: TaxComputationOutput['selectedRegimeCode'],
): void {
  const status = `${base}/FilingStatus`;
  if (regimeCode === 'NEW') {
    b.set(
      `${status}/Form10IEAEarlierAYOldRegime`,
      'NA',
      'MAPPED_DERIVED',
      'new regime applied; no Form 10-IEA is needed (assumption A-032)',
    );
    return;
  }
  if (regimeCode !== 'OLD') {
    b.gap(`${status}/Form10IEAEarlierAYOldRegime`, 'SOURCE_NOT_ASSERTED', 'selectedRegimeCode');
    return;
  }
  const fact = (code: string): unknown =>
    input.facts.find((item) => item.factCode === code && item.status === 'CONFIRMED')?.value;
  const ack = fact('FORM_10IEA_ACK_NO');
  const filedOn = fact('FORM_10IEA_DATE');
  const ackNumber = typeof ack === 'string' && /^\d{15}$/.test(ack) ? Number(ack) : undefined;
  if (
    ackNumber !== undefined &&
    typeof filedOn === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(filedOn)
  ) {
    b.set(
      `${status}/Form10IEAEarlierAYOldRegime`,
      'N',
      'MAPPED_DERIVED',
      'Form 10-IEA is filed for this year',
    );
    b.set(
      `${status}/F10IEACurrAYOldRegime`,
      'Y',
      'MAPPED_DERIVED',
      'confirmed fact FORM_10IEA_ACK_NO',
    );
    b.set(
      `${status}/F10IEADateCurrAYOldTax`,
      filedOn,
      'MAPPED_DIRECT',
      'confirmed fact FORM_10IEA_DATE',
    );
    b.set(
      `${status}/F10IEAAckNoCurrAYOldTax`,
      ackNumber,
      'MAPPED_DIRECT',
      'confirmed fact FORM_10IEA_ACK_NO',
    );
  } else {
    b.gap(
      `${status}/F10IEACurrAYOldRegime`,
      'NO_SOURCE',
      'facts',
      'The old regime with business income needs Form 10-IEA: confirm facts FORM_10IEA_ACK_NO (15 digits) and FORM_10IEA_DATE',
    );
  }
}

/**
 * Schedule BP for presumptive income. The amounts are the engine's; the receipts split follows the
 * engine's two buckets (digital and other), with "other" reported as cash (assumption A-034).
 */
function mapScheduleBp(
  b: DraftBuilder,
  base: string,
  inc: string,
  input: TaxCaseInput,
  computation: TaxComputationOutput,
): void {
  const lines = computation.selectedRegimeDetail?.presumptive?.lines ?? [];
  if (lines.length === 0) {
    b.set(`${inc}/IncomeFromBusinessProf`, 0, 'MAPPED_DERIVED', 'no business income in the case');
    return;
  }
  const bp = `${base}/ScheduleBP`;
  const sum = (values: string[]): string =>
    formatDecimal(values.reduce((total, value) => total.plus(parseMoney(value)), parseMoney('0')));
  const itemOf = (id: string) => input.incomeItems.find((candidate) => candidate.id === id);
  const natureRow = (line: (typeof lines)[number], codeKey: 'CodeAD' | 'CodeADA' | 'CodeAE') => ({
    NameOfBusiness: (text(itemOf(line.itemId)?.sourceName) ?? 'Business').slice(0, 75),
    [codeKey]: line.natureOfBusiness,
  });

  const ad = lines.filter((line) => line.scheme === 'S44AD');
  if (ad.length > 0) {
    b.set(
      `${bp}/NatOfBus44AD`,
      ad.map((line) => natureRow(line, 'CodeAD')),
      'MAPPED_DIRECT',
      'income item natureOfBusiness',
    );
    const p = `${bp}/PersumptiveInc44AD`;
    b.amount(
      `${p}/GrsTotalTrnOver`,
      sum(ad.map((l) => l.totalReceipts)),
      'presumptive.lines totalReceipts',
      true,
    );
    b.amount(
      `${p}/GrsTrnOverBank`,
      sum(ad.map((l) => l.receiptsDigital)),
      'presumptive.lines receiptsDigital',
      true,
    );
    b.amount(
      `${p}/GrsTotalTrnOverInCash`,
      sum(ad.map((l) => l.receiptsOther)),
      'presumptive.lines receiptsOther (reported as cash, A-034)',
      true,
    );
    b.set(
      `${p}/GrsTrnOverAnyOthMode`,
      0,
      'MAPPED_DERIVED',
      'the engine has one non-digital bucket, reported as cash (A-034)',
    );
    b.amount(
      `${p}/PersumptiveInc44AD6Per`,
      sum(ad.map((l) => l.incomeAtDigitalRate)),
      'presumptive.lines incomeAtDigitalRate',
      true,
    );
    b.amount(
      `${p}/PersumptiveInc44AD8Per`,
      sum(ad.map((l) => l.incomeAtOtherRate)),
      'presumptive.lines incomeAtOtherRate',
      true,
    );
    b.amount(
      `${p}/TotPersumptiveInc44AD`,
      sum(ad.map((l) => l.declaredIncome)),
      'presumptive.lines declaredIncome',
      true,
    );
  }

  const ada = lines.filter((line) => line.scheme === 'S44ADA');
  if (ada.length > 0) {
    b.set(
      `${bp}/NatOfBus44ADA`,
      ada.map((line) => natureRow(line, 'CodeADA')),
      'MAPPED_DIRECT',
      'income item natureOfBusiness',
    );
    const p = `${bp}/PersumptiveInc44ADA`;
    b.amount(
      `${p}/GrsReceipt`,
      sum(ada.map((l) => l.totalReceipts)),
      'presumptive.lines totalReceipts',
      true,
    );
    b.amount(
      `${p}/GrsTrnOverBank44ADA`,
      sum(ada.map((l) => l.receiptsDigital)),
      'presumptive.lines receiptsDigital',
      true,
    );
    b.amount(
      `${p}/GrsTotalTrnOverInCash44ADA`,
      sum(ada.map((l) => l.receiptsOther)),
      'presumptive.lines receiptsOther (reported as cash, A-034)',
      true,
    );
    b.set(
      `${p}/GrsTrnOverAnyOthMode44ADA`,
      0,
      'MAPPED_DERIVED',
      'the engine has one non-digital bucket, reported as cash (A-034)',
    );
    b.amount(
      `${p}/TotPersumptiveInc44ADA`,
      sum(ada.map((l) => l.declaredIncome)),
      'presumptive.lines declaredIncome',
      true,
    );
  }

  const ae = lines.filter((line) => line.scheme === 'S44AE');
  if (ae.length > 0) {
    b.set(
      `${bp}/NatOfBus44AE`,
      ae.map((line) => natureRow(line, 'CodeAE')),
      'MAPPED_DIRECT',
      'income item natureOfBusiness',
    );
    const rows: Array<Record<string, unknown>> = [];
    for (const line of ae) {
      const raw = (itemOf(line.itemId)?.details as Record<string, unknown> | undefined)?.[
        'vehicles'
      ];
      const entered = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
      line.vehicles.forEach((vehicle, index) => {
        const record = entered[index] ?? {};
        const registration = text(record['registrationNo']);
        const ownership = OWNERSHIP_CODE[String(record['ownership'] ?? '').toUpperCase()];
        const path = `${bp}/GoodsDtlsUs44AE/${rows.length}`;
        if (!registration || !ownership) {
          b.gap(
            path,
            'NO_SOURCE',
            'income item details.vehicles',
            'Each goods carriage needs a registration number (up to 11 characters) and ownership OWN, LEASE or HIRED',
          );
          rows.push({});
          return;
        }
        const tonnes = parseMoney(vehicle.grossWeightKg).dividedBy(1000).ceil();
        rows.push({
          RegNumberGoodsCarriage: registration.slice(0, 11),
          OwnedLeasedHiredFlag: ownership,
          TonnageCapacity: tonnes.toNumber(),
          HoldingPeriod: vehicle.months,
          PresumptiveIncome: parseMoney(vehicle.amount).toDecimalPlaces(0, 4).toNumber(),
        });
      });
    }
    if (rows.every((row) => Object.keys(row).length > 0)) {
      b.set(`${bp}/GoodsDtlsUs44AE`, rows, 'MAPPED_DIRECT', 'presumptive.lines vehicles');
    }
    const p = `${bp}/PersumptiveInc44AE`;
    const vehicleTotal = sum(ae.flatMap((l) => l.vehicles.map((v) => v.amount)));
    b.amount(`${p}/TotPersumInc44AE`, vehicleTotal, 'presumptive.lines vehicles amount', true);
    b.amount(
      `${p}/TotalPersumptiveInc`,
      sum(ae.map((l) => l.declaredIncome)),
      'presumptive.lines declaredIncome',
      true,
    );
    b.amount(
      `${p}/IncChargeableUnderBus`,
      sum(ae.map((l) => l.declaredIncome)),
      'presumptive.lines declaredIncome (no firm salary or interest, A-033)',
      true,
    );
  }

  // Financial particulars (portal rules 3, 4, 139). Needed whenever turnover or receipts are reported.
  if (ad.length > 0 || ada.length > 0) {
    mapFinancialParticulars(
      b,
      bp,
      input,
      [...ad, ...ada].map((line) => itemOf(line.itemId)),
    );
  }

  b.amount(
    `${inc}/IncomeFromBusinessProf`,
    sum(lines.map((l) => l.declaredIncome)),
    'presumptive.income',
    true,
  );
}

const FINANCIAL_LIABILITIES = [
  ['PartnerMemberOwnCapital', 'partnerMemberOwnCapital'],
  ['SecuredLoans', 'securedLoans'],
  ['UnSecuredLoans', 'unsecuredLoans'],
  ['Advances', 'advances'],
  ['SundryCreditors', 'sundryCreditors'],
  ['OthrCurrLiab', 'othrCurrLiab'],
] as const;
const FINANCIAL_ASSETS = [
  ['FixedAssets', 'fixedAssets'],
  ['Investments', 'investments'],
  ['Inventories', 'inventories'],
  ['SundryDebtors', 'sundryDebtors'],
  ['BalWithBanks', 'balWithBanks'],
  ['CashInHand', 'cashInHand'],
  ['LoansAndAdvances', 'loansAndAdvances'],
  ['OtherAssets', 'otherAssets'],
] as const;
/** The portal wants these four whenever turnover or receipts are shown (rule 139). */
const FINANCIAL_REQUIRED = ['sundryCreditors', 'inventories', 'sundryDebtors', 'cashInHand'];

/**
 * Financial particulars of the business as on 31 March, from `details.financials` of the first
 * business item that has them. The totals are the sums of the entered lines (rules 3 and 4).
 */
function mapFinancialParticulars(
  b: DraftBuilder,
  bp: string,
  input: TaxCaseInput,
  items: Array<TaxCaseInput['incomeItems'][number] | undefined>,
): void {
  const block = items
    .map((item) => (item?.details as Record<string, unknown> | undefined)?.['financials'])
    .find((value) => typeof value === 'object' && value !== null) as
    Record<string, unknown> | undefined;
  const path = `${bp}/FinanclPartclrOfBusiness`;
  void input;
  const missing = FINANCIAL_REQUIRED.filter((key) => text(block?.[key]) === undefined);
  if (!block || missing.length > 0) {
    b.gap(
      path,
      'NO_SOURCE',
      'income item details.financials',
      `Enter the business's financial particulars as on 31 March (still needed: ${(missing.length > 0 ? missing : FINANCIAL_REQUIRED).join(', ')}); the portal rejects turnover without them (rule 139)`,
    );
    return;
  }
  const value = (key: string): string => text(block[key]) ?? '0.00';
  let liabilities = parseMoney('0');
  for (const [field, key] of FINANCIAL_LIABILITIES) {
    b.amount(`${path}/${field}`, value(key), 'income item details.financials');
    liabilities = liabilities.plus(parseMoney(value(key)).toDecimalPlaces(0, 4));
  }
  b.amount(
    `${path}/TotCapLiabilities`,
    formatDecimal(liabilities),
    'sum of the liability lines',
    true,
  );
  let assets = parseMoney('0');
  for (const [field, key] of FINANCIAL_ASSETS) {
    b.amount(`${path}/${field}`, value(key), 'income item details.financials');
    assets = assets.plus(parseMoney(value(key)).toDecimalPlaces(0, 4));
  }
  b.amount(`${path}/TotalAssets`, formatDecimal(assets), 'sum of the asset lines', true);
}

function payloadNumber(payload: Json, pointer: string): number | undefined {
  const value = pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Json | undefined)?.[key], payload);
  return typeof value === 'number' ? value : undefined;
}

/**
 * The portal rejects a return whose tax chain does not add up exactly (validation rules
 * 25-28, 104-106, 140). The engine rounds the combined tax and cess once (s.288B), so the
 * separately rounded form fields can differ by a few rupees. After the form fields are
 * written, the totals are recomputed from them so every identity holds, and any change
 * from the engine's own figure is recorded on the mapping entry (assumption A-021).
 */
function reconcileToPortalRules(b: DraftBuilder, base: string, taxKey: string): void {
  const tax = `${base}/${taxKey}`;
  const afterRebate = payloadNumber(b.payload, `${tax}/TaxPayableOnRebate`);
  const cess = payloadNumber(b.payload, `${tax}/EducationCess`);
  // ITR-1 carries a total; ITR-4 has only the components (and the late filing fee), which
  // portal rule 54 adds to the net tax.
  const pay = `${tax}/IntrstPay`;
  const components = [
    'IntrstPayUs234A',
    'IntrstPayUs234B',
    'IntrstPayUs234C',
    'LateFilingFee234F',
  ].map((key) => payloadNumber(b.payload, `${pay}/${key}`));
  const providedInterest = payloadNumber(b.payload, `${tax}/TotalIntrstPay`);
  const interestLines =
    providedInterest !== undefined
      ? [toDecimal(providedInterest)]
      : components.every((value) => value !== undefined)
        ? (components as number[]).map(toDecimal)
        : undefined;
  if (afterRebate === undefined || cess === undefined || interestLines === undefined) return;

  if (base.endsWith('ITR4')) {
    const inc = `${base}/IncomeDeductions`;
    const heads = [
      'IncomeFromBusinessProf',
      'IncomeFromSal',
      'TotalIncomeChargeableUnHP',
      'IncomeOthSrc',
    ].map((key) => payloadNumber(b.payload, `${inc}/${key}`));
    if (heads.every((value) => value !== undefined)) {
      const grossTotal = toNumber(portalGrossTotalIncome((heads as number[]).map(toDecimal)));
      for (const key of ['GrossTotIncome', 'GrossTotIncomeIncLTCG112A']) {
        const before = payloadNumber(b.payload, `${inc}/${key}`);
        b.override(
          `${inc}/${key}`,
          grossTotal,
          'sum of the rounded income heads (portal rule 196)',
          before !== undefined && before !== grossTotal
            ? `Tied to the rounded heads; the engine's figure was ${before} (assumption A-021)`
            : undefined,
        );
      }
    }
  }
  const section89 = payloadNumber(b.payload, `${tax}/Section89`) ?? 0;
  const totalPaid = payloadNumber(b.payload, `${base}/TaxPaid/TaxesPaid/TotalTaxesPaid`);
  const chain = portalTaxChain({
    taxAfterRebate: toDecimal(afterRebate),
    cess: toDecimal(cess),
    relief: toDecimal(section89),
    interestLines,
    totalPaid: totalPaid === undefined ? undefined : toDecimal(totalPaid),
  });
  const gross = toNumber(chain.grossTaxLiability);
  const net = toNumber(chain.netTaxLiability);
  const totalWithInterest = toNumber(chain.totalTaxAndInterest);
  const replace = (pointer: string, value: number, source: string): void => {
    const before = payloadNumber(b.payload, pointer);
    b.override(
      pointer,
      value,
      source,
      before !== undefined && before !== value
        ? `Tied to the portal's arithmetic rules; the engine's figure was ${before} (assumption A-021)`
        : undefined,
    );
  };
  replace(`${tax}/GrossTaxLiability`, gross, 'TaxPayableOnRebate + EducationCess (rule 26)');
  replace(`${tax}/NetTaxLiability`, net, 'GrossTaxLiability - Section89 (rule 27)');
  replace(
    `${tax}/TotTaxPlusIntrstPay`,
    totalWithInterest,
    'NetTaxLiability + TotalIntrstPay (rule 140)',
  );
  if (chain.balancePayable !== undefined && chain.refundDue !== undefined) {
    replace(
      `${base}/TaxPaid/BalTaxPayable`,
      toNumber(chain.balancePayable),
      'TotTaxPlusIntrstPay - TotalTaxesPaid (rule 106)',
    );
    replace(
      `${base}/Refund/RefundDue`,
      toNumber(chain.refundDue),
      'TotalTaxesPaid - TotTaxPlusIntrstPay (rule 105)',
    );
  }
}

export function buildItr1Ay2026_27Draft(request: ItrDraftInput): ItrDraftResult {
  return buildDraft(request, 'ITR-1');
}

/**
 * ITR-4 (Sugam) for AY 2026-27: the same personal, salary, house property, Chapter VI-A,
 * tax and refund mapping as ITR-1, plus Schedule BP for presumptive income.
 */
export function buildItr4Ay2026_27Draft(request: ItrDraftInput): ItrDraftResult {
  return buildDraft(request, 'ITR-4');
}

function buildDraft(request: ItrDraftInput, form: SupportedForm): ItrDraftResult {
  const { input, computation } = request;
  const b = new DraftBuilder(request.wholeRupeeRounding === true);
  const isItr4 = form === 'ITR-4';
  const base = isItr4 ? '/ITR/ITR4' : '/ITR/ITR1';
  const formKey = isItr4 ? 'Form_ITR4' : 'Form_ITR1';
  const incomeKey = isItr4 ? 'IncomeDeductions' : 'ITR1_IncomeDeductions';
  const taxKey = isItr4 ? 'TaxComputation' : 'ITR1_TaxComputation';

  // Constants fixed by the pinned schema, not by the case.
  b.set(`${base}/${formKey}/FormName`, form, 'MAPPED_DIRECT', `schema constant (pattern ${form})`);
  b.set(
    `${base}/${formKey}/AssessmentYear`,
    '2026',
    'MAPPED_DIRECT',
    'schema constant (pattern 2026)',
  );
  b.set(
    `${base}/${formKey}/SchemaVer`,
    'Ver1.0',
    'MAPPED_DIRECT',
    'schema constant (pattern Ver1.0)',
  );
  b.set(
    `${base}/${formKey}/FormVer`,
    'Ver1.0',
    'MAPPED_DIRECT',
    'schema constant (pattern Ver1.0)',
  );
  b.set(
    `${base}/${formKey}/Description`,
    isItr4 ? 'FORM ITR-4 SUGAM' : 'FORM ITR-1 SAHAJ',
    'MAPPED_DIRECT',
    'schema constant',
  );
  const software = request.softwareIdentity;
  if (software) {
    const info = `${base}/CreationInfo`;
    b.set(`${info}/SWVersionNo`, software.swVersionNo, 'MAPPED_DIRECT', 'firm software identity');
    b.set(`${info}/SWCreatedBy`, software.swCreatedBy, 'MAPPED_DIRECT', 'firm software identity');
    b.set(
      `${info}/JSONCreatedBy`,
      software.jsonCreatedBy,
      'MAPPED_DIRECT',
      'firm software identity',
    );
    b.set(
      `${info}/JSONCreationDate`,
      software.jsonCreationDate,
      'MAPPED_DIRECT',
      'caller-supplied creation date',
    );
    b.set(
      `${info}/IntermediaryCity`,
      software.intermediaryCity,
      'MAPPED_DIRECT',
      'firm software identity',
    );
    b.set(`${info}/Digest`, '-', 'MAPPED_DIRECT', 'schema allows "-" when no digest is used');
  } else {
    b.gap(
      `${base}/CreationInfo`,
      'NO_SOURCE',
      'software identity',
      'SWCreatedBy / JSONCreatedBy are department-issued software IDs (SW + 8 digits); set TAXSUITE_SW_CREATED_BY once the firm has one',
    );
  }
  mapIdentity(b, base, request.identity);
  if (isItr4) {
    b.set(
      `${base}/PersonalInfo/Status`,
      'I',
      'MAPPED_DERIVED',
      'individual assessee (assumption A-033)',
    );
  }
  const who = request.identity?.identity;
  if (request.identity?.pan && who) {
    const name = [who.firstName, who.middleName, who.surnameOrOrgName].filter(Boolean).join(' ');
    const declaration = `${base}/Verification/Declaration`;
    b.set(
      `${declaration}/AssesseeVerName`,
      name || (request.identity.legalName ?? ''),
      'MAPPED_DERIVED',
      'taxpayer identity',
    );
    b.set(`${declaration}/FatherName`, who.fatherName, 'MAPPED_DERIVED', 'taxpayer identity');
    b.set(`${declaration}/AssesseeVerPAN`, request.identity.pan, 'MAPPED_DERIVED', 'client record');
    b.set(
      `${base}/Verification/Capacity`,
      request.identity.representativeAssessee ? 'R' : 'S',
      'MAPPED_DERIVED',
      'representativeAssessee',
    );
    b.set(
      `${base}/Verification/Place`,
      who.address.cityOrTownOrDistrict,
      'MAPPED_DERIVED',
      'residence city (assumption A-020)',
      'The assessee confirms the declaration and place at verification',
    );
  } else {
    b.gap(
      `${base}/Verification`,
      'NO_SOURCE',
      'verification',
      'Needs the taxpayer identity: name, father name, PAN, capacity and place',
    );
  }

  // Regime election. ITR-1 asks whether the assessee opts out of the new regime; ITR-4 asks
  // about Form 10-IEA, which is the only way a person with business income opts out.
  if (!isItr4) {
    if (computation.selectedRegimeCode === 'OLD') {
      b.set(
        `${base}/FilingStatus/OptOutNewTaxRegime`,
        'Y',
        'MAPPED_DERIVED',
        'selectedRegimeCode=OLD',
      );
    } else if (computation.selectedRegimeCode === 'NEW') {
      b.set(
        `${base}/FilingStatus/OptOutNewTaxRegime`,
        'N',
        'MAPPED_DERIVED',
        'selectedRegimeCode=NEW',
      );
    } else {
      b.gap(`${base}/FilingStatus/OptOutNewTaxRegime`, 'SOURCE_NOT_ASSERTED', 'selectedRegimeCode');
    }
  } else {
    mapItr4Regime(b, base, input, computation.selectedRegimeCode);
  }
  const dueDate = input.facts.find(
    (fact) => fact.factCode === 'ITR_DUE_DATE' && fact.status === 'CONFIRMED',
  )?.value;
  if (typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    b.set(
      `${base}/FilingStatus/ItrFilingDueDate`,
      dueDate,
      'MAPPED_DIRECT',
      'confirmed fact ITR_DUE_DATE',
    );
  } else {
    b.gap(
      `${base}/FilingStatus/ItrFilingDueDate`,
      'NO_SOURCE',
      'facts',
      'No confirmed ITR_DUE_DATE fact',
    );
  }
  const filingDate = input.facts.find(
    (fact) => fact.factCode === 'ITR_FILING_DATE' && fact.status === 'CONFIRMED',
  )?.value;
  const purpose = input.case?.purpose;
  const validDue = typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
  const validFiling = typeof filingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(filingDate);
  if (purpose === 'REVISED') {
    b.set(
      `${base}/FilingStatus/ReturnFileSec`,
      17,
      'MAPPED_DERIVED',
      'case purpose REVISED (139(5))',
    );
  } else if (purpose === 'ORIGINAL' && validDue && validFiling) {
    b.set(
      `${base}/FilingStatus/ReturnFileSec`,
      filingDate <= dueDate ? 11 : 12,
      'MAPPED_DERIVED',
      'ITR_FILING_DATE against ITR_DUE_DATE (139(1) / 139(4))',
    );
  } else {
    b.gap(
      `${base}/FilingStatus/ReturnFileSec`,
      'NO_SOURCE',
      'case purpose and filing facts',
      'Needs an ORIGINAL or REVISED case with confirmed ITR_DUE_DATE and ITR_FILING_DATE facts',
    );
  }

  // Income and deductions.
  const inc = `${base}/${incomeKey}`;
  if (!isItr4 && computation.incomeByHead['BUSINESS_PROFESSION'] !== undefined) {
    b.gap(
      `${base}`,
      'NO_SOURCE',
      'income head BUSINESS_PROFESSION',
      'Business or professional income cannot be reported in ITR-1; this return needs ITR-4',
    );
  }
  if (isItr4) mapScheduleBp(b, base, inc, input, computation);
  b.amount(`${inc}/GrossSalary`, traceAmount(computation, 'SALARY.GROSS'), 'trace SALARY.GROSS');
  // On a statutory FINAL run the engine omits a head with no income items; the form wants 0.
  const finalStatutory = !request.engineeringRelease && computation.computationMode === 'FINAL';
  b.amount(
    `${inc}/IncomeFromSal`,
    computation.incomeByHead.SALARY ?? (finalStatutory ? '0.00' : undefined),
    'incomeByHead.SALARY',
  );
  b.amount(
    `${inc}/IncomeOthSrc`,
    computation.incomeByHead.OTHER_SOURCES ?? (finalStatutory ? '0.00' : undefined),
    'incomeByHead.OTHER_SOURCES (a head with no items is 0 on a statutory FINAL run)',
  );
  b.amount(`${inc}/GrossTotIncome`, computation.grossTotalIncome, 'grossTotalIncome');
  b.amount(
    `${inc}/DeductUndChapVIA/TotalChapVIADeductions`,
    computation.deductionsAllowed,
    'deductionsAllowed',
  );
  b.amount(`${inc}/TotalIncome`, computation.totalIncome, 'totalIncome');
  const detail = computation.selectedRegimeDetail;
  if (detail) {
    const standard = parseMoney(detail.standardDeduction);
    const professional = parseMoney(detail.professionalTax);
    b.amount(
      `${inc}/DeductionUs16ia`,
      formatDecimal(standard),
      'selectedRegimeDetail.standardDeduction',
    );
    b.amount(
      `${inc}/ProfessionalTaxUs16iii`,
      formatDecimal(professional),
      'selectedRegimeDetail.professionalTax',
    );
    b.amount(
      `${inc}/DeductionUs16`,
      formatDecimal(standard.plus(professional)),
      'selectedRegimeDetail standard deduction + professional tax',
      true,
    );
    b.amount(
      `${inc}/Salary`,
      detail.salaryGross,
      'selectedRegimeDetail.salaryGross (all treated as s.17(1) salary, A-020)',
      true,
    );
    b.set(`${inc}/PerquisitesValue`, 0, 'MAPPED_DERIVED', 'perquisites are not modelled (A-020)');
    b.set(
      `${inc}/ProfitsInSalary`,
      0,
      'MAPPED_DERIVED',
      'profits in lieu of salary are not modelled (A-020)',
    );
    b.amount(
      `${inc}/NetSalary`,
      detail.salaryGross,
      'selectedRegimeDetail.salaryGross (section 10 exemptions are record-only)',
      true,
    );
    b.amount(
      `${inc}/GrossTotIncomeIncLTCG112A`,
      computation.grossTotalIncome,
      'grossTotalIncome (no capital gains in the engine, A-020)',
      true,
    );

    const sections: Array<[string, string]> = [
      ['80C', 'Section80C'],
      ['80CCD2', 'Section80CCDEmployer'],
      ['80D', 'Section80D'],
      ['80TTA', 'Section80TTA'],
    ];
    const everySection = [
      'Section80C',
      'Section80CCC',
      'Section80CCDEmployeeOrSE',
      'Section80CCD1B',
      'Section80CCDEmployer',
      'Section80D',
      'Section80DD',
      'Section80DDB',
      'Section80E',
      'Section80EE',
      'Section80EEA',
      'Section80EEB',
      'Section80G',
      'Section80GG',
      'Section80GGA',
      'Section80GGC',
      'Section80U',
      'Section80TTA',
      'Section80TTB',
      'AnyOthSec80CCH',
    ];
    const allowedBySection = new Map<string, string>();
    const claimedBySection = new Map<string, string>();
    for (const [code, field] of sections) {
      allowedBySection.set(field, detail.deductionsAllowedByCode[code] ?? '0.00');
      claimedBySection.set(field, detail.deductionsClaimedByCode[code] ?? '0.00');
    }
    let claimedTotal = parseMoney('0');
    for (const field of everySection) {
      if (isItr4 && field === 'Section80GGA') continue; // ITR-4 has no 80GGA
      const allowed = allowedBySection.get(field) ?? '0.00';
      const claimed = claimedBySection.get(field) ?? '0.00';
      claimedTotal = claimedTotal.plus(parseMoney(claimed));
      b.amount(`${inc}/DeductUndChapVIA/${field}`, allowed, `deductionsAllowedByCode (${field})`);
      b.amount(
        `${inc}/UsrDeductUndChapVIA/${field}`,
        claimed,
        `deductionsClaimedByCode (${field})`,
      );
    }
    b.amount(
      `${inc}/UsrDeductUndChapVIA/TotalChapVIADeductions`,
      formatDecimal(claimedTotal),
      'sum of claimed amounts for the modelled provisions',
      true,
    );
    // Runs stored before house property existed carry no such block; they had none.
    if (detail.houseProperty) mapHouseProperty(b, inc, input, detail.houseProperty);
    else
      b.set(`${inc}/TotalIncomeChargeableUnHP`, 0, 'MAPPED_DERIVED', 'run predates house property');
  } else {
    b.gap(
      `${inc}/DeductionUs16`,
      'SOURCE_NOT_ASSERTED',
      'selectedRegimeDetail',
      'This run predates selectedRegimeDetail; re-run the computation',
    );
    b.gap(
      `${inc}/DeductUndChapVIA`,
      'NO_SOURCE',
      'per-section allowed amounts',
      'This run predates selectedRegimeDetail; re-run the computation',
    );
  }

  // Tax computation.
  const tax = `${base}/${taxKey}`;
  b.amount(`${tax}/Rebate87A`, computation.rebate, 'rebate');
  b.amount(`${tax}/EducationCess`, computation.cess, 'cess');
  b.amount(
    `${tax}/TotalTaxPayable`,
    formatDecimal(
      parseMoney(computation.normalRateTax).plus(parseMoney(computation.specialRateTax)),
    ),
    'normalRateTax + specialRateTax',
    true,
  );
  if (computation.grossTaxLiability !== undefined && computation.interest.status === 'COMPUTED') {
    // The engine figure includes interest; the form field excludes it.
    b.amount(
      `${tax}/GrossTaxLiability`,
      formatDecimal(
        parseMoney(computation.grossTaxLiability).minus(
          parseMoney(computation.interest.total ?? '0'),
        ),
      ),
      'grossTaxLiability less interest total',
      true,
    );
  } else {
    b.gap(
      `${tax}/GrossTaxLiability`,
      'SOURCE_NOT_ASSERTED',
      'grossTaxLiability',
      'The engine figure includes interest; without a computed interest total the form figure cannot be separated',
    );
  }
  const afterRebate = parseMoney(computation.normalRateTax)
    .plus(parseMoney(computation.specialRateTax))
    .minus(parseMoney(computation.rebate));
  b.amount(
    `${tax}/TaxPayableOnRebate`,
    formatDecimal(afterRebate.lessThan(parseMoney('0')) ? parseMoney('0') : afterRebate),
    'normalRateTax + specialRateTax - rebate',
    true,
  );
  b.set(
    `${tax}/Section89`,
    0,
    'MAPPED_DERIVED',
    'relief under section 89 is not modelled',
    'Written as 0: arrears relief is not modelled (assumption A-019)',
  );
  if (computation.interest.status === 'COMPUTED') {
    // Component codes are defined by the rule release; match on the cited provision.
    for (const [provision, field] of [
      ['234A', 'IntrstPayUs234A'],
      ['234B', 'IntrstPayUs234B'],
      ['234C', 'IntrstPayUs234C'],
    ] as const) {
      const component = computation.interest.components.find((item) =>
        item.legalProvision?.includes(provision),
      );
      b.amount(
        `${tax}/IntrstPay/${field}`,
        component?.amount,
        `interest component citing ${provision}`,
      );
    }
  } else {
    b.gap(
      `${tax}/IntrstPay`,
      'SOURCE_NOT_ASSERTED',
      'interest',
      `Interest status is ${computation.interest.status}; a missing interest amount is never written as zero`,
    );
  }

  if (computation.interest.status === 'COMPUTED' && computation.grossTaxLiability !== undefined) {
    const interestTotal = parseMoney(computation.interest.total ?? '0');
    const grossBeforeInterest = parseMoney(computation.grossTaxLiability).minus(interestTotal);
    b.amount(
      `${tax}/NetTaxLiability`,
      formatDecimal(grossBeforeInterest),
      'grossTaxLiability less interest, less section 89 relief (0)',
      true,
    );
    if (!isItr4) {
      b.amount(`${tax}/TotalIntrstPay`, formatDecimal(interestTotal), 'interest.total', true);
    }
    b.amount(
      `${tax}/TotTaxPlusIntrstPay`,
      computation.grossTaxLiability,
      'grossTaxLiability (includes interest)',
      true,
    );
  } else {
    for (const field of isItr4
      ? ['NetTaxLiability', 'TotTaxPlusIntrstPay']
      : ['NetTaxLiability', 'TotalIntrstPay', 'TotTaxPlusIntrstPay']) {
      b.gap(`${tax}/${field}`, 'SOURCE_NOT_ASSERTED', 'interest', 'Needs fully computed interest');
    }
  }
  const lateFeeEvidence =
    typeof dueDate === 'string' &&
    typeof filingDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(dueDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(filingDate);
  // The engine computes the s.234F fee from the released instruction; use it when present.
  const feeComponent = computation.interest.components.find((item) =>
    item.legalProvision?.includes('234F'),
  );
  if (feeComponent?.amount !== undefined) {
    b.amount(
      `${tax}/IntrstPay/LateFilingFee234F`,
      feeComponent.amount,
      'interest component citing 234F',
    );
  } else if (lateFeeEvidence && filingDate <= dueDate) {
    b.set(
      `${tax}/IntrstPay/LateFilingFee234F`,
      0,
      'MAPPED_DERIVED',
      'filed on or before the due date, so no s.234F fee',
    );
  } else {
    b.gap(
      `${tax}/IntrstPay/LateFilingFee234F`,
      'NO_SOURCE',
      'facts',
      'The s.234F fee for a late return is not computed (assumption A-020)',
    );
  }

  // Taxes paid, only when every credit is one of the four ITR-1 heads and the
  // per-head totals agree with what the engine applied.
  const paid = `${base}/TaxPaid/TaxesPaid`;
  const totals = new Map<string, ReturnType<typeof parseMoney>>();
  let unsupportedCredit = false;
  for (const credit of input.credits) {
    const field = TAX_PAID_TYPES[credit.creditType as keyof typeof TAX_PAID_TYPES];
    if (!field) {
      unsupportedCredit = true;
      continue;
    }
    totals.set(
      field,
      (totals.get(field) ?? parseMoney('0')).plus(parseMoney(credit.amountClaimed)),
    );
  }
  const allowed = computation.taxCreditsAllowed;
  if (unsupportedCredit || allowed === undefined) {
    b.gap(
      paid,
      'SOURCE_NOT_ASSERTED',
      'credits',
      unsupportedCredit
        ? 'A credit type has no ITR-1 head'
        : 'The engine did not assert credits allowed',
    );
  } else {
    let sum = parseMoney('0');
    for (const field of Object.values(TAX_PAID_TYPES)) {
      const amount = totals.get(field) ?? parseMoney('0');
      sum = sum.plus(amount);
      b.amount(`${paid}/${field}`, formatDecimal(amount), `sum of ${field} credits claimed`, true);
    }
    if (formatDecimal(sum) !== allowed) {
      b.gap(
        `${paid}/TotalTaxesPaid`,
        'SOURCE_NOT_ASSERTED',
        'credits',
        `Claimed ${formatDecimal(sum)} differs from allowed ${allowed}; the difference is for the reviewer`,
      );
    } else {
      b.amount(`${paid}/TotalTaxesPaid`, allowed, 'taxCreditsAllowed');
    }
  }

  // Payable or refund.
  if (computation.netPayableOrRefund === undefined) {
    b.gap(
      `${base}/TaxPaid/BalTaxPayable`,
      'SOURCE_NOT_ASSERTED',
      'netPayableOrRefund',
      'Not asserted while interest is unverified',
    );
    b.gap(
      `${base}/Refund/RefundDue`,
      'SOURCE_NOT_ASSERTED',
      'netPayableOrRefund',
      'Not asserted while interest is unverified',
    );
  } else {
    const net = parseMoney(computation.netPayableOrRefund);
    const zero = parseMoney('0');
    b.amount(
      `${base}/TaxPaid/BalTaxPayable`,
      formatDecimal(net.greaterThan(zero) ? net : zero),
      'netPayableOrRefund (positive part)',
      true,
    );
    b.amount(
      `${base}/Refund/RefundDue`,
      formatDecimal(net.lessThan(zero) ? net.negated() : zero),
      'netPayableOrRefund (negative part, sign reversed)',
      true,
    );
  }

  if (request.wholeRupeeRounding === true) reconcileToPortalRules(b, base, taxKey);

  return {
    adapterVersion: ITR1_AY2026_27_ADAPTER_VERSION,
    formCode: form,
    assessmentYear: '2026-27',
    payload: b.payload,
    mapping: b.mapping,
    engineeringOnly: request.engineeringRelease || computation.computationMode === 'PREVIEW',
  };
}

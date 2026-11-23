import type { components } from '@taxsuite/api-client';

export type IdentityDocument = components['schemas']['TaxpayerIdentityDocument'];

/**
 * ITR state codes, copied from the description of `StateCode` in the pinned
 * ITR-1 schema V1.1 (ITR-1_2026_Main_V1.1.json). A test compares this list with
 * the schema file so it cannot drift silently.
 */
export const ITR_STATE_CODES: ReadonlyArray<readonly [code: string, name: string]> = [
  ['01', 'Andaman and Nicobar Islands'],
  ['02', 'Andhra Pradesh'],
  ['03', 'Arunachal Pradesh'],
  ['04', 'Assam'],
  ['05', 'Bihar'],
  ['06', 'Chandigarh'],
  ['07', 'Dadra and Nagar Haveli'],
  ['08', 'Daman and Diu'],
  ['09', 'Delhi'],
  ['10', 'Goa'],
  ['11', 'Gujarat'],
  ['12', 'Haryana'],
  ['13', 'Himachal Pradesh'],
  ['14', 'Jammu and Kashmir'],
  ['15', 'Karnataka'],
  ['16', 'Kerala'],
  ['17', 'Lakshadweep'],
  ['18', 'Madhya Pradesh'],
  ['19', 'Maharashtra'],
  ['20', 'Manipur'],
  ['21', 'Meghalaya'],
  ['22', 'Mizoram'],
  ['23', 'Nagaland'],
  ['24', 'Odisha'],
  ['25', 'Puducherry'],
  ['26', 'Punjab'],
  ['27', 'Rajasthan'],
  ['28', 'Sikkim'],
  ['29', 'Tamil Nadu'],
  ['30', 'Tripura'],
  ['31', 'Uttar Pradesh'],
  ['32', 'West Bengal'],
  ['33', 'Chhattisgarh'],
  ['34', 'Uttarakhand'],
  ['35', 'Jharkhand'],
  ['36', 'Telangana'],
  ['37', 'Ladakh'],
  ['99', 'Foreign'],
];

export const EMPLOYER_CATEGORY_LABELS: ReadonlyArray<readonly [code: string, label: string]> = [
  ['NA', 'Not applicable'],
  ['CGOV', 'Central Government'],
  ['SGOV', 'State Government'],
  ['PSU', 'Public sector unit'],
  ['PE', 'Pensioner - Central Government'],
  ['PESG', 'Pensioner - State Government'],
  ['PEPS', 'Pensioner - public sector unit'],
  ['PEO', 'Pensioner - others'],
  ['OTH', 'Others'],
];

export const ACCOUNT_TYPES = ['SB', 'CA', 'CC', 'OD', 'NRO', 'OTH'] as const;

export interface BankRow {
  ifscCode: string;
  bankName: string;
  accountNo: string;
  accountType: string;
  useForRefund: boolean;
}

/** Every field is text so a half-typed form is representable. */
export interface IdentityForm {
  firstName: string;
  middleName: string;
  surnameOrOrgName: string;
  dateOfBirth: string;
  fatherName: string;
  employerCategory: string;
  residenceNo: string;
  residenceName: string;
  roadOrStreet: string;
  localityOrArea: string;
  cityOrTownOrDistrict: string;
  stateCode: string;
  countryCode: string;
  pinCode: string;
  mobileCountryCode: string;
  bankAccounts: BankRow[];
}

export function emptyBankRow(): BankRow {
  return { ifscCode: '', bankName: '', accountNo: '', accountType: 'SB', useForRefund: false };
}

export function emptyIdentityForm(): IdentityForm {
  return {
    firstName: '',
    middleName: '',
    surnameOrOrgName: '',
    dateOfBirth: '',
    fatherName: '',
    employerCategory: 'NA',
    residenceNo: '',
    residenceName: '',
    roadOrStreet: '',
    localityOrArea: '',
    cityOrTownOrDistrict: '',
    stateCode: '',
    countryCode: '91',
    pinCode: '',
    mobileCountryCode: '91',
    bankAccounts: [],
  };
}

export function formFromIdentity(identity: IdentityDocument | null): IdentityForm {
  if (!identity) return emptyIdentityForm();
  const { address } = identity;
  return {
    firstName: identity.firstName ?? '',
    middleName: identity.middleName ?? '',
    surnameOrOrgName: identity.surnameOrOrgName ?? '',
    dateOfBirth: identity.dateOfBirth,
    fatherName: identity.fatherName,
    employerCategory: identity.employerCategory,
    residenceNo: address.residenceNo,
    residenceName: address.residenceName ?? '',
    roadOrStreet: address.roadOrStreet ?? '',
    localityOrArea: address.localityOrArea,
    cityOrTownOrDistrict: address.cityOrTownOrDistrict,
    stateCode: address.stateCode,
    countryCode: address.countryCode,
    pinCode: address.pinCode,
    mobileCountryCode: identity.mobileCountryCode,
    bankAccounts: identity.bankAccounts.map((account) => ({ ...account })),
  };
}

function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/** Builds the PUT body. Blank optional fields are omitted; blank bank rows are dropped. */
export function identityPayload(form: IdentityForm): Record<string, unknown> {
  const banks = form.bankAccounts.filter((row) =>
    [row.ifscCode, row.bankName, row.accountNo].some((value) => value.trim().length > 0),
  );
  return {
    ...(optional(form.firstName) ? { firstName: optional(form.firstName) } : {}),
    ...(optional(form.middleName) ? { middleName: optional(form.middleName) } : {}),
    ...(optional(form.surnameOrOrgName)
      ? { surnameOrOrgName: optional(form.surnameOrOrgName) }
      : {}),
    dateOfBirth: form.dateOfBirth.trim(),
    fatherName: form.fatherName.trim(),
    employerCategory: form.employerCategory,
    address: {
      residenceNo: form.residenceNo.trim(),
      ...(optional(form.residenceName) ? { residenceName: optional(form.residenceName) } : {}),
      ...(optional(form.roadOrStreet) ? { roadOrStreet: optional(form.roadOrStreet) } : {}),
      localityOrArea: form.localityOrArea.trim(),
      cityOrTownOrDistrict: form.cityOrTownOrDistrict.trim(),
      stateCode: form.stateCode,
      countryCode: form.countryCode.trim(),
      pinCode: form.pinCode.trim(),
    },
    mobileCountryCode: form.mobileCountryCode.trim(),
    bankAccounts: banks.map((row) => ({
      ifscCode: row.ifscCode.trim().toUpperCase(),
      bankName: row.bankName.trim(),
      accountNo: row.accountNo.trim(),
      accountType: row.accountType,
      useForRefund: row.useForRefund,
    })),
  };
}

/** Message list from a problem+json body, preferring the per-field errors. */
export function problemMessages(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) return [];
  const record = body as {
    detail?: unknown;
    fieldErrors?: Array<{ path?: unknown; message?: unknown }>;
  };
  const fields = (record.fieldErrors ?? [])
    .map((error) => {
      const message = typeof error.message === 'string' ? error.message : null;
      return message ? message : null;
    })
    .filter((message): message is string => message !== null);
  if (fields.length > 0) return fields;
  return typeof record.detail === 'string' ? [record.detail] : [];
}

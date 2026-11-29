import type { UUID } from '@taxsuite/domain';
import type { SensitiveFieldProtector } from '@taxsuite/security';
import { AUDIT_ACTIONS, type AuditLog } from './audit-log';
import type { ClientRepository } from './clients';
import { ServiceError, type ActorContext } from './errors';

/**
 * Return-preparation identity for one client: the values an ITR-1 needs that
 * the client row does not hold. The whole document is stored encrypted
 * (migration 011). PAN, email and mobile stay on the client row.
 *
 * Code lists (state, country, employer category, account type) are checked for
 * shape only. The pinned official schema is the authority on allowed values and
 * rejects an unknown code at validation time; this service never invents one.
 */
export const EMPLOYER_CATEGORIES = [
  'CGOV',
  'SGOV',
  'PSU',
  'PE',
  'PESG',
  'PEPS',
  'PEO',
  'OTH',
  'NA',
] as const;
export type EmployerCategory = (typeof EMPLOYER_CATEGORIES)[number];

export const BANK_ACCOUNT_TYPES = ['SB', 'CA', 'CC', 'OD', 'NRO', 'OTH'] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export interface IdentityAddress {
  residenceNo: string;
  residenceName?: string;
  roadOrStreet?: string;
  localityOrArea: string;
  cityOrTownOrDistrict: string;
  /** Two-digit ITR state code, for example "29". */
  stateCode: string;
  /** Numeric ITR country code; India is "91". */
  countryCode: string;
  pinCode: string;
}

export interface IdentityBankAccount {
  ifscCode: string;
  bankName: string;
  accountNo: string;
  accountType: BankAccountType;
  useForRefund: boolean;
}

export interface TaxpayerIdentityDocument {
  firstName?: string;
  middleName?: string;
  /** Surname, or the full organisation name. Falls back to the client legal name when empty. */
  surnameOrOrgName?: string;
  /** ISO date, YYYY-MM-DD. */
  dateOfBirth: string;
  fatherName: string;
  employerCategory: EmployerCategory;
  address: IdentityAddress;
  /** Numeric dialling code without "+", for example "91". */
  mobileCountryCode: string;
  bankAccounts: IdentityBankAccount[];
}

export interface TaxpayerIdentityRecord {
  clientId: UUID;
  ciphertext: string;
  keyId: string;
  /** Full-precision updated_at, used as the ETag. */
  updatedAtToken: string;
}

/** Persistence port. Implementations must scope every statement to `firmId`. */
export interface TaxpayerIdentityRepository {
  find(firmId: UUID, clientId: UUID): Promise<TaxpayerIdentityRecord | null>;
  /** Fails with CONFLICT when a row already exists. */
  insert(input: {
    firmId: UUID;
    clientId: UUID;
    ciphertext: string;
    keyId: string;
    updatedBy: UUID;
  }): Promise<TaxpayerIdentityRecord>;
  /** Returns null when no row matched the client or the expected token. */
  update(input: {
    firmId: UUID;
    clientId: UUID;
    ciphertext: string;
    keyId: string;
    updatedBy: UUID;
    expectedUpdatedAtToken: string;
  }): Promise<TaxpayerIdentityRecord | null>;
}

export interface TaxpayerIdentityView {
  clientId: UUID;
  recorded: boolean;
  identity: TaxpayerIdentityDocument | null;
  etag: string;
}

export const TAXPAYER_IDENTITY_UNRECORDED_ETAG = 'unrecorded';

/** Values a return draft needs, already decrypted. Held in memory only. */
export interface ResolvedReturnIdentity {
  pan: string | null;
  legalName: string | null;
  displayName: string;
  email: string | null;
  mobile: string | null;
  representativeAssessee: boolean;
  identity: TaxpayerIdentityDocument | null;
}

function invalid(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', `Invalid ${path}`, [
    { path, code: 'INVALID_VALUE', message },
  ]);
}

function text(value: unknown, path: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null) {
    if (required) invalid(path, `${path.slice(1)} is required`);
    return undefined;
  }
  if (typeof value !== 'string') invalid(path, `${path.slice(1)} must be text`);
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    if (required) invalid(path, `${path.slice(1)} is required`);
    return undefined;
  }
  if (trimmed.length > max) invalid(path, `${path.slice(1)} must be at most ${max} characters`);
  return trimmed;
}

function pattern(
  value: unknown,
  path: string,
  regex: RegExp,
  message: string,
  required = true,
): string | undefined {
  const found = text(value, path, 100, required);
  if (found === undefined) return undefined;
  if (!regex.test(found)) invalid(path, message);
  return found;
}

function isRealDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(path, `${path.slice(1)} must be an object`);
  }
  return value as Record<string, unknown>;
}

/** Validates and normalises untrusted input; unknown keys are rejected, not stored. */
export function validateIdentityDocument(input: unknown): TaxpayerIdentityDocument {
  const raw = object(input, '/identity');
  const allowed = new Set([
    'firstName',
    'middleName',
    'surnameOrOrgName',
    'dateOfBirth',
    'fatherName',
    'employerCategory',
    'address',
    'mobileCountryCode',
    'bankAccounts',
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) invalid(`/identity/${key}`, `${key} is not a recognised field`);
  }

  const dateOfBirth = pattern(
    raw.dateOfBirth,
    '/dateOfBirth',
    /^\d{4}-\d{2}-\d{2}$/,
    'dateOfBirth must be YYYY-MM-DD',
  ) as string;
  if (!isRealDate(dateOfBirth)) invalid('/dateOfBirth', 'dateOfBirth is not a real date');
  if (dateOfBirth > new Date().toISOString().slice(0, 10)) {
    invalid('/dateOfBirth', 'dateOfBirth cannot be in the future');
  }

  const employerCategory = text(raw.employerCategory, '/employerCategory', 10, true) as string;
  if (!(EMPLOYER_CATEGORIES as readonly string[]).includes(employerCategory)) {
    invalid(
      '/employerCategory',
      `employerCategory must be one of ${EMPLOYER_CATEGORIES.join(', ')}`,
    );
  }

  const addressRaw = object(raw.address, '/address');
  const address: IdentityAddress = {
    residenceNo: text(addressRaw.residenceNo, '/address/residenceNo', 50, true) as string,
    ...optional(
      'residenceName',
      text(addressRaw.residenceName, '/address/residenceName', 50, false),
    ),
    ...optional('roadOrStreet', text(addressRaw.roadOrStreet, '/address/roadOrStreet', 50, false)),
    localityOrArea: text(addressRaw.localityOrArea, '/address/localityOrArea', 50, true) as string,
    cityOrTownOrDistrict: text(
      addressRaw.cityOrTownOrDistrict,
      '/address/cityOrTownOrDistrict',
      50,
      true,
    ) as string,
    stateCode: pattern(
      addressRaw.stateCode,
      '/address/stateCode',
      /^\d{2}$/,
      'stateCode must be two digits',
    ) as string,
    countryCode: pattern(
      addressRaw.countryCode,
      '/address/countryCode',
      /^\d{1,4}$/,
      'countryCode must be the numeric ITR country code',
    ) as string,
    pinCode: pattern(
      addressRaw.pinCode,
      '/address/pinCode',
      /^[1-9]\d{5}$/,
      'pinCode must be six digits and not start with 0',
    ) as string,
  };

  const bankRaw = raw.bankAccounts ?? [];
  if (!Array.isArray(bankRaw)) invalid('/bankAccounts', 'bankAccounts must be a list');
  if (bankRaw.length > 5) invalid('/bankAccounts', 'at most 5 bank accounts can be recorded');
  const bankAccounts = bankRaw.map((entry, index): IdentityBankAccount => {
    const base = `/bankAccounts/${index}`;
    const account = object(entry, base);
    const accountType = text(account.accountType, `${base}/accountType`, 5, true) as string;
    if (!(BANK_ACCOUNT_TYPES as readonly string[]).includes(accountType)) {
      invalid(`${base}/accountType`, `accountType must be one of ${BANK_ACCOUNT_TYPES.join(', ')}`);
    }
    if (typeof account.useForRefund !== 'boolean') {
      invalid(`${base}/useForRefund`, 'useForRefund must be true or false');
    }
    return {
      ifscCode: (
        pattern(
          account.ifscCode,
          `${base}/ifscCode`,
          /^[A-Za-z]{4}0[A-Za-z0-9]{6}$/,
          'ifscCode must look like ABCD0123456',
        ) as string
      ).toUpperCase(),
      bankName: text(account.bankName, `${base}/bankName`, 125, true) as string,
      accountNo: pattern(
        account.accountNo,
        `${base}/accountNo`,
        /^[A-Za-z0-9][A-Za-z0-9/-]{0,19}$/,
        'accountNo must be 1-20 letters, digits, / or -',
      ) as string,
      accountType: accountType as BankAccountType,
      useForRefund: account.useForRefund as boolean,
    };
  });
  if (bankAccounts.filter((account) => account.useForRefund).length > 1) {
    invalid('/bankAccounts', 'at most one account can be marked for refund');
  }

  return {
    ...optional('firstName', text(raw.firstName, '/firstName', 25, false)),
    ...optional('middleName', text(raw.middleName, '/middleName', 25, false)),
    ...optional('surnameOrOrgName', text(raw.surnameOrOrgName, '/surnameOrOrgName', 75, false)),
    dateOfBirth,
    fatherName: text(raw.fatherName, '/fatherName', 125, true) as string,
    employerCategory: employerCategory as EmployerCategory,
    address,
    mobileCountryCode: pattern(
      raw.mobileCountryCode ?? '91',
      '/mobileCountryCode',
      /^\d{1,5}$/,
      'mobileCountryCode must be 1-5 digits without +',
    ) as string,
    bankAccounts,
  };
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}

function normalizeEtag(value: string): string {
  return value.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
}

export class TaxpayerIdentityService {
  constructor(
    private readonly repository: TaxpayerIdentityRepository,
    private readonly clients: ClientRepository,
    private readonly protector: SensitiveFieldProtector,
    private readonly audit: AuditLog,
  ) {}

  private decrypt(ciphertext: string): TaxpayerIdentityDocument {
    return JSON.parse(this.protector.reveal(ciphertext)) as TaxpayerIdentityDocument;
  }

  async get(actor: ActorContext, clientId: UUID): Promise<TaxpayerIdentityView> {
    const record = await this.repository.find(actor.firmId, clientId);
    if (record) {
      const identity = this.decrypt(record.ciphertext);
      await this.audit.record({
        firmId: actor.firmId,
        actorId: actor.userId,
        entityType: 'taxpayer_identity',
        entityId: clientId,
        actionCode: AUDIT_ACTIONS.IDENTITY_REVEALED,
        reason: 'IDENTITY_PAGE',
        after: { keyId: record.keyId },
      });
      return { clientId, recorded: true, identity, etag: record.updatedAtToken };
    }
    if (!(await this.clients.findById(actor.firmId, clientId))) {
      throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
    }
    return { clientId, recorded: false, identity: null, etag: TAXPAYER_IDENTITY_UNRECORDED_ETAG };
  }

  async put(
    actor: ActorContext,
    clientId: UUID,
    input: unknown,
    ifMatch: string,
  ): Promise<TaxpayerIdentityView> {
    const document = validateIdentityDocument(input);
    const protectedValue = this.protector.protect(JSON.stringify(document));
    const existing = await this.repository.find(actor.firmId, clientId);
    const expected = normalizeEtag(ifMatch);

    if (!existing) {
      if (!(await this.clients.findById(actor.firmId, clientId))) {
        throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
      }
      if (expected !== '*' && expected !== TAXPAYER_IDENTITY_UNRECORDED_ETAG) {
        throw new ServiceError(
          'PRECONDITION_FAILED',
          'The identity was not found at that version; reload and try again',
        );
      }
      const created = await this.repository.insert({
        firmId: actor.firmId,
        clientId,
        ciphertext: protectedValue.ciphertext,
        keyId: this.protector.keyId,
        updatedBy: actor.userId,
      });
      return { clientId, recorded: true, identity: document, etag: created.updatedAtToken };
    }

    if (expected === '*' || expected === TAXPAYER_IDENTITY_UNRECORDED_ETAG) {
      throw new ServiceError(
        'CONFLICT',
        'An identity is already recorded; send its ETag in If-Match',
      );
    }
    const updated = await this.repository.update({
      firmId: actor.firmId,
      clientId,
      ciphertext: protectedValue.ciphertext,
      keyId: this.protector.keyId,
      updatedBy: actor.userId,
      expectedUpdatedAtToken: expected,
    });
    if (!updated) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'The identity changed since it was loaded; reload and try again',
      );
    }
    return { clientId, recorded: true, identity: document, etag: updated.updatedAtToken };
  }

  /**
   * Decrypts everything a return draft needs, in memory only. The caller must
   * already have checked that the principal may see identity data; nothing here
   * returns a value to a browser except inside an approved payload.
   */
  async resolveForReturn(
    actor: ActorContext,
    clientId: UUID,
    representativeAssessee: boolean,
    context: {
      purpose: 'RETURN_DRAFT' | 'RETURN_FREEZE' | 'PORTAL_ARTIFACT_DECRYPTION';
      caseId: UUID;
    },
  ): Promise<ResolvedReturnIdentity> {
    const client = await this.clients.findById(actor.firmId, clientId);
    if (!client) throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
    const record = await this.repository.find(actor.firmId, clientId);
    // The decrypt is recorded before any value leaves this method. Only the
    // fact that PAN and identity were read is logged, never a value.
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId: context.caseId,
      entityType: 'taxpayer_identity',
      entityId: clientId,
      actionCode: AUDIT_ACTIONS.IDENTITY_REVEALED,
      reason: context.purpose,
      after: {
        panRead: client.panCiphertext !== null,
        identityRead: record !== null,
        keyId: record?.keyId ?? null,
      },
    });
    return {
      pan: client.panCiphertext ? this.protector.reveal(client.panCiphertext) : null,
      legalName: client.legalName,
      displayName: client.displayName,
      email: client.emailCiphertext ? this.protector.reveal(client.emailCiphertext) : null,
      mobile: client.mobileCiphertext ? this.protector.reveal(client.mobileCiphertext) : null,
      representativeAssessee,
      identity: record ? this.decrypt(record.ciphertext) : null,
    };
  }
}

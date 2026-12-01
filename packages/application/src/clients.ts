import type { TaxpayerKind, UUID } from '@taxsuite/domain';
import {
  FieldProtectionError,
  type ProtectedField,
  type SensitiveFieldProtector,
} from '@taxsuite/security';
import { ServiceError, type ActorContext } from './errors';

export interface ClientRecord {
  id: UUID;
  firmId: UUID;
  clientKind: TaxpayerKind;
  displayName: string;
  legalName: string | null;
  panCiphertext: string | null;
  panFingerprint: string | null;
  panLast4: string | null;
  emailCiphertext: string | null;
  mobileCiphertext: string | null;
  address: Record<string, unknown>;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** Full-precision database representation used as the ETag. */
  updatedAtToken: string;
}

export interface NewClientRecord {
  firmId: UUID;
  clientKind: TaxpayerKind;
  displayName: string;
  legalName: string | null;
  pan: ProtectedField | null;
  emailCiphertext: string | null;
  mobileCiphertext: string | null;
  address: Record<string, unknown>;
  notes: string | null;
  createdBy: UUID;
}

export interface ClientPatchRecord {
  displayName?: string;
  legalName?: string;
  emailCiphertext?: string;
  mobileCiphertext?: string;
  address?: Record<string, unknown>;
  notes?: string;
}

export interface ClientListQuery {
  search?: string;
  /** Exact match on the keyed PAN fingerprint; used to link an imported notice to its client. */
  panFingerprint?: string;
  cursor?: string;
  limit: number;
}

export interface ClientPage {
  rows: ClientRecord[];
  nextCursor: string | null;
}

/** Persistence port. Implementations must scope every statement to `firmId`. */
export interface ClientRepository {
  create(input: NewClientRecord): Promise<ClientRecord>;
  findById(firmId: UUID, clientId: UUID): Promise<ClientRecord | null>;
  list(firmId: UUID, query: ClientListQuery): Promise<ClientPage>;
  /** Returns null when no row matched the id or the expected `updatedAt`. */
  update(
    firmId: UUID,
    clientId: UUID,
    patch: ClientPatchRecord,
    expectedUpdatedAt: string,
  ): Promise<ClientRecord | null>;
}

export interface ClientCreateInput {
  clientKind: TaxpayerKind;
  displayName: string;
  legalName?: string;
  pan?: string;
  email?: string;
  mobile?: string;
  address?: Record<string, unknown>;
}

export interface ClientPatchInput {
  displayName?: string;
  legalName?: string;
  email?: string;
  mobile?: string;
  address?: Record<string, unknown>;
  notes?: string;
}

export interface ClientView {
  id: UUID;
  clientKind: TaxpayerKind;
  displayName: string;
  legalName: string | null;
  panMasked: string | null;
  emailMasked: string | null;
  mobileMasked: string | null;
  isActive: boolean;
  createdAt: string;
  etag: string;
}

export interface ClientPageView {
  items: ClientView[];
  nextCursor: string | null;
}

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_PATTERN = /^[0-9+\-\s()]{4,30}$/;

function invalid(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', `Invalid ${path}`, [
    { path, code: 'INVALID_VALUE', message },
  ]);
}

function normalizePan(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

function toView(record: ClientRecord, protector: SensitiveFieldProtector): ClientView {
  const reveal = (ciphertext: string | null): string | null => {
    if (!ciphertext) return null;
    try {
      return protector.reveal(ciphertext);
    } catch (error) {
      if (error instanceof FieldProtectionError) return null;
      throw error;
    }
  };
  const email = reveal(record.emailCiphertext);
  const mobile = reveal(record.mobileCiphertext);
  return {
    id: record.id,
    clientKind: record.clientKind,
    displayName: record.displayName,
    legalName: record.legalName,
    panMasked: record.panLast4 ? `${'*'.repeat(6)}${record.panLast4}` : null,
    emailMasked: email ? protector.mask(email, 'EMAIL') : null,
    mobileMasked: mobile ? protector.mask(mobile, 'MOBILE') : null,
    isActive: record.isActive,
    createdAt: record.createdAt,
    etag: record.updatedAtToken,
  };
}

function protectOptional(
  protector: SensitiveFieldProtector,
  value: string | undefined,
): ProtectedField | null {
  if (value === undefined) return null;
  try {
    return protector.protect(value);
  } catch (error) {
    if (error instanceof FieldProtectionError && error.code === 'UNCONFIGURED') {
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'Sensitive identifiers cannot be stored until field-protection keys are configured',
      );
    }
    throw error;
  }
}

export class ClientService {
  constructor(
    private readonly repository: ClientRepository,
    private readonly protector: SensitiveFieldProtector,
  ) {}

  async create(actor: ActorContext, input: ClientCreateInput): Promise<ClientView> {
    const displayName = input.displayName.trim();
    if (displayName.length === 0 || displayName.length > 200) {
      invalid('/displayName', 'displayName must be 1-200 characters');
    }
    const legalName = input.legalName?.trim();
    if (legalName !== undefined && legalName.length > 250) {
      invalid('/legalName', 'legalName must be at most 250 characters');
    }
    const pan = input.pan === undefined ? undefined : normalizePan(input.pan);
    if (pan !== undefined && !PAN_PATTERN.test(pan)) {
      invalid('/pan', 'PAN must match AAAAA9999A');
    }
    const email = input.email?.trim().toLowerCase();
    if (email !== undefined && (!EMAIL_PATTERN.test(email) || email.length > 254)) {
      invalid('/email', 'email is not a valid address');
    }
    const mobile = input.mobile?.trim();
    if (mobile !== undefined && !MOBILE_PATTERN.test(mobile)) {
      invalid('/mobile', 'mobile must be 4-30 digits or separators');
    }

    const protectedPan = pan === undefined ? null : protectOptional(this.protector, pan);
    const protectedEmail = protectOptional(this.protector, email);
    const protectedMobile = protectOptional(this.protector, mobile);

    const record = await this.repository.create({
      firmId: actor.firmId,
      clientKind: input.clientKind,
      displayName,
      legalName: legalName ?? null,
      pan: protectedPan,
      emailCiphertext: protectedEmail?.ciphertext ?? null,
      mobileCiphertext: protectedMobile?.ciphertext ?? null,
      address: input.address ?? {},
      notes: null,
      createdBy: actor.userId,
    });
    return toView(record, this.protector);
  }

  async list(actor: ActorContext, query: ClientListQuery): Promise<ClientPageView> {
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const search = query.search?.trim();
    if (search !== undefined && search.length > 120) {
      invalid('/search', 'search must be at most 120 characters');
    }
    const page = await this.repository.list(actor.firmId, {
      ...(search ? { search } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
      limit,
    });
    return {
      items: page.rows.map((row) => toView(row, this.protector)),
      nextCursor: page.nextCursor,
    };
  }

  async get(actor: ActorContext, clientId: UUID): Promise<ClientView> {
    const record = await this.repository.findById(actor.firmId, clientId);
    if (!record) throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
    return toView(record, this.protector);
  }

  async update(
    actor: ActorContext,
    clientId: UUID,
    patch: ClientPatchInput,
    ifMatch: string,
  ): Promise<ClientView> {
    if (Object.keys(patch).length === 0) {
      invalid('/body', 'At least one patch field is required');
    }
    const expectedUpdatedAt = ifMatch.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
    if (expectedUpdatedAt.length === 0)
      invalid('/If-Match', 'If-Match must carry the current ETag');

    const update: ClientPatchRecord = {};
    if (patch.displayName !== undefined) {
      const displayName = patch.displayName.trim();
      if (displayName.length === 0 || displayName.length > 200) {
        invalid('/displayName', 'displayName must be 1-200 characters');
      }
      update.displayName = displayName;
    }
    if (patch.legalName !== undefined) {
      const legalName = patch.legalName.trim();
      if (legalName.length > 250) invalid('/legalName', 'legalName must be at most 250 characters');
      update.legalName = legalName;
    }
    if (patch.email !== undefined) {
      const email = patch.email.trim().toLowerCase();
      if (!EMAIL_PATTERN.test(email) || email.length > 254)
        invalid('/email', 'email is not a valid address');
      update.emailCiphertext = protectOptional(this.protector, email)?.ciphertext;
    }
    if (patch.mobile !== undefined) {
      const mobile = patch.mobile.trim();
      if (!MOBILE_PATTERN.test(mobile))
        invalid('/mobile', 'mobile must be 4-30 digits or separators');
      update.mobileCiphertext = protectOptional(this.protector, mobile)?.ciphertext;
    }
    if (patch.address !== undefined) update.address = patch.address;
    if (patch.notes !== undefined) {
      if (patch.notes.length > 5000) invalid('/notes', 'notes must be at most 5000 characters');
      update.notes = patch.notes;
    }

    const updated = await this.repository.update(actor.firmId, clientId, update, expectedUpdatedAt);
    if (updated) return toView(updated, this.protector);

    const current = await this.repository.findById(actor.firmId, clientId);
    if (!current) throw new ServiceError('NOT_FOUND', `Client ${clientId} was not found`);
    throw new ServiceError(
      'PRECONDITION_FAILED',
      'The client changed since it was read; reload and retry with the current ETag',
    );
  }
}

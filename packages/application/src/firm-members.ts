import type { UUID } from '@taxsuite/domain';
import type { ActorContext } from './errors';

export const FIRM_MEMBER_ROLES = [
  'ADMIN',
  'PARTNER',
  'TAX_PREPARER',
  'REVIEWER',
  'AUDITOR',
  'READ_ONLY',
] as const;

export type FirmMemberRole = (typeof FIRM_MEMBER_ROLES)[number];

/**
 * Directory entry used to offer permitted case assignments. It carries no
 * contact details, credentials or identity numbers; the firm id is never part
 * of the response because it is fixed by the caller's session.
 */
export interface FirmMemberRecord {
  userId: UUID;
  displayName: string;
  role: FirmMemberRole;
}

export interface FirmMemberRepository {
  /** Active memberships of the firm, ordered by display name. */
  list(firmId: UUID): Promise<FirmMemberRecord[]>;
}

export interface FirmMemberPage {
  items: FirmMemberRecord[];
}

export class FirmMemberService {
  constructor(private readonly repository: FirmMemberRepository) {}

  async list(actor: ActorContext): Promise<FirmMemberPage> {
    const items = await this.repository.list(actor.firmId);
    return { items };
  }
}

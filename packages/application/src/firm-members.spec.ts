import { describe, expect, it } from 'vitest';
import type { ActorContext } from './errors';
import {
  FirmMemberService,
  type FirmMemberRecord,
  type FirmMemberRepository,
} from './firm-members';

const ACTOR: ActorContext = {
  firmId: '11111111-1111-4111-8111-111111111111',
  userId: '33333333-3333-4333-8333-333333333333',
};

class MemoryMembers implements FirmMemberRepository {
  readonly calls: string[] = [];

  constructor(private readonly members: Record<string, FirmMemberRecord[]>) {}

  async list(firmId: string): Promise<FirmMemberRecord[]> {
    this.calls.push(firmId);
    return (this.members[firmId] ?? []).map((member) => ({ ...member }));
  }
}

describe('FirmMemberService', () => {
  it('lists only the caller firm directory', async () => {
    const repo = new MemoryMembers({
      [ACTOR.firmId]: [
        {
          userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          displayName: 'A Partner',
          role: 'PARTNER',
        },
        {
          userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          displayName: 'B Preparer',
          role: 'TAX_PREPARER',
        },
      ],
      '99999999-9999-4999-8999-999999999999': [
        {
          userId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          displayName: 'Other Firm',
          role: 'ADMIN',
        },
      ],
    });

    const page = await new FirmMemberService(repo).list(ACTOR);

    expect(repo.calls).toEqual([ACTOR.firmId]);
    expect(page.items.map((item) => item.displayName)).toEqual(['A Partner', 'B Preparer']);
  });

  it('returns an empty directory without inventing members', async () => {
    const page = await new FirmMemberService(new MemoryMembers({})).list(ACTOR);
    expect(page).toEqual({ items: [] });
  });
});

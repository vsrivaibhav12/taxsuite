import { parseMoney } from '../money';
import type { FirmPartnerAllocation } from './firm-return';

/**
 * Flags, never applies, s.64 clubbing candidates among a firm's partners (assumption A-126,
 * owner-unverified). The preparer decides; nothing here moves income between assessees.
 *  - s.64(1)(ii): income of a spouse from a firm in which the other spouse has a substantial
 *    interest (beneficial interest in 20% or more of the profits) is clubbed with that other
 *    spouse's, unless the spouse has technical or professional qualifications and the income is
 *    solely attributable to the application of them.
 *  - s.64(1A): income of a minor child, including one admitted to the benefits of the partnership,
 *    is clubbed with the income of the parent whose total income is greater (s.10(32) relief up to
 *    Rs 1,500 per child applies under the old regime only).
 */
export type PartnerLinkRelation = 'SPOUSE' | 'PARENT_OF_MINOR';

export interface PartnerLink {
  partnerKey: string;
  relation: PartnerLinkRelation;
  /** The linked person when that person is also a partner of this firm. */
  linkedPartnerKey?: string;
  /** Label of the linked person (a client name) for the flag text. */
  linkedLabel?: string;
}

export interface ClubbingCandidate {
  section: 's.64(1)(ii)' | 's.64(1A)';
  /** The partner whose income may be clubbed (the earner of the remuneration and interest). */
  incomeOfPartnerKey: string;
  /** The partner in whose hands it may be clubbed, when that person is a partner. */
  clubInWithKey: string | null;
  clubInWithLabel: string | null;
  /** Remuneration plus interest allowed to the earner: the amount at stake. */
  amountAtStake: string;
  note: string;
}

const SUBSTANTIAL = parseMoney('20');

export function clubbingCandidates(
  partners: readonly FirmPartnerAllocation[],
  links: readonly PartnerLink[],
): ClubbingCandidate[] {
  const byKey = new Map(partners.map((p) => [p.partnerKey, p]));
  const stake = (p: FirmPartnerAllocation): string =>
    parseMoney(p.remunerationAllowed).plus(parseMoney(p.interestAllowed)).toFixed(2);
  const out: ClubbingCandidate[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const owner = byKey.get(link.partnerKey);
    if (!owner) continue;
    if (link.relation === 'PARENT_OF_MINOR') {
      const key = `1A|${link.partnerKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const parent = link.linkedPartnerKey ? byKey.get(link.linkedPartnerKey) : undefined;
      out.push({
        section: 's.64(1A)',
        incomeOfPartnerKey: link.partnerKey,
        clubInWithKey: parent?.partnerKey ?? null,
        clubInWithLabel: parent?.name ?? link.linkedLabel ?? null,
        amountAtStake: stake(owner),
        note: "Minor admitted to the benefits of the partnership: the minor's income may be clubbed with that of the parent whose total income is greater.",
      });
      continue;
    }
    // SPOUSE: both must be partners of this firm, and the club-in partner needs 20% or more.
    const spouse = link.linkedPartnerKey ? byKey.get(link.linkedPartnerKey) : undefined;
    if (!spouse) continue;
    for (const [earner, holder] of [
      [spouse, owner],
      [owner, spouse],
    ] as const) {
      if (!parseMoney(holder.profitSharePercent).gte(SUBSTANTIAL)) continue;
      const key = `1ii|${earner.partnerKey}|${holder.partnerKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        section: 's.64(1)(ii)',
        incomeOfPartnerKey: earner.partnerKey,
        clubInWithKey: holder.partnerKey,
        clubInWithLabel: holder.name,
        amountAtStake: stake(earner),
        note: `${holder.name} holds ${holder.profitSharePercent}% (a substantial interest is 20% or more); the spouse's remuneration and interest may be clubbed unless the professional-qualification exception applies.`,
      });
    }
  }
  return out;
}

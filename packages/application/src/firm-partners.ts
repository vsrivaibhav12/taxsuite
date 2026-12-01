import type { UUID } from '@taxsuite/domain';
import {
  clubbingCandidates,
  computeFirm,
  type ClubbingCandidate,
  type FirmComputation,
  type FirmIssue,
  type PartnerLink,
} from '@taxsuite/tax-engine';
import { sha256Canonical } from './canonical';
import { ServiceError, type ActorContext } from './errors';
import type { IncomeItemInput } from './tax-inputs';

/**
 * Firm partners and the firm-to-partner proposals (assumptions A-120 to A-130, owner-unverified).
 *
 * Distributing a firm case computes s.40(b) and the s.10(2A) shares and stores PENDING proposals.
 * Nothing touches a partner's case until a preparer accepts a proposal (R12); acceptance then
 * writes an ordinary income item through the same service a preparer's own entry uses.
 */
export const FIRM_CLIENT_KINDS = ['FIRM', 'LLP'] as const;
export const PROPOSAL_KINDS = ['REMUNERATION_AND_INTEREST', 'EXEMPT_SHARE'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export type ProposalStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'SUPERSEDED';

export interface FirmPartnerRecord {
  id: UUID;
  firmClientId: UUID;
  partnerClientId: UUID | null;
  partnerName: string;
  profitSharePercent: string;
  isWorkingPartner: boolean | null;
  deedAuthorisesRemuneration: boolean | null;
  deedAuthorisesInterest: boolean | null;
  remunerationPaid: string;
  interestPaid: string;
  interestRatePercent: string;
  version: number;
}

export interface FirmPartnerLinkRecord {
  partnerId: UUID;
  relation: 'SPOUSE' | 'PARENT_OF_MINOR';
  linkedPartnerId: UUID | null;
  linkedClientId: UUID | null;
}

export interface FirmPartnerInputRow {
  /** Existing row id to keep; omitted for a new partner. A client-chosen key links rows below. */
  key: string;
  partnerClientId?: UUID | null;
  partnerName: string;
  profitSharePercent: string;
  isWorkingPartner: boolean | null;
  deedAuthorisesRemuneration: boolean | null;
  deedAuthorisesInterest: boolean | null;
  remunerationPaid: string;
  interestPaid: string;
  interestRatePercent: string;
}

export interface FirmPartnerLinkInput {
  partnerKey: string;
  relation: 'SPOUSE' | 'PARENT_OF_MINOR';
  linkedPartnerKey?: string | null;
  linkedClientId?: UUID | null;
}

export interface FirmFigures {
  netProfitPerBooks: string;
  bookDepreciation: string;
  taxDepreciation: string;
  otherAdditions: string;
  otherDeductions: string;
}

export interface ProposalRecord {
  id: UUID;
  firmCaseId: UUID;
  firmClientId: UUID;
  partnerId: UUID;
  partnerName: string;
  partnerClientId: UUID | null;
  /** Masked PAN of the partner's client record, never the full number. */
  partnerPanLast4: string | null;
  kind: ProposalKind;
  amount: string;
  status: ProposalStatus;
  payloadHash: string;
  basis: Record<string, unknown>;
  clubbing: ClubbingCandidate[];
  acceptedCaseId: UUID | null;
  acceptedIncomeItemIds: UUID[];
  decisionNote: string | null;
  version: number;
  createdAt: string;
}

export interface NewProposal {
  partnerId: UUID;
  partnerClientId: UUID | null;
  kind: ProposalKind;
  amount: string;
  basis: Record<string, unknown>;
  clubbing: ClubbingCandidate[];
}

export interface CaseSummaryRow {
  id: UUID;
  clientId: UUID;
  taxPeriodId: UUID;
  status: string;
}

export interface FirmPartnerRepository {
  /** The case with its client's kind, or null when it is not in the firm. */
  findCaseWithKind(
    firmId: UUID,
    caseId: UUID,
  ): Promise<(CaseSummaryRow & { clientKind: string }) | null>;
  clientKind(firmId: UUID, clientId: UUID): Promise<string | null>;
  listPartners(
    firmId: UUID,
    firmClientId: UUID,
  ): Promise<{ partners: FirmPartnerRecord[]; links: FirmPartnerLinkRecord[] }>;
  replacePartners(
    firmId: UUID,
    firmClientId: UUID,
    rows: FirmPartnerInputRow[],
    links: FirmPartnerLinkInput[],
    actorId: UUID,
  ): Promise<{ partners: FirmPartnerRecord[]; links: FirmPartnerLinkRecord[] }>;
  /** Supersedes pending proposals of another payload, inserts the new ones (idempotent on the hash). */
  storeProposals(
    firmId: UUID,
    input: {
      firmClientId: UUID;
      firmCaseId: UUID;
      payloadHash: string;
      items: NewProposal[];
      actorId: UUID;
    },
  ): Promise<ProposalRecord[]>;
  listForFirmCase(firmId: UUID, firmCaseId: UUID): Promise<ProposalRecord[]>;
  listForPartnerClient(
    firmId: UUID,
    partnerClientId: UUID,
    status?: ProposalStatus,
  ): Promise<ProposalRecord[]>;
  findProposal(firmId: UUID, proposalId: UUID): Promise<ProposalRecord | null>;
  /** Moves a PENDING proposal to ACCEPTED or REJECTED; null when the version or status no longer matches. */
  decide(
    firmId: UUID,
    proposalId: UUID,
    expectedVersion: number,
    decision: {
      status: 'ACCEPTED' | 'REJECTED';
      actorId: UUID;
      note: string | null;
      caseId: UUID | null;
    },
  ): Promise<ProposalRecord | null>;
  recordAcceptedItems(firmId: UUID, proposalId: UUID, itemIds: UUID[]): Promise<void>;
  reopen(firmId: UUID, proposalId: UUID): Promise<void>;
  findCase(firmId: UUID, caseId: UUID): Promise<CaseSummaryRow | null>;
  findPartnerCaseForPeriod(firmId: UUID, clientId: UUID, taxPeriodId: UUID): Promise<UUID | null>;
  audit(
    firmId: UUID,
    event: {
      actorId: UUID;
      caseId: UUID | null;
      entityId: UUID;
      actionCode: string;
      after: unknown;
      correlationId?: string;
    },
  ): Promise<void>;
}

export interface IncomeItemWriter {
  createIncomeItem(
    actor: ActorContext,
    caseId: UUID,
    input: IncomeItemInput,
  ): Promise<{ id: UUID }>;
}

export interface DistributionResult {
  status: 'PROPOSED' | 'BLOCKED';
  computation: FirmComputation;
  issues: FirmIssue[];
  proposals: ProposalRecord[];
  /** Partners with no linked client record: nothing can be proposed into a case for them. */
  unlinkedPartners: string[];
  clubbing: ClubbingCandidate[];
}

const MONEY = /^-?\d{1,18}(\.\d{1,2})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;
const NATURE_CODE = /^\d{5}$/;

function bad(path: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID', message }]);
}

function money(value: string, path: string, allowNegative = false): string {
  if (typeof value !== 'string' || !MONEY.test(value.trim()))
    bad(path, `${path} must be a decimal string`);
  if (!allowNegative && value.trim().startsWith('-')) bad(path, `${path} cannot be negative`);
  return value.trim();
}

export class FirmPartnerService {
  constructor(
    private readonly repository: FirmPartnerRepository,
    private readonly incomeItems: IncomeItemWriter,
  ) {}

  private async requireFirmClient(actor: ActorContext, clientId: UUID): Promise<void> {
    const kind = await this.repository.clientKind(actor.firmId, clientId);
    if (kind === null) throw new ServiceError('NOT_FOUND', 'Client not found in this firm');
    if (!(FIRM_CLIENT_KINDS as readonly string[]).includes(kind)) {
      throw new ServiceError('CONFLICT', `Partners are kept for a FIRM or LLP client, not ${kind}`);
    }
  }

  async listPartners(actor: ActorContext, clientId: UUID) {
    await this.requireFirmClient(actor, clientId);
    return this.repository.listPartners(actor.firmId, clientId);
  }

  async replacePartners(
    actor: ActorContext,
    clientId: UUID,
    rows: FirmPartnerInputRow[],
    links: FirmPartnerLinkInput[],
  ) {
    await this.requireFirmClient(actor, clientId);
    const keys = new Set<string>();
    const clean = rows.map((row, i) => {
      if (!row.key || keys.has(row.key))
        bad(`/partners/${i}/key`, 'each partner needs a unique key');
      keys.add(row.key);
      if (!row.partnerName?.trim()) bad(`/partners/${i}/partnerName`, 'partnerName is required');
      if (!PERCENT.test(row.profitSharePercent))
        bad(`/partners/${i}/profitSharePercent`, 'profitSharePercent must be 0 to 100');
      return {
        ...row,
        partnerName: row.partnerName.trim(),
        remunerationPaid: money(row.remunerationPaid, `/partners/${i}/remunerationPaid`),
        interestPaid: money(row.interestPaid, `/partners/${i}/interestPaid`),
        interestRatePercent: row.interestRatePercent,
      };
    });
    for (const [i, link] of links.entries()) {
      if (!keys.has(link.partnerKey))
        bad(`/links/${i}/partnerKey`, 'partnerKey is not one of the partners');
      if (link.linkedPartnerKey && !keys.has(link.linkedPartnerKey)) {
        bad(`/links/${i}/linkedPartnerKey`, 'linkedPartnerKey is not one of the partners');
      }
      if (!link.linkedPartnerKey && !link.linkedClientId)
        bad(`/links/${i}`, 'a link needs a linked partner or a linked client');
    }
    return this.repository.replacePartners(actor.firmId, clientId, clean, links, actor.userId);
  }

  async distribute(
    actor: ActorContext,
    firmCaseId: UUID,
    figures: FirmFigures,
  ): Promise<DistributionResult> {
    const taxCase = await this.repository.findCaseWithKind(actor.firmId, firmCaseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (!(FIRM_CLIENT_KINDS as readonly string[]).includes(taxCase.clientKind)) {
      throw new ServiceError('CONFLICT', 'A distribution runs on the case of a FIRM or LLP client');
    }
    if (taxCase.status === 'CANCELLED') throw new ServiceError('CONFLICT', 'The case is cancelled');
    const clean: FirmFigures = {
      netProfitPerBooks: money(figures.netProfitPerBooks, '/netProfitPerBooks', true),
      bookDepreciation: money(figures.bookDepreciation, '/bookDepreciation'),
      taxDepreciation: money(figures.taxDepreciation, '/taxDepreciation'),
      otherAdditions: money(figures.otherAdditions, '/otherAdditions'),
      otherDeductions: money(figures.otherDeductions, '/otherDeductions'),
    };
    const { partners, links } = await this.repository.listPartners(actor.firmId, taxCase.clientId);
    const computation = computeFirm({
      ...clean,
      partners: partners.map((p) => ({
        partnerKey: p.id,
        name: p.partnerName,
        profitSharePercent: p.profitSharePercent,
        isWorkingPartner: p.isWorkingPartner,
        remunerationPaid: p.remunerationPaid,
        interestPaid: p.interestPaid,
        interestRatePercent: p.interestRatePercent,
        deedAuthorisesRemuneration: p.deedAuthorisesRemuneration,
        deedAuthorisesInterest: p.deedAuthorisesInterest,
      })),
    });
    const blockers = computation.issues.filter((i) => i.severity === 'BLOCKER');
    const partnerLinks: PartnerLink[] = links.map((l) => ({
      partnerKey: l.partnerId,
      relation: l.relation,
      ...(l.linkedPartnerId ? { linkedPartnerKey: l.linkedPartnerId } : {}),
      ...(l.linkedClientId ? { linkedLabel: 'a linked client of this practice' } : {}),
    }));
    const clubbing = clubbingCandidates(computation.partners, partnerLinks);
    const unlinked = partners.filter((p) => p.partnerClientId === null).map((p) => p.partnerName);
    if (blockers.length > 0) {
      return {
        status: 'BLOCKED',
        computation,
        issues: computation.issues,
        proposals: [],
        unlinkedPartners: unlinked,
        clubbing,
      };
    }
    const payloadHash = sha256Canonical({
      firmCaseId,
      figures: clean,
      computation,
      links: partnerLinks,
    });
    const items: NewProposal[] = [];
    for (const allocation of computation.partners) {
      const partner = partners.find((p) => p.id === allocation.partnerKey);
      if (!partner || partner.partnerClientId === null) continue;
      const stake = (
        Number(allocation.remunerationAllowed) + Number(allocation.interestAllowed)
      ).toFixed(2);
      const basis = {
        firmCaseId,
        payloadHash,
        section: 's.28(v) income; allowed under s.40(b)',
        remunerationPaid: allocation.remunerationPaid,
        remunerationAllowed: allocation.remunerationAllowed,
        remunerationDisallowed: allocation.remunerationDisallowed,
        interestPaid: allocation.interestPaid,
        interestAllowed: allocation.interestAllowed,
        interestDisallowed: allocation.interestDisallowed,
        note: 'Only the amounts allowed to the firm are the partner’s business income; the disallowed excess stays with the firm.',
      };
      if (Number(stake) > 0) {
        items.push({
          partnerId: partner.id,
          partnerClientId: partner.partnerClientId,
          kind: 'REMUNERATION_AND_INTEREST',
          amount: stake,
          basis,
          clubbing: clubbing.filter((c) => c.incomeOfPartnerKey === partner.id),
        });
      }
      if (Number(allocation.exemptShare) > 0) {
        items.push({
          partnerId: partner.id,
          partnerClientId: partner.partnerClientId,
          kind: 'EXEMPT_SHARE',
          amount: allocation.exemptShare,
          basis: {
            firmCaseId,
            payloadHash,
            section: 's.10(2A)',
            profitSharePercent: allocation.profitSharePercent,
            firmTotalIncome: computation.totalIncome,
          },
          clubbing: [],
        });
      }
    }
    const proposals = await this.repository.storeProposals(actor.firmId, {
      firmClientId: taxCase.clientId,
      firmCaseId,
      payloadHash,
      items,
      actorId: actor.userId,
    });
    await this.repository.audit(actor.firmId, {
      actorId: actor.userId,
      caseId: firmCaseId,
      entityId: firmCaseId,
      actionCode: 'FIRM_DISTRIBUTION_PROPOSED',
      after: { payloadHash, proposals: proposals.length },
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    return {
      status: 'PROPOSED',
      computation,
      issues: computation.issues,
      proposals,
      unlinkedPartners: unlinked,
      clubbing,
    };
  }

  async listForFirmCase(actor: ActorContext, firmCaseId: UUID) {
    const taxCase = await this.repository.findCaseWithKind(actor.firmId, firmCaseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    return this.repository.listForFirmCase(actor.firmId, firmCaseId);
  }

  /** The proposals waiting for the partner whose case this is. */
  async listForPartnerCase(actor: ActorContext, partnerCaseId: UUID, status?: ProposalStatus) {
    const taxCase = await this.repository.findCase(actor.firmId, partnerCaseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    return this.repository.listForPartnerClient(actor.firmId, taxCase.clientId, status);
  }

  async decide(
    actor: ActorContext,
    proposalId: UUID,
    input: {
      decision: 'ACCEPT' | 'REJECT';
      expectedVersion: number;
      partnerCaseId?: UUID | null;
      natureOfBusiness?: string | null;
      note?: string | null;
    },
  ): Promise<ProposalRecord> {
    const proposal = await this.repository.findProposal(actor.firmId, proposalId);
    if (!proposal) throw new ServiceError('NOT_FOUND', 'Proposal not found in this firm');
    if (proposal.status !== 'PENDING') {
      throw new ServiceError(
        'CONFLICT',
        `The proposal is ${proposal.status} and can no longer be decided`,
      );
    }
    if (input.note && input.note.length > 2000) bad('/note', 'note is too long');
    if (input.decision === 'REJECT') {
      const rejected = await this.repository.decide(
        actor.firmId,
        proposalId,
        input.expectedVersion,
        {
          status: 'REJECTED',
          actorId: actor.userId,
          note: input.note ?? null,
          caseId: null,
        },
      );
      if (!rejected)
        throw new ServiceError('PRECONDITION_FAILED', 'The proposal changed; reload it');
      await this.record(actor, rejected, 'FIRM_PROPOSAL_REJECTED');
      return rejected;
    }

    if (proposal.partnerClientId === null)
      bad('/proposal', 'The proposal has no partner client to receive it');
    // The target case: the one named, or the partner's case for the firm case's period.
    let targetCaseId = input.partnerCaseId ?? null;
    if (targetCaseId === null) {
      const firmCase = await this.repository.findCase(actor.firmId, proposal.firmCaseId);
      if (firmCase) {
        targetCaseId = await this.repository.findPartnerCaseForPeriod(
          actor.firmId,
          proposal.partnerClientId,
          firmCase.taxPeriodId,
        );
      }
    }
    if (targetCaseId === null)
      bad('/partnerCaseId', 'Choose the partner’s case that should receive this item');
    const target = await this.repository.findCase(actor.firmId, targetCaseId);
    if (!target || target.clientId !== proposal.partnerClientId) {
      throw new ServiceError('NOT_FOUND', 'That case does not belong to the partner');
    }
    if (
      proposal.kind === 'REMUNERATION_AND_INTEREST' &&
      !NATURE_CODE.test(input.natureOfBusiness ?? '')
    ) {
      bad(
        '/natureOfBusiness',
        'natureOfBusiness (the five-digit business code) is required to accept remuneration and interest',
      );
    }

    // Claim the decision first (optimistic version), then write; a failed write reopens it.
    const claimed = await this.repository.decide(actor.firmId, proposalId, input.expectedVersion, {
      status: 'ACCEPTED',
      actorId: actor.userId,
      note: input.note ?? null,
      caseId: targetCaseId,
    });
    if (!claimed) throw new ServiceError('PRECONDITION_FAILED', 'The proposal changed; reload it');
    const reference = `firm-proposal:${proposal.id}:${proposal.payloadHash}`;
    try {
      const item =
        proposal.kind === 'EXEMPT_SHARE'
          ? await this.incomeItems.createIncomeItem(actor, targetCaseId, {
              headCode: 'EXEMPT',
              subheadCode: 'S10_2A_FIRM_SHARE',
              sourceName: proposal.basis['firmCaseId'] ? 'Share of profit from the firm' : null,
              grossAmount: proposal.amount,
              exemptAmount: proposal.amount,
              taxableAmount: '0.00',
              description: 'Partner’s share in the firm’s total income, exempt under s.10(2A)',
              sourceReference: reference,
              details: {
                origin: 'FIRM_PROPOSAL',
                proposalId: proposal.id,
                payloadHash: proposal.payloadHash,
              },
            })
          : await this.incomeItems.createIncomeItem(actor, targetCaseId, {
              headCode: 'BUSINESS_PROFESSION',
              subheadCode: 'PARTNER_REMUNERATION_INTEREST',
              sourceName: 'Remuneration and interest from the firm',
              grossAmount: proposal.amount,
              exemptAmount: '0.00',
              taxableAmount: proposal.amount,
              description:
                'Remuneration and interest allowed to the firm under s.40(b), income under s.28(v)',
              sourceReference: reference,
              details: {
                scheme: 'BOOKS',
                origin: 'FIRM_PROPOSAL',
                proposalId: proposal.id,
                payloadHash: proposal.payloadHash,
                natureOfBusiness: input.natureOfBusiness,
                netProfitPerBooks: proposal.amount,
                bookDepreciation: '0.00',
              },
            });
      await this.repository.recordAcceptedItems(actor.firmId, proposalId, [item.id]);
    } catch (error) {
      await this.repository.reopen(actor.firmId, proposalId);
      throw error;
    }
    const done = (await this.repository.findProposal(actor.firmId, proposalId)) ?? claimed;
    await this.record(actor, done, 'FIRM_PROPOSAL_ACCEPTED');
    return done;
  }

  private async record(
    actor: ActorContext,
    proposal: ProposalRecord,
    actionCode: string,
  ): Promise<void> {
    await this.repository.audit(actor.firmId, {
      actorId: actor.userId,
      caseId: proposal.acceptedCaseId,
      entityId: proposal.id,
      actionCode,
      after: { kind: proposal.kind, amount: proposal.amount, status: proposal.status },
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }
}

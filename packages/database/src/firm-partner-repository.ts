import {
  ServiceError,
  type CaseSummaryRow,
  type FirmPartnerInputRow,
  type FirmPartnerLinkInput,
  type FirmPartnerLinkRecord,
  type FirmPartnerRecord,
  type FirmPartnerRepository,
  type NewProposal,
  type ProposalRecord,
  type ProposalStatus,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool, PoolClient } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

interface PartnerRow {
  id: string;
  firm_client_id: string;
  partner_client_id: string | null;
  partner_name: string;
  profit_share_percent: string;
  is_working_partner: boolean | null;
  deed_authorises_remuneration: boolean | null;
  deed_authorises_interest: boolean | null;
  remuneration_paid: string;
  interest_paid: string;
  interest_rate_percent: string;
  version: number;
}

interface LinkRow {
  partner_id: string;
  relation: 'SPOUSE' | 'PARENT_OF_MINOR';
  linked_partner_id: string | null;
  linked_client_id: string | null;
}

interface ProposalRow {
  id: string;
  firm_case_id: string;
  firm_client_id: string;
  partner_id: string;
  partner_name: string;
  partner_client_id: string | null;
  pan_last4: string | null;
  kind: ProposalRecord['kind'];
  amount: string;
  status: ProposalStatus;
  payload_hash: string;
  basis_json: Record<string, unknown>;
  clubbing_json: ProposalRecord['clubbing'];
  accepted_case_id: string | null;
  accepted_income_item_ids: string[];
  decision_note: string | null;
  version: number;
  created_at: Date;
}

const PROPOSAL_SELECT = `
  SELECT p.id, p.firm_case_id, p.firm_client_id, p.partner_id, fp.partner_name, p.partner_client_id,
         c.pan_last4, p.kind, p.amount::text AS amount, p.status, p.payload_hash, p.basis_json,
         p.clubbing_json, p.accepted_case_id, p.accepted_income_item_ids, p.decision_note,
         p.version, p.created_at
    FROM firm_partner_proposals p
    JOIN firm_partners fp ON fp.firm_id = p.firm_id AND fp.id = p.partner_id
    LEFT JOIN clients c ON c.firm_id = p.firm_id AND c.id = p.partner_client_id`;

const mapPartner = (r: PartnerRow): FirmPartnerRecord => ({
  id: r.id,
  firmClientId: r.firm_client_id,
  partnerClientId: r.partner_client_id,
  partnerName: r.partner_name,
  profitSharePercent: r.profit_share_percent,
  isWorkingPartner: r.is_working_partner,
  deedAuthorisesRemuneration: r.deed_authorises_remuneration,
  deedAuthorisesInterest: r.deed_authorises_interest,
  remunerationPaid: r.remuneration_paid,
  interestPaid: r.interest_paid,
  interestRatePercent: r.interest_rate_percent,
  version: r.version,
});

const mapLink = (r: LinkRow): FirmPartnerLinkRecord => ({
  partnerId: r.partner_id,
  relation: r.relation,
  linkedPartnerId: r.linked_partner_id,
  linkedClientId: r.linked_client_id,
});

const mapProposal = (r: ProposalRow): ProposalRecord => ({
  id: r.id,
  firmCaseId: r.firm_case_id,
  firmClientId: r.firm_client_id,
  partnerId: r.partner_id,
  partnerName: r.partner_name,
  partnerClientId: r.partner_client_id,
  partnerPanLast4: r.pan_last4,
  kind: r.kind,
  amount: r.amount,
  status: r.status,
  payloadHash: r.payload_hash,
  basis: r.basis_json,
  clubbing: r.clubbing_json,
  acceptedCaseId: r.accepted_case_id,
  acceptedIncomeItemIds: r.accepted_income_item_ids,
  decisionNote: r.decision_note,
  version: r.version,
  createdAt: r.created_at.toISOString(),
});

async function readPartners(client: PoolClient, firmId: UUID, firmClientId: UUID) {
  const partners = await client.query<PartnerRow>(
    `SELECT id, firm_client_id, partner_client_id, partner_name,
            profit_share_percent::text AS profit_share_percent, is_working_partner,
            deed_authorises_remuneration, deed_authorises_interest,
            remuneration_paid::text AS remuneration_paid, interest_paid::text AS interest_paid,
            interest_rate_percent::text AS interest_rate_percent, version
       FROM firm_partners WHERE firm_id = $1 AND firm_client_id = $2
      ORDER BY created_at, id`,
    [firmId, firmClientId],
  );
  const links = await client.query<LinkRow>(
    `SELECT partner_id, relation, linked_partner_id, linked_client_id
       FROM firm_partner_links WHERE firm_id = $1 AND firm_client_id = $2 ORDER BY created_at, id`,
    [firmId, firmClientId],
  );
  return { partners: partners.rows.map(mapPartner), links: links.rows.map(mapLink) };
}

export class PgFirmPartnerRepository implements FirmPartnerRepository {
  constructor(private readonly pool: Pool) {}

  findCaseWithKind(firmId: UUID, caseId: UUID) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        client_id: string;
        tax_period_id: string;
        status: string;
        client_kind: string;
      }>(
        `SELECT t.id, t.client_id, t.tax_period_id, t.status, c.client_kind
           FROM tax_cases t JOIN clients c ON c.firm_id = t.firm_id AND c.id = t.client_id
          WHERE t.firm_id = $1 AND t.id = $2`,
        [firmId, caseId],
      );
      const r = rows[0];
      return r
        ? { id: r.id, clientId: r.client_id, taxPeriodId: r.tax_period_id, status: r.status, clientKind: r.client_kind }
        : null;
    });
  }

  clientKind(firmId: UUID, clientId: UUID) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ client_kind: string }>(
        'SELECT client_kind FROM clients WHERE firm_id = $1 AND id = $2',
        [firmId, clientId],
      );
      return rows[0]?.client_kind ?? null;
    });
  }

  listPartners(firmId: UUID, firmClientId: UUID) {
    return withTenant(this.pool, firmId, (client) => readPartners(client, firmId, firmClientId));
  }

  replacePartners(
    firmId: UUID,
    firmClientId: UUID,
    rows: FirmPartnerInputRow[],
    links: FirmPartnerLinkInput[],
    actorId: UUID,
  ) {
    return withTenant(this.pool, firmId, async (client) => {
      // Proposals reference partners, so a partner with proposals cannot be replaced away.
      await client.query('DELETE FROM firm_partner_links WHERE firm_id = $1 AND firm_client_id = $2', [firmId, firmClientId]);
      const keep = rows.filter((r) => /^[0-9a-f-]{36}$/i.test(r.key)).map((r) => r.key);
      try {
        await client.query(
          'DELETE FROM firm_partners WHERE firm_id = $1 AND firm_client_id = $2 AND NOT (id = ANY($3::uuid[]))',
          [firmId, firmClientId, keep],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23503') {
          throw new ServiceError('CONFLICT', 'A partner with firm proposals cannot be removed');
        }
        throw error;
      }
      const ids = new Map<string, string>();
      for (const r of rows) {
        const values = [
          r.partnerClientId ?? null,
          r.partnerName,
          r.profitSharePercent,
          r.isWorkingPartner,
          r.deedAuthorisesRemuneration,
          r.deedAuthorisesInterest,
          r.remunerationPaid,
          r.interestPaid,
          r.interestRatePercent,
          actorId,
        ];
        const existing = /^[0-9a-f-]{36}$/i.test(r.key) ? r.key : null;
        const sql = existing
          ? `UPDATE firm_partners SET partner_client_id=$1, partner_name=$2, profit_share_percent=$3,
                    is_working_partner=$4, deed_authorises_remuneration=$5, deed_authorises_interest=$6,
                    remuneration_paid=$7, interest_paid=$8, interest_rate_percent=$9, updated_by=$10,
                    version = version + 1
              WHERE firm_id=$11 AND firm_client_id=$12 AND id=$13 RETURNING id`
          : `INSERT INTO firm_partners (partner_client_id, partner_name, profit_share_percent,
                    is_working_partner, deed_authorises_remuneration, deed_authorises_interest,
                    remuneration_paid, interest_paid, interest_rate_percent, created_by, updated_by,
                    firm_id, firm_client_id)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12) RETURNING id`;
        const params = existing ? [...values, firmId, firmClientId, existing] : [...values, firmId, firmClientId];
        const res = await client.query<{ id: string }>(sql, params);
        const id = res.rows[0]?.id;
        if (!id) throw new ServiceError('NOT_FOUND', `Partner ${r.key} is not a partner of this firm`);
        ids.set(r.key, id);
      }
      for (const l of links) {
        await client.query(
          `INSERT INTO firm_partner_links (firm_id, firm_client_id, partner_id, relation, linked_partner_id, linked_client_id)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            firmId,
            firmClientId,
            ids.get(l.partnerKey),
            l.relation,
            l.linkedPartnerKey ? ids.get(l.linkedPartnerKey) : null,
            l.linkedClientId ?? null,
          ],
        );
      }
      return readPartners(client, firmId, firmClientId);
    });
  }

  storeProposals(
    firmId: UUID,
    input: { firmClientId: UUID; firmCaseId: UUID; payloadHash: string; items: NewProposal[]; actorId: UUID },
  ) {
    return withTenant(this.pool, firmId, async (client) => {
      await client.query(
        `UPDATE firm_partner_proposals SET status = 'SUPERSEDED', version = version + 1
          WHERE firm_id = $1 AND firm_case_id = $2 AND status = 'PENDING' AND payload_hash <> $3`,
        [firmId, input.firmCaseId, input.payloadHash],
      );
      for (const item of input.items) {
        await client.query(
          `INSERT INTO firm_partner_proposals (firm_id, firm_client_id, firm_case_id, partner_id,
                  partner_client_id, kind, amount, payload_hash, basis_json, clubbing_json, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)
           ON CONFLICT (firm_id, firm_case_id, partner_id, kind, payload_hash) DO NOTHING`,
          [
            firmId,
            input.firmClientId,
            input.firmCaseId,
            item.partnerId,
            item.partnerClientId,
            item.kind,
            item.amount,
            input.payloadHash,
            JSON.stringify(item.basis),
            JSON.stringify(item.clubbing),
            input.actorId,
          ],
        );
      }
      const { rows } = await client.query<ProposalRow>(
        `${PROPOSAL_SELECT} WHERE p.firm_id = $1 AND p.firm_case_id = $2 AND p.payload_hash = $3
          ORDER BY fp.partner_name, p.kind`,
        [firmId, input.firmCaseId, input.payloadHash],
      );
      return rows.map(mapProposal);
    });
  }

  listForFirmCase(firmId: UUID, firmCaseId: UUID) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ProposalRow>(
        `${PROPOSAL_SELECT} WHERE p.firm_id = $1 AND p.firm_case_id = $2 ORDER BY p.created_at DESC, fp.partner_name, p.kind`,
        [firmId, firmCaseId],
      );
      return rows.map(mapProposal);
    });
  }

  listForPartnerClient(firmId: UUID, partnerClientId: UUID, status?: ProposalStatus) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ProposalRow>(
        `${PROPOSAL_SELECT} WHERE p.firm_id = $1 AND p.partner_client_id = $2
            AND ($3::text IS NULL OR p.status = $3) ORDER BY p.created_at DESC, p.kind`,
        [firmId, partnerClientId, status ?? null],
      );
      return rows.map(mapProposal);
    });
  }

  findProposal(firmId: UUID, proposalId: UUID) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ProposalRow>(`${PROPOSAL_SELECT} WHERE p.firm_id = $1 AND p.id = $2`, [
        firmId,
        proposalId,
      ]);
      return rows[0] ? mapProposal(rows[0]) : null;
    });
  }

  decide(
    firmId: UUID,
    proposalId: UUID,
    expectedVersion: number,
    decision: { status: 'ACCEPTED' | 'REJECTED'; actorId: UUID; note: string | null; caseId: UUID | null },
  ) {
    return withTenant(this.pool, firmId, async (client) => {
      const res = await client.query(
        `UPDATE firm_partner_proposals
            SET status = $4, decided_by = $5, decided_at = now(), decision_note = $6,
                accepted_case_id = $7, version = version + 1
          WHERE firm_id = $1 AND id = $2 AND version = $3 AND status = 'PENDING'`,
        [firmId, proposalId, expectedVersion, decision.status, decision.actorId, decision.note, decision.caseId],
      );
      if (res.rowCount === 0) return null;
      const { rows } = await client.query<ProposalRow>(`${PROPOSAL_SELECT} WHERE p.firm_id = $1 AND p.id = $2`, [
        firmId,
        proposalId,
      ]);
      return rows[0] ? mapProposal(rows[0]) : null;
    });
  }

  async recordAcceptedItems(firmId: UUID, proposalId: UUID, itemIds: UUID[]): Promise<void> {
    await withTenant(this.pool, firmId, (client) =>
      client.query(
        'UPDATE firm_partner_proposals SET accepted_income_item_ids = $3::uuid[] WHERE firm_id = $1 AND id = $2',
        [firmId, proposalId, itemIds],
      ),
    );
  }

  async reopen(firmId: UUID, proposalId: UUID): Promise<void> {
    await withTenant(this.pool, firmId, (client) =>
      client.query(
        `UPDATE firm_partner_proposals
            SET status = 'PENDING', decided_by = NULL, decided_at = NULL, decision_note = NULL,
                accepted_case_id = NULL, version = version + 1
          WHERE firm_id = $1 AND id = $2 AND status = 'ACCEPTED' AND cardinality(accepted_income_item_ids) = 0`,
        [firmId, proposalId],
      ),
    );
  }

  findCase(firmId: UUID, caseId: UUID): Promise<CaseSummaryRow | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ id: string; client_id: string; tax_period_id: string; status: string }>(
        'SELECT id, client_id, tax_period_id, status FROM tax_cases WHERE firm_id = $1 AND id = $2',
        [firmId, caseId],
      );
      const r = rows[0];
      return r ? { id: r.id, clientId: r.client_id, taxPeriodId: r.tax_period_id, status: r.status } : null;
    });
  }

  findPartnerCaseForPeriod(firmId: UUID, clientId: UUID, taxPeriodId: UUID) {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM tax_cases WHERE firm_id = $1 AND client_id = $2 AND tax_period_id = $3
            AND status <> 'CANCELLED' ORDER BY (purpose = 'ORIGINAL') DESC, opened_at LIMIT 1`,
        [firmId, clientId, taxPeriodId],
      );
      return rows[0]?.id ?? null;
    });
  }

  async audit(
    firmId: UUID,
    event: { actorId: UUID; caseId: UUID | null; entityId: UUID; actionCode: string; after: unknown; correlationId?: string },
  ): Promise<void> {
    await withTenant(this.pool, firmId, (client) =>
      insertAuditEvent(client, {
        firmId,
        actorId: event.actorId,
        caseId: event.caseId,
        entityType: 'FIRM_PARTNER_PROPOSAL',
        entityId: event.entityId,
        actionCode: event.actionCode,
        after: event.after,
        ...(event.correlationId !== undefined ? { correlationId: event.correlationId } : {}),
      }),
    );
  }
}

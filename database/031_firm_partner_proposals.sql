-- SVMD TaxSuite - migration 031: firm partners and pending firm-to-partner proposals
-- Version: 031 | Date: 2026-12-01
--
-- A firm or LLP client records its partners (profit share, deed and working-partner facts, and the
-- remuneration and interest the books debited). Distributing a firm case computes the s.40(b) limits
-- and the s.10(2A) exempt shares and stores them as PENDING proposals. A proposal never changes a
-- partner's case: a preparer must accept it (R12), and only then is an income item created in the
-- partner's case. Assumptions A-120 to A-130, owner-unverified.

CREATE TABLE firm_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  firm_client_id UUID NOT NULL,
  partner_client_id UUID,
  partner_name TEXT NOT NULL CHECK (length(btrim(partner_name)) BETWEEN 1 AND 125),
  profit_share_percent NUMERIC(7,4) NOT NULL CHECK (profit_share_percent >= 0 AND profit_share_percent <= 100),
  is_working_partner BOOLEAN,
  deed_authorises_remuneration BOOLEAN,
  deed_authorises_interest BOOLEAN,
  remuneration_paid NUMERIC(20,2) NOT NULL DEFAULT 0 CHECK (remuneration_paid >= 0),
  interest_paid NUMERIC(20,2) NOT NULL DEFAULT 0 CHECK (interest_paid >= 0),
  interest_rate_percent NUMERIC(7,4) NOT NULL DEFAULT 12 CHECK (interest_rate_percent >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, firm_client_id, id),
  FOREIGN KEY (firm_id, firm_client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, partner_client_id) REFERENCES clients(firm_id, id),
  CHECK (partner_client_id IS NULL OR partner_client_id <> firm_client_id)
);
CREATE INDEX idx_firm_partners_firm_client ON firm_partners(firm_id, firm_client_id);
CREATE INDEX idx_firm_partners_partner_client ON firm_partners(firm_id, partner_client_id);

CREATE TRIGGER firm_partners_set_updated_at
  BEFORE UPDATE ON firm_partners
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- s.64 links: a partner's spouse who is also a partner, or the parent of a minor partner.
CREATE TABLE firm_partner_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  firm_client_id UUID NOT NULL,
  partner_id UUID NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('SPOUSE', 'PARENT_OF_MINOR')),
  linked_partner_id UUID,
  linked_client_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, firm_client_id, partner_id)
    REFERENCES firm_partners(firm_id, firm_client_id, id) ON DELETE CASCADE,
  FOREIGN KEY (firm_id, firm_client_id, linked_partner_id)
    REFERENCES firm_partners(firm_id, firm_client_id, id) ON DELETE CASCADE,
  FOREIGN KEY (firm_id, linked_client_id) REFERENCES clients(firm_id, id),
  CHECK (linked_partner_id IS NOT NULL OR linked_client_id IS NOT NULL),
  CHECK (linked_partner_id IS NULL OR linked_partner_id <> partner_id)
);
CREATE INDEX idx_firm_partner_links_partner ON firm_partner_links(firm_id, partner_id);

CREATE TABLE firm_partner_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  firm_client_id UUID NOT NULL,
  firm_case_id UUID NOT NULL,
  partner_id UUID NOT NULL,
  partner_client_id UUID,
  kind TEXT NOT NULL CHECK (kind IN ('REMUNERATION_AND_INTEREST', 'EXEMPT_SHARE')),
  amount NUMERIC(20,2) NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'SUPERSEDED')),
  -- SHA-256 of the canonical firm computation these amounts come from; also the idempotency key.
  payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  basis_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  clubbing_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  decided_by UUID REFERENCES app_users(id),
  decided_at TIMESTAMPTZ,
  decision_note TEXT CHECK (decision_note IS NULL OR length(decision_note) <= 2000),
  -- Set on acceptance: the partner's case that received the item and the item itself.
  accepted_case_id UUID,
  accepted_income_item_ids UUID[] NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, id),
  UNIQUE (firm_id, firm_case_id, partner_id, kind, payload_hash),
  FOREIGN KEY (firm_id, firm_client_id, firm_case_id)
    REFERENCES tax_cases(firm_id, client_id, id),
  FOREIGN KEY (firm_id, firm_client_id, partner_id)
    REFERENCES firm_partners(firm_id, firm_client_id, id),
  FOREIGN KEY (firm_id, partner_client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, accepted_case_id) REFERENCES tax_cases(firm_id, id),
  CHECK ((status IN ('ACCEPTED', 'REJECTED')) = (decided_at IS NOT NULL))
);
-- One live proposal per partner and kind at a time; a new distribution supersedes the old one.
CREATE UNIQUE INDEX uq_firm_partner_proposals_pending
  ON firm_partner_proposals(firm_id, firm_case_id, partner_id, kind) WHERE status = 'PENDING';
CREATE INDEX idx_firm_partner_proposals_case ON firm_partner_proposals(firm_id, firm_case_id, status);
CREATE INDEX idx_firm_partner_proposals_partner_client
  ON firm_partner_proposals(firm_id, partner_client_id, status);

CREATE TRIGGER firm_partner_proposals_set_updated_at
  BEFORE UPDATE ON firm_partner_proposals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE firm_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_partners FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_partners_tenant ON firm_partners
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE firm_partner_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_partner_links FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_partner_links_tenant ON firm_partner_links
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE firm_partner_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_partner_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_partner_proposals_tenant ON firm_partner_proposals
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON firm_partners TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON firm_partner_links TO %I', role_name);
      -- Proposals are never deleted: a decision or a supersede changes the status.
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON firm_partner_proposals TO %I', role_name);
    END IF;
  END LOOP;
END $$;

-- SVMD TaxSuite - migration 029: Rule 37BA cross-year TDS ledger
-- Version: 029 | Date: 2026-11-30
--
-- Records tax deducted at source in one year whose credit is claimable in another year, so an
-- unclaimed credit surfaces in the next year's case. The row is a reminder and a link, never a
-- credit: posting it to the tax-credit schedule is an explicit preparer action.
--
-- Legal basis: Income-tax Rules, 1962, rule 37BA (credit for tax deducted at source). The rule
-- text is NOT collected in knowledge-base/02_Rules/1962_Rules (status NOT_COLLECTED), so the
-- period and amount semantics here follow the ITR Schedule TDS2 columns ("Financial year in which
-- TDS deducted", "TDS b/f", "TDS Credit being carried forward"; ITR-2 AY 2026-27 schema definition
-- BroughtFwdTDSAmt) only. ASSUMPTION_OWNER_UNVERIFIED: that table is a convenience ledger and is
-- not evidence of entitlement under rule 37BA. The Income-tax Act, 2025 / Rules, 2026 equivalent
-- is not identified here.

CREATE TABLE tds_cross_year_credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  origin_tax_case_id UUID NOT NULL,
  deducted_period_code TEXT NOT NULL CHECK (deducted_period_code ~ '^[A-Za-z0-9][A-Za-z0-9-]{2,23}$'),
  claimable_period_code TEXT NOT NULL CHECK (claimable_period_code ~ '^[A-Za-z0-9][A-Za-z0-9-]{2,23}$'),
  deductor_tan TEXT NOT NULL CHECK (deductor_tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  deductor_name TEXT NOT NULL CHECK (length(btrim(deductor_name)) BETWEEN 1 AND 200),
  section_code TEXT NOT NULL CHECK (section_code ~ '^[0-9A-Za-z()]{1,12}$'),
  amount_deducted NUMERIC(18,2) NOT NULL CHECK (amount_deducted > 0),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  rule_basis TEXT NOT NULL DEFAULT 'Income-tax Rules, 1962, rule 37BA'
    CHECK (length(rule_basis) <= 200),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLAIMED', 'WITHDRAWN')),
  claimed_tax_case_id UUID,
  claimed_tax_credit_id UUID,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (claimable_period_code <> deducted_period_code),
  CHECK ((status = 'CLAIMED') = (claimed_tax_case_id IS NOT NULL)),
  UNIQUE (firm_id, id),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, client_id, origin_tax_case_id) REFERENCES tax_cases(firm_id, client_id, id),
  FOREIGN KEY (firm_id, client_id, claimed_tax_case_id) REFERENCES tax_cases(firm_id, client_id, id)
);

-- The next year's case is a different case: lookups are by client and claimable period.
CREATE INDEX idx_tds_cross_year_client_claimable
  ON tds_cross_year_credits(firm_id, client_id, claimable_period_code, status);
CREATE INDEX idx_tds_cross_year_origin_case
  ON tds_cross_year_credits(firm_id, origin_tax_case_id, created_at);

CREATE TRIGGER tds_cross_year_credits_set_updated_at
  BEFORE UPDATE ON tds_cross_year_credits
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE tds_cross_year_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE tds_cross_year_credits FORCE ROW LEVEL SECURITY;
CREATE POLICY tds_cross_year_credits_tenant ON tds_cross_year_credits
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

-- DML only; a withdrawn entry stays as history, so there is no DELETE grant.
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON tds_cross_year_credits TO %I', role_name);
    END IF;
  END LOOP;
END $$;

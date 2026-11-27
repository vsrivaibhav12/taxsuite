-- SVMD TaxSuite - migration 017: practice ops (billing engagements and UDIN register)
-- Version: 017 | Date: 2026-11-26
--
-- Firm-level practice workflow only; no tax law is encoded here (R1/R2):
--   * billing_engagements records engagement scope, invoice reference and
--     quoted/billed/collected amounts exactly as recorded by the firm. Amounts
--     are numeric(14,2) (R6); outstanding is derived in SQL, never stored.
--     collected <= billed is enforced in the application service, not as a
--     constraint, so an advance collected before an invoice exists stays
--     recordable; the status transition owns that rule.
--   * udin_entries records UDINs exactly as the firm types them (no statutory
--     format claim, R2), the audit form, sign-off date, signing partner and
--     client. It is a register of recorded facts, not an audit-limit meter:
--     the ICAI limit needs a cited professional-standards source
--     (LEGAL_SOURCE_REQUIRED).
--
-- Both tables are firm-scoped with composite firm/client(/case) foreign keys,
-- optimistic-concurrency versions and forced RLS, matching the house style.
-- Status fields record what a human did; nothing here is sent anywhere
-- (R11/R14).

CREATE TABLE billing_engagements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  tax_case_id UUID,
  engagement_scope TEXT NOT NULL,
  invoice_reference TEXT,
  quoted_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (quoted_amount >= 0),
  billed_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (billed_amount >= 0),
  collected_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (collected_amount >= 0),
  status TEXT NOT NULL DEFAULT 'QUOTED'
    CHECK (status IN ('QUOTED', 'BILLED', 'PARTIALLY_COLLECTED', 'COLLECTED', 'WRITTEN_OFF')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_billing_engagements_firm_client
  ON billing_engagements(firm_id, client_id, created_at DESC);
CREATE INDEX idx_billing_engagements_firm_status
  ON billing_engagements(firm_id, status);

CREATE TRIGGER billing_engagements_set_updated_at
  BEFORE UPDATE ON billing_engagements
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE billing_engagements ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_engagements FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_engagements_tenant ON billing_engagements
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE TABLE udin_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  tax_case_id UUID,
  udin TEXT NOT NULL,
  audit_form TEXT NOT NULL
    CHECK (audit_form IN ('FORM_3CA', 'FORM_3CB', 'FORM_3CD')),
  signed_on DATE NOT NULL,
  partner_user_id UUID NOT NULL REFERENCES app_users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_udin_entries_firm_client ON udin_entries(firm_id, client_id, created_at DESC);
CREATE INDEX idx_udin_entries_firm_signed ON udin_entries(firm_id, signed_on DESC);

CREATE TRIGGER udin_entries_set_updated_at
  BEFORE UPDATE ON udin_entries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE udin_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE udin_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY udin_entries_tenant ON udin_entries
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

-- Users remove mistakenly recorded register/billing rows, so the runtime roles
-- need DELETE on both tables (mirrored in scripts/db-app-role.sql).
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT DELETE ON billing_engagements TO %I', role_name);
      EXECUTE format('GRANT DELETE ON udin_entries TO %I', role_name);
    END IF;
  END LOOP;
END $$;

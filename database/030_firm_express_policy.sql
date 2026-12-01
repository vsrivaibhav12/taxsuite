-- SVMD TaxSuite - migration 030: firm-level Express Mode policy
-- Version: 030 | Date: 2026-11-30
--
-- One settings row per firm. Express Mode only removes redundant clicks in the filing panel for
-- an eligible return (ITR-1 or ITR-4, no capital gains, no open reconciliation items, no BLOCKING
-- readiness items, schema validation passed, total income below the firm limit). It never removes
-- maker-checker (R13), the payload-hash binding or the server-side release gates (R11, R14).
--
--   * A missing row means Express Mode is off. express_mode_enabled defaults to false.
--   * express_income_limit is NULL until the firm sets it. A NULL limit makes every return
--     ineligible; it is never read as "no limit" (fail safe).
--   * Only ADMIN and PARTNER may change it (admin:manage); enforced in the API and service layers.
--     The table holds no tax law and no client data.

CREATE TABLE firm_express_policy (
  firm_id UUID PRIMARY KEY REFERENCES firms(id),
  express_mode_enabled BOOLEAN NOT NULL DEFAULT false,
  express_income_limit NUMERIC(14, 2) CHECK (express_income_limit IS NULL OR express_income_limit >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER firm_express_policy_set_updated_at
  BEFORE UPDATE ON firm_express_policy
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE firm_express_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_express_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_express_policy_tenant ON firm_express_policy
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON firm_express_policy TO %I', role_name);
    END IF;
  END LOOP;
END $$;

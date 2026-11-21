-- SVMD TaxSuite - tenant isolation at the database layer
-- Version: 002 | Date: 2026-11-15
--
-- Every firm-owned row is visible only when the session declares the active
-- firm through app.current_firm_id. When the setting is absent the predicate
-- evaluates to NULL and no rows are returned: the policy fails closed.
--
-- FORCE ROW LEVEL SECURITY is deliberate. The table owner (the migration and
-- application role in development) is constrained too, so a forgotten tenant
-- filter cannot silently read or write another firm's data. Privileged
-- onboarding tasks must run as a role that is explicitly allowed to bypass
-- RLS, and that role must not serve application traffic.

CREATE OR REPLACE FUNCTION app_current_firm_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_firm_id', true), '')::uuid
$$;

-- Direct firm_id tables.
ALTER TABLE firms ENABLE ROW LEVEL SECURITY;
ALTER TABLE firms FORCE ROW LEVEL SECURITY;
CREATE POLICY firms_tenant ON firms
  USING (id = app_current_firm_id())
  WITH CHECK (id = app_current_firm_id());

ALTER TABLE firm_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_memberships_tenant ON firm_memberships
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients FORCE ROW LEVEL SECURITY;
CREATE POLICY clients_tenant ON clients
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE tax_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY tax_cases_tenant ON tax_cases
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE source_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY source_documents_tenant ON source_documents
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE background_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY background_jobs_tenant ON background_jobs
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_events_tenant ON audit_events
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

-- Tables reached through a client.
ALTER TABLE taxpayer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxpayer_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY taxpayer_profiles_tenant ON taxpayer_profiles
  USING (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  );

ALTER TABLE loss_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE loss_balances FORCE ROW LEVEL SECURITY;
CREATE POLICY loss_balances_tenant ON loss_balances
  USING (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  );

ALTER TABLE tax_elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_elections FORCE ROW LEVEL SECURITY;
CREATE POLICY tax_elections_tenant ON tax_elections
  USING (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  );

-- Tables reached through the tax case.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tax_facts','income_items','capital_transactions','deduction_claims','tax_credits',
    'accounting_imports','reconciliation_runs','calculation_runs','return_packages','case_tasks'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (EXISTS (SELECT 1 FROM tax_cases c WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id())) WITH CHECK (EXISTS (SELECT 1 FROM tax_cases c WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()))',
      t || '_tenant', t
    );
  END LOOP;
END $$;

-- Tables reached through a document or extraction run.
ALTER TABLE document_extraction_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_extraction_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY document_extraction_runs_tenant ON document_extraction_runs
  USING (
    EXISTS (
      SELECT 1 FROM source_documents d
      WHERE d.id = source_document_id AND d.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM source_documents d
      WHERE d.id = source_document_id AND d.firm_id = app_current_firm_id()
    )
  );

ALTER TABLE extracted_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE extracted_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY extracted_facts_tenant ON extracted_facts
  USING (
    EXISTS (
      SELECT 1 FROM document_extraction_runs r
      JOIN source_documents d ON d.id = r.source_document_id
      WHERE r.id = extraction_run_id AND d.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM document_extraction_runs r
      JOIN source_documents d ON d.id = r.source_document_id
      WHERE r.id = extraction_run_id AND d.firm_id = app_current_firm_id()
    )
  );

-- Tables reached through a reconciliation run or calculation run.
ALTER TABLE reconciliation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_items FORCE ROW LEVEL SECURITY;
CREATE POLICY reconciliation_items_tenant ON reconciliation_items
  USING (
    EXISTS (
      SELECT 1 FROM reconciliation_runs r
      WHERE r.id = reconciliation_run_id AND r.tax_case_id IN (
        SELECT c.id FROM tax_cases c WHERE c.firm_id = app_current_firm_id()
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM reconciliation_runs r
      WHERE r.id = reconciliation_run_id AND r.tax_case_id IN (
        SELECT c.id FROM tax_cases c WHERE c.firm_id = app_current_firm_id()
      )
    )
  );

ALTER TABLE calculation_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE calculation_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY calculation_lines_tenant ON calculation_lines
  USING (
    EXISTS (
      SELECT 1 FROM calculation_runs r
      WHERE r.id = calculation_run_id AND r.tax_case_id IN (
        SELECT c.id FROM tax_cases c WHERE c.firm_id = app_current_firm_id()
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM calculation_runs r
      WHERE r.id = calculation_run_id AND r.tax_case_id IN (
        SELECT c.id FROM tax_cases c WHERE c.firm_id = app_current_firm_id()
      )
    )
  );

-- Tables reached through a return package.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['return_validation_runs','return_approvals','filing_records']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (EXISTS (SELECT 1 FROM return_packages p WHERE p.id = return_package_id AND EXISTS (SELECT 1 FROM tax_cases c WHERE c.id = p.tax_case_id AND c.firm_id = app_current_firm_id()))) WITH CHECK (EXISTS (SELECT 1 FROM return_packages p WHERE p.id = return_package_id AND EXISTS (SELECT 1 FROM tax_cases c WHERE c.id = p.tax_case_id AND c.firm_id = app_current_firm_id())))',
      t || '_tenant', t
    );
  END LOOP;
END $$;

-- Reference data (tax_periods, rule_releases, rule_parameters, rule_sources,
-- form_schema_releases, adapter_releases) is intentionally not firm-scoped.
-- app_users is global identity data; access must be mediated by firm_memberships
-- and must never expose password_hash or MFA material to tenant queries.

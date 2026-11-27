-- SVMD TaxSuite - migration 016: workflow-only per-case notices register
-- Version: 016 | Date: 2026-11-26
--
-- Records operational notice tracking metadata per tax case (notice type/section
-- label, reference number, received/due dates, workflow status, assignee, notes,
-- and linked case source documents). Strictly workflow-only: encodes no statutory
-- rule, adjustment interpretation, demand computation, reply draft, or portal action.

ALTER TABLE tax_cases
  ADD CONSTRAINT tax_cases_firm_client_id_key UNIQUE (firm_id, client_id, id);

ALTER TABLE source_documents
  ADD CONSTRAINT source_documents_firm_case_id_key UNIQUE (firm_id, tax_case_id, id);

CREATE TABLE case_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  tax_case_id UUID NOT NULL,
  notice_type_label TEXT NOT NULL CHECK (length(btrim(notice_type_label)) BETWEEN 1 AND 120),
  reference_number TEXT CHECK (reference_number IS NULL OR length(btrim(reference_number)) BETWEEN 1 AND 120),
  received_date DATE,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESPONDED', 'CLOSED')),
  assignee_user_id UUID,
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 4000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, tax_case_id, id),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id),
  FOREIGN KEY (firm_id, client_id, tax_case_id) REFERENCES tax_cases(firm_id, client_id, id),
  FOREIGN KEY (firm_id, assignee_user_id) REFERENCES firm_memberships(firm_id, user_id)
);

CREATE INDEX idx_case_notices_firm_case_due
  ON case_notices(firm_id, tax_case_id, due_date NULLS LAST, created_at DESC);
CREATE INDEX idx_case_notices_firm_status_due
  ON case_notices(firm_id, status, due_date);

CREATE TRIGGER case_notices_set_updated_at
  BEFORE UPDATE ON case_notices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE case_notice_documents (
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  notice_id UUID NOT NULL,
  source_document_id UUID NOT NULL,
  linked_by UUID REFERENCES app_users(id),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id, source_document_id),
  FOREIGN KEY (firm_id, tax_case_id, notice_id)
    REFERENCES case_notices(firm_id, tax_case_id, id) ON DELETE CASCADE,
  FOREIGN KEY (firm_id, tax_case_id, source_document_id)
    REFERENCES source_documents(firm_id, tax_case_id, id)
);

CREATE INDEX idx_case_notice_documents_firm_doc
  ON case_notice_documents(firm_id, source_document_id);

ALTER TABLE case_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_notices FORCE ROW LEVEL SECURITY;
CREATE POLICY case_notices_tenant ON case_notices
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE case_notice_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_notice_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY case_notice_documents_tenant ON case_notice_documents
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON case_notices TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON case_notice_documents TO %I', role_name);
    END IF;
  END LOOP;
END $$;

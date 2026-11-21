-- SVMD TaxSuite - document workflow and tax-input provenance
-- Version: 004 | Date: 2026-11-21
--
-- Adds the persistence needed by the first ITR-1 slice:
--   * single-use upload intents bound to a server-generated object key;
--   * an extraction run tied to its background job;
--   * correction history for confirmed tax inputs;
--   * immutable input snapshots for deterministic computation input.
--
-- Extraction output remains in extracted_facts until an authorised actor
-- accepts or corrects it. Nothing in this migration promotes an extraction
-- result to tax_facts automatically.

ALTER TABLE source_documents
  ADD COLUMN IF NOT EXISTS upload_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS upload_intent_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS content_verified_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'source_documents_upload_token_hash_format'
  ) THEN
    ALTER TABLE source_documents
      ADD CONSTRAINT source_documents_upload_token_hash_format
      CHECK (upload_token_hash IS NULL OR upload_token_hash ~ '^[0-9a-f]{64}$');
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_upload_token
  ON source_documents (firm_id, upload_token_hash)
  WHERE upload_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_case_uploaded
  ON source_documents (tax_case_id, uploaded_at DESC);

ALTER TABLE document_extraction_runs
  ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id),
  ADD COLUMN IF NOT EXISTS job_id UUID REFERENCES background_jobs(id),
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id);

UPDATE document_extraction_runs r
   SET firm_id = d.firm_id
  FROM source_documents d
 WHERE r.source_document_id = d.id AND r.firm_id IS NULL;

ALTER TABLE extracted_facts
  ADD COLUMN IF NOT EXISTS review_note TEXT;

ALTER TABLE income_items
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

ALTER TABLE deduction_claims
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

ALTER TABLE tax_credits
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

ALTER TABLE tax_elections
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

CREATE TABLE tax_input_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN (
    'INCOME_ITEM','DEDUCTION_CLAIM','TAX_CREDIT','TAX_ELECTION',
    'TAX_FACT','EXTRACTED_FACT','SOURCE_DOCUMENT','INPUT_SNAPSHOT',
    'RECONCILIATION_RUN'
  )),
  entity_id UUID NOT NULL,
  action_code TEXT NOT NULL CHECK (action_code IN (
    'CREATE','UPDATE','DELETE','CONFIRM','CORRECT','REJECT','SNAPSHOT'
  )),
  before_json JSONB,
  after_json JSONB,
  source_document_id UUID REFERENCES source_documents(id),
  source_reference TEXT,
  actor_user_id UUID REFERENCES app_users(id),
  correlation_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_input_revisions_case_time
  ON tax_input_revisions (tax_case_id, occurred_at DESC);
CREATE INDEX idx_input_revisions_entity
  ON tax_input_revisions (entity_type, entity_id, occurred_at DESC);

CREATE TABLE input_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  snapshot_version INTEGER NOT NULL CHECK (snapshot_version > 0),
  payload_json JSONB NOT NULL,
  sha256_hex TEXT NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, tax_case_id, snapshot_version),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_input_snapshots_case_version
  ON input_snapshots (tax_case_id, snapshot_version DESC);

ALTER TABLE tax_input_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_input_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tax_input_revisions_tenant ON tax_input_revisions
  USING (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  );

ALTER TABLE input_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE input_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY input_snapshots_tenant ON input_snapshots
  USING (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  );

-- History is append-only, like audit_events. Snapshots are immutable once written.
CREATE OR REPLACE FUNCTION prevent_provenance_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Historical provenance rows are append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tax_input_revisions_append_only ON tax_input_revisions;
CREATE TRIGGER tax_input_revisions_append_only
  BEFORE UPDATE OR DELETE ON tax_input_revisions
  FOR EACH ROW EXECUTE FUNCTION prevent_provenance_mutation();

DROP TRIGGER IF EXISTS input_snapshots_immutable ON input_snapshots;
CREATE TRIGGER input_snapshots_immutable
  BEFORE UPDATE OR DELETE ON input_snapshots
  FOR EACH ROW EXECUTE FUNCTION prevent_provenance_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taxsuite_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON tax_input_revisions, input_snapshots TO taxsuite_app;
  END IF;
END $$;

COMMENT ON TABLE tax_input_revisions IS
  'Append-only correction history for confirmed inputs; records actor, evidence and before/after values.';
COMMENT ON TABLE input_snapshots IS
  'Immutable canonical snapshot of confirmed inputs, hashed for deterministic computation runs.';
COMMENT ON COLUMN source_documents.upload_token_hash IS
  'SHA-256 of the single-use upload token; the raw token is never stored.';

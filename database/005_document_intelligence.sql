-- SVMD TaxSuite - document intelligence and job controls
-- Version: 005 | Date: 2026-11-21
--
-- Adds the persistence required by Wave 1.5:
--   * content-scan state on uploaded documents (quarantine until clean);
--   * append-only history for extracted proposals;
--   * job heartbeat, timeout, lease and controlled-replay lineage;
--   * resolution columns already exist on reconciliation_items; this migration
--     constrains the allowed resolution codes.
--
-- A scan result never promotes an extraction proposal to a confirmed tax fact.

ALTER TYPE document_status ADD VALUE IF NOT EXISTS 'QUARANTINED';
ALTER TYPE document_status ADD VALUE IF NOT EXISTS 'SCAN_FAILED';

ALTER TABLE source_documents
  ADD COLUMN IF NOT EXISTS scan_status TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS scan_engine TEXT,
  ADD COLUMN IF NOT EXISTS scan_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scan_details_json JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'source_documents_scan_status_check'
  ) THEN
    ALTER TABLE source_documents
      ADD CONSTRAINT source_documents_scan_status_check
      CHECK (scan_status IN ('PENDING','CLEAN','INFECTED','FAILED','SKIPPED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_documents_scan_status
  ON source_documents (firm_id, scan_status);

ALTER TABLE background_jobs
  ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS timeout_ms INTEGER NOT NULL DEFAULT 120000,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS replay_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS parent_job_id UUID REFERENCES background_jobs(id),
  ADD COLUMN IF NOT EXISTS content_sha256 TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'background_jobs_timeout_ms_check'
  ) THEN
    ALTER TABLE background_jobs
      ADD CONSTRAINT background_jobs_timeout_ms_check
      CHECK (timeout_ms BETWEEN 1000 AND 3600000);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'background_jobs_content_sha256_format'
  ) THEN
    ALTER TABLE background_jobs
      ADD CONSTRAINT background_jobs_content_sha256_format
      CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');
  END IF;
END $$;

-- Duplicate-processing protection: at most one active job per document hash per case.
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_active_content_sha
  ON background_jobs (firm_id, tax_case_id, content_sha256)
  WHERE content_sha256 IS NOT NULL
    AND status IN ('QUEUED', 'RUNNING');

CREATE INDEX IF NOT EXISTS idx_jobs_lease
  ON background_jobs (status, lease_expires_at);

CREATE TABLE IF NOT EXISTS extracted_fact_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  extracted_fact_id UUID NOT NULL REFERENCES extracted_facts(id),
  tax_case_id UUID NOT NULL,
  action_code TEXT NOT NULL CHECK (action_code IN ('REVIEWED','ACCEPTED','CORRECTED','REJECTED')),
  previous_review_state TEXT,
  new_review_state TEXT NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  note TEXT,
  actor_user_id UUID REFERENCES app_users(id),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX IF NOT EXISTS idx_extracted_fact_history_fact
  ON extracted_fact_history (extracted_fact_id, occurred_at DESC);

ALTER TABLE extracted_fact_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE extracted_fact_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS extracted_fact_history_tenant ON extracted_fact_history;
CREATE POLICY extracted_fact_history_tenant ON extracted_fact_history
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

DROP TRIGGER IF EXISTS extracted_fact_history_append_only ON extracted_fact_history;
CREATE TRIGGER extracted_fact_history_append_only
  BEFORE UPDATE OR DELETE ON extracted_fact_history
  FOR EACH ROW EXECUTE FUNCTION prevent_provenance_mutation();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reconciliation_items_resolution_code_check'
  ) THEN
    ALTER TABLE reconciliation_items
      ADD CONSTRAINT reconciliation_items_resolution_code_check
      CHECK (
        resolution_code IS NULL OR
        resolution_code IN ('ACCEPTED','CORRECTED','WAIVED','ESCALATED')
      );
  END IF;
END $$;

ALTER TABLE tax_input_revisions DROP CONSTRAINT IF EXISTS tax_input_revisions_entity_type_check;
ALTER TABLE tax_input_revisions
  ADD CONSTRAINT tax_input_revisions_entity_type_check
  CHECK (entity_type IN (
    'INCOME_ITEM','DEDUCTION_CLAIM','TAX_CREDIT','TAX_ELECTION',
    'TAX_FACT','EXTRACTED_FACT','SOURCE_DOCUMENT','INPUT_SNAPSHOT',
    'RECONCILIATION_RUN','RECONCILIATION_ITEM'
  ));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taxsuite_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON extracted_fact_history TO taxsuite_app;
  END IF;
END $$;

COMMENT ON COLUMN source_documents.scan_status IS
  'Content-scan state. A document is only registrable when CLEAN; PENDING/FAILED fail closed.';
COMMENT ON COLUMN background_jobs.lease_expires_at IS
  'Worker lease deadline; an expired lease may be replayed under a new job with parent_job_id set.';
COMMENT ON TABLE extracted_fact_history IS
  'Append-only reviewer decision history for extracted proposals.';

-- SVMD TaxSuite - migration 026: user-assisted official portal fetch runs
-- Version: 026 | Date: 2026-11-29
--
-- Acquisition metadata only. No portal credentials, OTPs, cookies, taxpayer
-- values or downloaded file bytes are stored here. Originals and derivatives
-- remain in the existing document/object-storage workflow (R11/R12/R14).

CREATE TABLE portal_fetch_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  client_id UUID NOT NULL,
  authentication_mode TEXT NOT NULL
    CHECK (authentication_mode IN ('TAXPAYER', 'ERI_PORTAL')),
  period_code TEXT NOT NULL,
  assessment_year TEXT NOT NULL,
  financial_year TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (state IN (
      'DRAFT', 'AUTH_REQUIRED', 'RUNNING', 'NEEDS_USER_ACTION', 'GENERATING',
      'COMPLETED', 'COMPLETED_WITH_ERRORS', 'CANCELLED', 'FAILED'
    )),
  authorisation_reference TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  requested_by UUID NOT NULL REFERENCES app_users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, idempotency_key),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id)
);
CREATE INDEX idx_portal_fetch_runs_case
  ON portal_fetch_runs(tax_case_id, created_at DESC);
CREATE INDEX idx_portal_fetch_runs_active
  ON portal_fetch_runs(firm_id, state)
  WHERE state IN ('AUTH_REQUIRED', 'RUNNING', 'NEEDS_USER_ACTION', 'GENERATING');

CREATE TRIGGER portal_fetch_runs_set_updated_at
  BEFORE UPDATE ON portal_fetch_runs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE portal_fetch_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_fetch_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY portal_fetch_runs_tenant ON portal_fetch_runs
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE TABLE portal_fetch_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_fetch_run_id UUID NOT NULL REFERENCES portal_fetch_runs(id) ON DELETE CASCADE,
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  artifact_kind TEXT NOT NULL
    CHECK (artifact_kind IN (
      'PREFILL_JSON', 'AIS_JSON', 'AIS_PDF', 'TIS_PDF',
      'FORM_26AS_TXT', 'FORM_26AS_PDF'
    )),
  fetch_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (fetch_status IN (
      'PENDING', 'AUTH_REQUIRED', 'PORTAL_REQUESTED', 'GENERATING', 'DOWNLOADING',
      'NEEDS_USER_ACTION', 'DOWNLOADED', 'ALREADY_PRESENT', 'NO_DATA',
      'RETRYABLE_FAILURE', 'FAILED', 'CANCELLED'
    )),
  ingestion_status TEXT NOT NULL DEFAULT 'NOT_READY'
    CHECK (ingestion_status IN (
      'NOT_READY', 'VALIDATING', 'REGISTERING', 'QUEUED', 'REVIEW_REQUIRED',
      'STORED_UNREAD', 'COMPLETED', 'REJECTED_IDENTITY', 'EXTRACTION_FAILED',
      'SCAN_FAILED', 'ALREADY_PRESENT'
    )),
  portal_reference_id TEXT,
  original_document_id UUID,
  derivative_document_id UUID,
  original_sha256 TEXT CHECK (original_sha256 IS NULL OR original_sha256 ~ '^[0-9a-f]{64}$'),
  user_action_code TEXT,
  error_code TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  retrieved_at TIMESTAMPTZ,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id),
  FOREIGN KEY (firm_id, original_document_id) REFERENCES source_documents(firm_id, id),
  FOREIGN KEY (firm_id, derivative_document_id) REFERENCES source_documents(firm_id, id),
  UNIQUE (portal_fetch_run_id, artifact_kind)
);
CREATE INDEX idx_portal_fetch_artifacts_run
  ON portal_fetch_artifacts(portal_fetch_run_id, created_at);
CREATE INDEX idx_portal_fetch_artifacts_pending
  ON portal_fetch_artifacts(firm_id, fetch_status)
  WHERE fetch_status IN ('GENERATING', 'NEEDS_USER_ACTION', 'RETRYABLE_FAILURE');

CREATE TRIGGER portal_fetch_artifacts_set_updated_at
  BEFORE UPDATE ON portal_fetch_artifacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE portal_fetch_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_fetch_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY portal_fetch_artifacts_tenant ON portal_fetch_artifacts
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE INDEX idx_portal_fetch_artifact_original_document
  ON portal_fetch_artifacts(original_document_id)
  WHERE original_document_id IS NOT NULL;
CREATE INDEX idx_portal_fetch_artifact_derivative_document
  ON portal_fetch_artifacts(derivative_document_id)
  WHERE derivative_document_id IS NOT NULL;

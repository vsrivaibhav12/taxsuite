-- SVMD TaxSuite - PostgreSQL baseline schema
-- Version: 001 (pre-sprint baseline, amended v2) | Date: 2026-11-14
-- Notes:
-- 1. This is a starting migration for the internal MVP, not a substitute for migration review.
-- 2. Amounts are stored as NUMERIC rupees (never binary floating point).
-- 3. Sensitive identifiers are encrypted by the application; fingerprints are keyed HMACs.
-- 4. Do not store portal passwords, OTPs, DSC private keys, or raw authentication secrets here.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE law_framework AS ENUM ('ACT_1961', 'ACT_2025');
CREATE TYPE period_kind AS ENUM ('FINANCIAL_YEAR', 'TAX_YEAR');
CREATE TYPE client_kind AS ENUM ('INDIVIDUAL', 'HUF', 'FIRM', 'LLP', 'COMPANY', 'AOP_BOI', 'TRUST', 'LOCAL_AUTHORITY', 'OTHER');
CREATE TYPE case_status AS ENUM ('DRAFT', 'COLLECTING', 'PROCESSING', 'CLARIFICATION', 'READY_FOR_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'RETURN_PREPARED', 'FILED', 'CLOSED', 'ON_HOLD', 'CANCELLED');
CREATE TYPE case_purpose AS ENUM ('ORIGINAL', 'BELATED', 'REVISED', 'UPDATED', 'RECTIFICATION', 'REASSESSMENT', 'OTHER');
CREATE TYPE document_status AS ENUM ('UPLOAD_PENDING', 'UPLOADED', 'QUEUED', 'PROCESSING', 'EXTRACTED', 'REVIEW_REQUIRED', 'ACCEPTED', 'REJECTED', 'FAILED', 'ARCHIVED');
CREATE TYPE job_status AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'DEAD_LETTER');
CREATE TYPE validation_status AS ENUM ('NOT_RUN', 'PASSED', 'PASSED_WITH_WARNINGS', 'FAILED');
CREATE TYPE approval_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');
CREATE TYPE filing_mode AS ENUM ('MANUAL_PORTAL', 'ERI_API');
CREATE TYPE filing_status AS ENUM ('NOT_SUBMITTED', 'SUBMITTED', 'VERIFICATION_PENDING', 'VERIFIED', 'PROCESSED', 'DEFECTIVE', 'REJECTED', 'UNKNOWN');

CREATE TABLE firms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  pan_fingerprint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE firm_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  user_id UUID NOT NULL REFERENCES app_users(id),
  role_code TEXT NOT NULL CHECK (role_code IN ('ADMIN','PARTNER','TAX_PREPARER','REVIEWER','AUDITOR','READ_ONLY')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, user_id)
);

CREATE TABLE clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_kind client_kind NOT NULL,
  display_name TEXT NOT NULL,
  legal_name TEXT,
  pan_ciphertext TEXT,
  pan_fingerprint TEXT,
  pan_last4 TEXT,
  tan_ciphertext TEXT,
  gstin_ciphertext TEXT,
  date_of_birth_or_incorporation DATE,
  email_ciphertext TEXT,
  mobile_ciphertext TEXT,
  address_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, pan_fingerprint),
  UNIQUE (firm_id, id)
);
CREATE INDEX idx_clients_firm_name ON clients(firm_id, lower(display_name));

CREATE TABLE taxpayer_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL UNIQUE REFERENCES clients(id),
  taxpayer_category TEXT,
  residential_status_default TEXT,
  citizenship_country TEXT,
  passport_country TEXT,
  representative_assessee BOOLEAN NOT NULL DEFAULT FALSE,
  profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES app_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tax_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  framework law_framework NOT NULL,
  period_kind period_kind NOT NULL,
  period_code TEXT NOT NULL UNIQUE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  assessment_year_label TEXT,
  tax_year_label TEXT,
  is_open_for_new_cases BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  CHECK ((framework = 'ACT_1961' AND period_kind = 'FINANCIAL_YEAR') OR (framework = 'ACT_2025' AND period_kind = 'TAX_YEAR'))
);

CREATE TABLE tax_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  tax_period_id UUID NOT NULL REFERENCES tax_periods(id),
  purpose case_purpose NOT NULL DEFAULT 'ORIGINAL',
  status case_status NOT NULL DEFAULT 'DRAFT',
  itr_form_code TEXT,
  selected_regime_code TEXT,
  assigned_preparer_id UUID REFERENCES app_users(id),
  assigned_reviewer_id UUID REFERENCES app_users(id),
  case_reference TEXT,
  due_date DATE,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, client_id, tax_period_id, purpose),
  UNIQUE (firm_id, id),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id)
);
CREATE INDEX idx_tax_cases_firm_status ON tax_cases(firm_id, status, due_date);
CREATE INDEX idx_tax_cases_client_period ON tax_cases(client_id, tax_period_id);

CREATE TABLE source_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  document_type TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0),
  object_storage_key TEXT NOT NULL,
  sha256_hex TEXT,
  status document_status NOT NULL DEFAULT 'UPLOAD_PENDING',
  upload_intent_expires_at TIMESTAMPTZ,
  CHECK (status IN ('UPLOAD_PENDING','FAILED','ARCHIVED') OR sha256_hex IS NOT NULL),
  uploaded_by UUID REFERENCES app_users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  accepted_by UUID REFERENCES app_users(id),
  page_count INTEGER,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (firm_id, id),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_documents_case_status ON source_documents(tax_case_id, status);
-- A rejected/failed/archived document must not prevent a later re-upload of the same bytes.
-- Active duplicates are prevented within a case; NULL hashes (pending uploads) are not deduplicated.
CREATE UNIQUE INDEX idx_unique_active_doc_sha256
  ON source_documents(firm_id, tax_case_id, sha256_hex)
  WHERE status NOT IN ('REJECTED','FAILED','ARCHIVED') AND sha256_hex IS NOT NULL;

CREATE TABLE document_extraction_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_document_id UUID NOT NULL REFERENCES source_documents(id),
  extractor_name TEXT NOT NULL,
  extractor_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','PARTIAL')),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  output_object_key TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE extracted_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  extraction_run_id UUID NOT NULL REFERENCES document_extraction_runs(id),
  fact_code TEXT NOT NULL,
  extracted_value JSONB NOT NULL,
  confidence NUMERIC(5,4) CHECK (confidence BETWEEN 0 AND 1),
  source_page INTEGER,
  source_locator JSONB NOT NULL DEFAULT '{}'::jsonb,
  review_state TEXT NOT NULL DEFAULT 'PENDING' CHECK (review_state IN ('PENDING','ACCEPTED','CORRECTED','REJECTED')),
  reviewed_value JSONB,
  reviewed_by UUID REFERENCES app_users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_extracted_facts_run ON extracted_facts(extraction_run_id, fact_code);

CREATE TABLE tax_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  fact_code TEXT NOT NULL,
  fact_value JSONB NOT NULL,
  value_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('PROPOSED','CONFIRMED','DISPUTED','SUPERSEDED')),
  source_document_id UUID REFERENCES source_documents(id),
  extracted_fact_id UUID REFERENCES extracted_facts(id),
  source_reference TEXT,
  confirmed_by UUID REFERENCES app_users(id),
  confirmed_at TIMESTAMPTZ,
  valid_from DATE,
  valid_to DATE,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tax_facts_case_code ON tax_facts(tax_case_id, fact_code, status);

CREATE TABLE income_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  head_code TEXT NOT NULL CHECK (head_code IN ('SALARY','HOUSE_PROPERTY','BUSINESS_PROFESSION','CAPITAL_GAINS','OTHER_SOURCES','EXEMPT','AGRICULTURAL','SPECIAL_RATE','OTHER')),
  subhead_code TEXT,
  source_name TEXT,
  gross_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  exempt_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  taxable_amount NUMERIC(20,2),
  -- All gross/exempt/taxable amounts in this table are normalized INR values.
  currency_code CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency_code = 'INR'),
  original_currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  original_gross_amount NUMERIC(20,4),
  exchange_rate_to_inr NUMERIC(18,8),
  exchange_rate_date DATE,
  exchange_rate_source TEXT,
  conversion_rule_reference TEXT,
  description TEXT,
  source_document_id UUID REFERENCES source_documents(id),
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    original_currency_code = 'INR'
    OR (
      original_gross_amount IS NOT NULL
      AND exchange_rate_to_inr IS NOT NULL
      AND exchange_rate_to_inr > 0
      AND exchange_rate_date IS NOT NULL
      AND exchange_rate_source IS NOT NULL
      AND conversion_rule_reference IS NOT NULL
    )
  )
);
CREATE INDEX idx_income_case_head ON income_items(tax_case_id, head_code);

CREATE TABLE capital_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  asset_class TEXT NOT NULL,
  asset_identifier TEXT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('ACQUISITION','TRANSFER','CORPORATE_ACTION','OTHER')),
  acquisition_date DATE,
  transfer_date DATE,
  quantity NUMERIC(24,8),
  gross_consideration NUMERIC(20,4),
  transfer_expenses NUMERIC(20,4) NOT NULL DEFAULT 0,
  acquisition_cost NUMERIC(20,4),
  improvement_cost NUMERIC(20,4) NOT NULL DEFAULT 0,
  stt_amount NUMERIC(20,4) NOT NULL DEFAULT 0,
  source_document_id UUID REFERENCES source_documents(id),
  transaction_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_capital_tx_case_dates ON capital_transactions(tax_case_id, transfer_date);

CREATE TABLE deduction_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  provision_code TEXT NOT NULL,
  claimed_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  eligible_amount NUMERIC(20,2),
  approved_amount NUMERIC(20,2),
  evidence_status TEXT NOT NULL DEFAULT 'NOT_REVIEWED' CHECK (evidence_status IN ('NOT_REVIEWED','SUPPORTED','PARTIAL','UNSUPPORTED','NOT_REQUIRED')),
  source_document_id UUID REFERENCES source_documents(id),
  reviewer_note TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_deductions_case_provision ON deduction_claims(tax_case_id, provision_code);

CREATE TABLE tax_credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  credit_type TEXT NOT NULL CHECK (credit_type IN ('TDS','TCS','ADVANCE_TAX','SELF_ASSESSMENT_TAX','FOREIGN_TAX_CREDIT','OTHER')),
  deductor_or_bank TEXT,
  identifier_fingerprint TEXT,
  amount_claimed NUMERIC(20,2) NOT NULL DEFAULT 0,
  amount_matched NUMERIC(20,2),
  challan_or_reference TEXT,
  payment_date DATE,
  source_document_id UUID REFERENCES source_documents(id),
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_credits_case_type ON tax_credits(tax_case_id, credit_type);

CREATE TABLE loss_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id),
  tax_period_id UUID NOT NULL REFERENCES tax_periods(id),
  source_case_id UUID REFERENCES tax_cases(id),
  loss_head_code TEXT NOT NULL,
  loss_type_code TEXT NOT NULL,
  opening_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  utilised_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  closing_amount NUMERIC(20,2) NOT NULL DEFAULT 0,
  carry_forward_expiry_date DATE,
  verified_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verified_status IN ('UNVERIFIED','VERIFIED','DISPUTED')),
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_losses_client_period ON loss_balances(client_id, tax_period_id);

CREATE TABLE tax_elections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id),
  tax_period_id UUID NOT NULL REFERENCES tax_periods(id),
  election_code TEXT NOT NULL,
  selected_value JSONB NOT NULL,
  effective_from DATE,
  effective_to DATE,
  confirmed_by UUID REFERENCES app_users(id),
  confirmed_at TIMESTAMPTZ,
  evidence_document_id UUID REFERENCES source_documents(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE accounting_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  source_system TEXT NOT NULL,
  connector_version TEXT,
  company_identifier TEXT,
  period_start DATE,
  period_end DATE,
  source_snapshot_ref TEXT,
  snapshot_sha256 TEXT,
  import_status TEXT NOT NULL CHECK (import_status IN ('PENDING','IMPORTED','FAILED','REVIEW_REQUIRED')),
  record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_by UUID REFERENCES app_users(id),
  imported_at TIMESTAMPTZ,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reconciliation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  reconciliation_type TEXT NOT NULL,
  source_a TEXT NOT NULL,
  source_b TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUEUED','RUNNING','COMPLETED','FAILED')),
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reconciliation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_run_id UUID NOT NULL REFERENCES reconciliation_runs(id),
  match_status TEXT NOT NULL CHECK (match_status IN ('MATCHED','MISMATCHED','MISSING_A','MISSING_B','POSSIBLE_DUPLICATE','NEEDS_REVIEW')),
  source_a_reference TEXT,
  source_b_reference TEXT,
  amount_a NUMERIC(20,2),
  amount_b NUMERIC(20,2),
  difference_amount NUMERIC(20,2),
  explanation TEXT,
  item_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by UUID REFERENCES app_users(id),
  reviewed_at TIMESTAMPTZ,
  resolution_code TEXT,
  resolution_note TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_recon_items_run_status ON reconciliation_items(reconciliation_run_id, match_status);

CREATE TABLE rule_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  framework law_framework NOT NULL,
  release_code TEXT NOT NULL UNIQUE,
  release_status TEXT NOT NULL CHECK (release_status IN ('DRAFT','IN_REVIEW','APPROVED','RETIRED')),
  income_period_start DATE NOT NULL,
  income_period_end DATE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  source_manifest JSONB NOT NULL DEFAULT '[]'::jsonb,
  engine_compatibility TEXT NOT NULL,
  approved_by UUID REFERENCES app_users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rule_parameters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_release_id UUID NOT NULL REFERENCES rule_releases(id),
  parameter_code TEXT NOT NULL,
  parameter_type TEXT NOT NULL,
  parameter_value JSONB NOT NULL,
  legal_provision TEXT,
  effective_from DATE NOT NULL,
  effective_to DATE,
  notes TEXT,
  UNIQUE (rule_release_id, parameter_code, effective_from)
);
CREATE INDEX idx_rule_params_code ON rule_parameters(rule_release_id, parameter_code);

CREATE TABLE rule_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_release_id UUID NOT NULL REFERENCES rule_releases(id),
  source_title TEXT NOT NULL,
  source_url TEXT,
  source_document_ref TEXT,
  source_version TEXT,
  source_date DATE,
  page_or_paragraph TEXT,
  checksum_sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE form_schema_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  framework law_framework NOT NULL,
  tax_period_code TEXT NOT NULL,
  form_code TEXT NOT NULL,
  utility_version TEXT,
  schema_version TEXT NOT NULL,
  schema_dialect TEXT,
  schema_object_key TEXT NOT NULL,
  schema_sha256 TEXT NOT NULL,
  validation_document_object_key TEXT,
  change_document_object_key TEXT,
  official_source_url TEXT NOT NULL,
  downloaded_at TIMESTAMPTZ NOT NULL,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID REFERENCES app_users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (framework, tax_period_code, form_code, schema_version)
);

CREATE TABLE adapter_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_schema_release_id UUID NOT NULL REFERENCES form_schema_releases(id),
  adapter_version TEXT NOT NULL,
  package_version TEXT NOT NULL,
  supported_engine_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT','TESTING','APPROVED','RETIRED')),
  test_report_object_key TEXT,
  approved_by UUID REFERENCES app_users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (form_schema_release_id, adapter_version)
);

CREATE TABLE calculation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  rule_release_id UUID NOT NULL REFERENCES rule_releases(id),
  engine_version TEXT NOT NULL,
  input_snapshot JSONB NOT NULL,
  input_sha256 TEXT NOT NULL,
  output_snapshot JSONB,
  output_sha256 TEXT,
  computation_status TEXT NOT NULL CHECK (computation_status IN ('SUCCEEDED','FAILED')),
  warning_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_calculation_case_created ON calculation_runs(tax_case_id, created_at DESC);

CREATE TABLE calculation_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calculation_run_id UUID NOT NULL REFERENCES calculation_runs(id),
  line_code TEXT NOT NULL,
  line_label TEXT NOT NULL,
  amount NUMERIC(20,2),
  formula_or_method TEXT,
  legal_provision TEXT,
  rule_parameter_code TEXT,
  source_fact_ids UUID[] NOT NULL DEFAULT '{}',
  explanation TEXT,
  sequence_no INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_calculation_lines_run ON calculation_lines(calculation_run_id, sequence_no);

CREATE TABLE return_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  calculation_run_id UUID NOT NULL REFERENCES calculation_runs(id),
  form_schema_release_id UUID NOT NULL REFERENCES form_schema_releases(id),
  adapter_release_id UUID NOT NULL REFERENCES adapter_releases(id),
  package_version INTEGER NOT NULL,
  payload_json JSONB,
  payload_object_key TEXT,
  payload_sha256 TEXT NOT NULL,
  validation_status validation_status NOT NULL DEFAULT 'NOT_RUN',
  approval_status approval_status NOT NULL DEFAULT 'PENDING',
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_at TIMESTAMPTZ,
  created_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tax_case_id, package_version)
);
CREATE INDEX idx_return_packages_case ON return_packages(tax_case_id, package_version DESC);

CREATE TABLE return_validation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_package_id UUID NOT NULL REFERENCES return_packages(id),
  validator_name TEXT NOT NULL,
  validator_version TEXT NOT NULL,
  validation_status validation_status NOT NULL,
  schema_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  business_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE return_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_package_id UUID NOT NULL REFERENCES return_packages(id),
  reviewer_id UUID NOT NULL REFERENCES app_users(id),
  approval_status approval_status NOT NULL,
  decision_note TEXT,
  payload_sha256 TEXT NOT NULL,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE filing_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_package_id UUID NOT NULL REFERENCES return_packages(id),
  filing_mode filing_mode NOT NULL DEFAULT 'MANUAL_PORTAL',
  filing_status filing_status NOT NULL DEFAULT 'NOT_SUBMITTED',
  portal_acknowledgement_number TEXT,
  submitted_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  acknowledgement_object_key TEXT,
  portal_response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  recorded_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_filing_package ON filing_records(return_package_id, created_at DESC);

CREATE TABLE background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID,
  source_document_id UUID,
  job_type TEXT NOT NULL,
  queue_name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status job_status NOT NULL DEFAULT 'QUEUED',
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  attempts_made INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  correlation_id UUID NOT NULL DEFAULT gen_random_uuid(),
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_json JSONB,
  error_code TEXT,
  error_message TEXT,
  requested_by UUID REFERENCES app_users(id),
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE (firm_id, idempotency_key),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id),
  FOREIGN KEY (firm_id, source_document_id) REFERENCES source_documents(firm_id, id)
);
CREATE INDEX idx_jobs_status_queue ON background_jobs(queue_name, status, queued_at);
CREATE INDEX idx_jobs_case ON background_jobs(tax_case_id, queued_at DESC);

CREATE TABLE case_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  title TEXT NOT NULL,
  task_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','WAITING_CLIENT','COMPLETED','CANCELLED')),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  assigned_to UUID REFERENCES app_users(id),
  due_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  actor_user_id UUID REFERENCES app_users(id),
  tax_case_id UUID,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action_code TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  reason TEXT,
  correlation_id UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (firm_id, tax_case_id) REFERENCES tax_cases(firm_id, id)
);
CREATE INDEX idx_audit_case_time ON audit_events(tax_case_id, occurred_at DESC);
CREATE INDEX idx_audit_firm_time ON audit_events(firm_id, occurred_at DESC);

-- Update timestamp trigger helper. Application may set updated_at explicitly as well.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['firms','app_users','clients','taxpayer_profiles','tax_cases','tax_facts','income_items','capital_transactions','deduction_claims','tax_credits','loss_balances','tax_elections','reconciliation_items','case_tasks']
  LOOP
    EXECUTE format('CREATE TRIGGER %I_set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;

-- Audit events are append-only at the database layer.
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- Recommended application invariants not fully expressible in simple SQL:
-- * A locked/approved return package must never be mutated; create a new package version instead.
-- * Every calculation_run must reference an APPROVED rule release.
-- * Every return package must reference an APPROVED adapter and approved matching schema release.
-- * Every request is scoped by firm_id; never trust firm_id supplied by a browser payload.
-- * All money arithmetic is decimal/string-safe; never JavaScript Number for amounts.

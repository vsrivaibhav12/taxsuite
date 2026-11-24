-- SVMD TaxSuite - migration 014: Stage 0B evidence and release control plane
-- Version: 014 | Date: 2026-11-23
--
-- Stage 0B records legal-source evidence, CA decisions, golden-case approvals and
-- disaster-recovery controls. It contains no statutory parameter and performs no
-- tax computation. Evidence rows are versioned and are not edited in place; a new
-- source revision is a new row.

CREATE TABLE source_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  source_key TEXT NOT NULL,
  title TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('ACT_1961', 'ACT_2025', 'BOTH')),
  instrument_number TEXT,
  gazette_id TEXT,
  publication_date DATE,
  official_url TEXT NOT NULL,
  local_path TEXT,
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  retrieval_route TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL,
  retrieved_by UUID NOT NULL REFERENCES app_users(id),
  identity_checked_by UUID REFERENCES app_users(id),
  identity_checked_at TIMESTAMPTZ,
  ca_status TEXT NOT NULL DEFAULT 'NOT_CONFIRMED' CHECK (ca_status IN ('NOT_CONFIRMED', 'CA_CONFIRMED')),
  ca_checked_by UUID REFERENCES app_users(id),
  ca_checked_at TIMESTAMPTZ,
  applicability_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'RESEARCH_RETRIEVED'
    CHECK (status IN ('RESEARCH_RETRIEVED', 'ARCHIVED', 'IDENTITY_CONFIRMED', 'CA_CONFIRMED', 'SUPERSEDED')),
  supersedes_artifact_id UUID REFERENCES source_artifacts(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, source_key, sha256)
);
CREATE INDEX idx_source_artifacts_firm_status ON source_artifacts(firm_id, status, source_key);

CREATE TRIGGER source_artifacts_set_updated_at
  BEFORE UPDATE ON source_artifacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE source_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY source_artifacts_tenant ON source_artifacts
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE TABLE ca_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  decision_code TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('ACT_1961', 'ACT_2025', 'BOTH')),
  title TEXT NOT NULL,
  question TEXT NOT NULL,
  proposed_answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ANSWERED', 'DISPUTED', 'SUPERSEDED')),
  created_by UUID NOT NULL REFERENCES app_users(id),
  decided_by UUID REFERENCES app_users(id),
  decided_at TIMESTAMPTZ,
  rationale TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, decision_code)
);
CREATE INDEX idx_ca_decisions_firm_status ON ca_decisions(firm_id, status, decision_code);

CREATE TRIGGER ca_decisions_set_updated_at
  BEFORE UPDATE ON ca_decisions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE ca_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ca_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY ca_decisions_tenant ON ca_decisions
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE TABLE ca_decision_sources (
  decision_id UUID NOT NULL REFERENCES ca_decisions(id) ON DELETE CASCADE,
  source_artifact_id UUID NOT NULL REFERENCES source_artifacts(id),
  PRIMARY KEY (decision_id, source_artifact_id)
);

ALTER TABLE ca_decision_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE ca_decision_sources FORCE ROW LEVEL SECURITY;
CREATE POLICY ca_decision_sources_tenant ON ca_decision_sources
  USING (
    EXISTS (
      SELECT 1 FROM ca_decisions d
      WHERE d.id = decision_id AND d.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM ca_decisions d
      WHERE d.id = decision_id AND d.firm_id = app_current_firm_id()
    )
  );

CREATE TABLE golden_case_intakes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  fixture_id TEXT NOT NULL,
  case_label TEXT NOT NULL,
  framework TEXT NOT NULL CHECK (framework IN ('ACT_1961', 'ACT_2025')),
  period_code TEXT NOT NULL,
  form_code TEXT NOT NULL,
  authorization_reference TEXT NOT NULL,
  anonymisation_attestation TEXT NOT NULL,
  source_lineage TEXT NOT NULL DEFAULT '',
  expected_result_status TEXT NOT NULL DEFAULT 'NOT_RECORDED'
    CHECK (expected_result_status IN ('NOT_RECORDED', 'INDEPENDENTLY_DERIVED')),
  expected_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'INTAKE'
    CHECK (status IN ('INTAKE', 'ANONYMISED', 'EXPECTED_RECORDED', 'CA_APPROVED', 'REJECTED')),
  submitted_by UUID NOT NULL REFERENCES app_users(id),
  ca_checked_by UUID REFERENCES app_users(id),
  ca_checked_at TIMESTAMPTZ,
  ca_note TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, fixture_id)
);
CREATE INDEX idx_golden_intakes_firm_status ON golden_case_intakes(firm_id, status, framework, period_code);

CREATE TRIGGER golden_case_intakes_set_updated_at
  BEFORE UPDATE ON golden_case_intakes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE golden_case_intakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE golden_case_intakes FORCE ROW LEVEL SECURITY;
CREATE POLICY golden_case_intakes_tenant ON golden_case_intakes
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

CREATE TABLE recovery_controls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id UUID NOT NULL REFERENCES firms(id),
  control_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  required_status TEXT NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (required_status IN ('NOT_STARTED', 'IN_PROGRESS', 'PASSED', 'BLOCKED')),
  evidence_reference TEXT NOT NULL DEFAULT '',
  tested_by UUID REFERENCES app_users(id),
  tested_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, control_key)
);
CREATE INDEX idx_recovery_controls_firm_status ON recovery_controls(firm_id, required_status, control_key);

CREATE TRIGGER recovery_controls_set_updated_at
  BEFORE UPDATE ON recovery_controls
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE recovery_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_controls FORCE ROW LEVEL SECURITY;
CREATE POLICY recovery_controls_tenant ON recovery_controls
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

-- Runtime roles exist only after bootstrap. Future tables are not covered by
-- migration 006's grants, so grant the least privileges needed here.
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON source_artifacts TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ca_decisions TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ca_decision_sources TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON golden_case_intakes TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON recovery_controls TO %I', role_name);
    END IF;
  END LOOP;
END $$;
